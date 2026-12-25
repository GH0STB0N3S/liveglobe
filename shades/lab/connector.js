// LAB ONLY: nothing imports this and nothing is deployed.
// It lets an assistant that speaks MCP (remote server, streamable HTTP) ask an open watch app how things are on the
// wrist and put a card, a checklist or a place on it. One Connector serves one watch.
//
//   assistant:  POST /mcp     JSON-RPC 2.0, answered as plain JSON, no sessions and no event stream
//   watch:      GET  /wrist   the checklist, the place and the card
//               POST /wrist   {r: readings} shares them, {stop: true} forgets them, {done: id} ticks an item;
//                             the answer is the same as GET's, so the watch needs one request per round
//
// Everything lives in this object's memory and nothing is logged. Readings go after 2 minutes, places after 2 hours.

export const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];   // newest first
export const READ_S = 120, PLACE_S = 2 * 3600, CARD_S = 15 * 60;
export const OPEN_S = 45;            // the app calls every 10 s, so this long without a call means it is closed
const MAX_ITEMS = 8, MAX_LETTERS = 18, MAX_BODY = 16 * 1024;

// what the watch may send: [name, unit, lowest, highest]
const READINGS = {
  hr: ['Heart rate', 'bpm', 20, 250], steps: ['Steps today', '', 0, 200000], bb: ['Body Battery', 'of 100', 0, 100],
  st: ['Stress', 'of 100', 0, 100], bat: ['Watch battery', '%', 0, 100], hd: ['Facing', 'degrees', 0, 360],
  alt: ['Altitude', 'm', -500, 10000], spd: ['Moving speed', 'km/h', 0, 1500],
};
const WINDS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

const json = (o, status = 200, more = {}) => new Response(JSON.stringify(o), {
  status, headers: {'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...more},
});
const rpcError = (id, code, message) => ({jsonrpc: '2.0', id, error: {code, message}});
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);

// the watch's own letters only; these two are copies of shades/store/text.js, and a test compares them
export function clean(v, max) {
  if (v === undefined || v === null) return '';
  return String(v).normalize('NFKD').toUpperCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u2013\u2014]/g, '-')
    .replace(/[^\x20-\x5F\u00B0]/g, '').replace(/\s+/g, ' ').trim().slice(0, max).trim();
}
export function cleanCard(c) {
  if (!isObj(c)) return null;
  const rows = (Array.isArray(c.rows) ? c.rows : []).slice(0, 3).filter(isObj).map(r => {
    const p = typeof r.percent === 'number' && Number.isFinite(r.percent) ? r.percent : -1;
    return [clean(r.label, 9), clean(r.value, 9), p < 0 ? -1 : Math.min(100, Math.round(p))];
  }).filter(r => r[0] || r[1]);
  const card = {t: clean(c.title, 14), b: clean(c.big, 7), l: clean(c.label, 14), r: rows};
  return card.t || card.b || rows.length ? card : null;
}

const text = (description, maxLength) => ({type: 'string', description, ...(maxLength ? {maxLength} : {})});
const shape = (properties = {}, required = []) => ({type: 'object', properties, required, additionalProperties: false});
const READ = {readOnlyHint: true, openWorldHint: false};
const WRITE = {readOnlyHint: false, destructiveHint: false, openWorldHint: false};
export const TOOLS = [
  {name: 'get_wrist', title: 'Read the watch', annotations: READ, inputSchema: shape(),
    description: 'Latest readings from the watch: heart rate, steps, Body Battery, stress, watch battery, the way it '
      + 'faces, altitude and moving speed, each with its age in seconds. Works only while the watch app is open and '
      + 'its wearer has switched sharing on.'},
  {name: 'show_card', title: 'Show a card', annotations: WRITE,
    description: 'Shows a small card on the watch: a title, one big value with a label, and up to 3 rows. Give at least '
      + 'a title, a big value or a row. Longer text is cut. Replaces the card shown before.',
    inputSchema: shape({title: text('Up to 14 letters'), big: text('The big value, up to 7 letters'),
      label: text('Under the big value, up to 14 letters'),
      rows: {type: 'array', maxItems: 3, items: shape({label: text('Up to 9 letters'), value: text('Up to 9 letters'),
        percent: {type: 'number', minimum: 0, maximum: 100, description: 'Draws a bar'}})}})},
  {name: 'add_item', title: 'Add to the checklist', annotations: WRITE,
    description: 'Adds one line to the checklist on the watch (at most 8 lines). When it is full, a ticked line makes room.',
    inputSchema: shape({text: text('Up to 18 letters', MAX_LETTERS)}, ['text'])},
  {name: 'list_items', title: 'Read the checklist', annotations: READ, inputSchema: shape(),
    description: 'The checklist on the watch: the number of each line, its text and whether it is ticked.'},
  {name: 'done_item', title: 'Tick a line', annotations: {...WRITE, idempotentHint: true},
    description: 'Ticks one line of the checklist by the number that list_items gives.',
    inputSchema: shape({number: {type: 'integer', minimum: 1}}, ['number'])},
  {name: 'take_me_there', title: 'Point the way', annotations: {...WRITE, idempotentHint: true},
    description: 'Puts an arrow and the straight-line distance to a place on the watch for 2 hours. It is not a route '
      + 'along roads. Replaces the place set before.',
    inputSchema: shape({name: text('Up to 14 letters'), latitude: {type: 'number', minimum: -90, maximum: 90},
      longitude: {type: 'number', minimum: -180, maximum: 180}}, ['name', 'latitude', 'longitude'])},
];

// said back to the assistant as a failed tool call, so it can put its input right and try again
class Refused extends Error {}

export class Connector {
  // check(who, key) answers whether the key is right for 'assistant' or 'watch'; it may be async. now() is in ms.
  constructor(check, now = () => Date.now()) {
    this.check = check;
    this.now = now;
    this.readings = {};              // name: [value, when it was measured]
    this.readAt = -Infinity;         // when readings last came in
    this.seenAt = -Infinity;         // when the watch last called
    this.items = [];                 // {id, x: text, d: ticked}
    this.lastId = 0;
    this.place = null;
    this.card = null;
    this.shown = 0;                  // counts cards and places, so the watch can tell a new one from an old one
  }

  async fetch(request) {
    const {pathname} = new URL(request.url);
    const who = pathname === '/mcp' ? 'assistant' : pathname === '/wrist' ? 'watch' : null;
    if (!who) return json({error: 'not found'}, 404);
    const key = /^Bearer +(\S+)$/i.exec(request.headers.get('Authorization') || '');
    if (!key || !await this.check(who, key[1])) {
      return json({error: 'wrong or missing key'}, 401, {'WWW-Authenticate': 'Bearer'});
    }
    this.expire();
    if (who === 'assistant') return this.mcp(request);
    return this.wrist(request);
  }

  expire() {
    const now = this.now();
    if (now - this.readAt >= READ_S * 1000) this.readings = {};
    if (this.place && now - this.place.at >= PLACE_S * 1000) this.place = null;
    if (this.card && now - this.card.at >= CARD_S * 1000) this.card = null;
  }

  // the body as {value}, or {status} when it is too big or not JSON
  async body(request) {
    if (Number(request.headers.get('Content-Length')) > MAX_BODY) return {status: 413};
    const s = await request.text();
    if (s.length > MAX_BODY) return {status: 413};
    try { return {value: JSON.parse(s)}; } catch { return {status: 400}; }
  }

  // ---- the assistant's side ----
  async mcp(request) {
    // no event stream and no sessions here, so only POST means anything
    if (request.method !== 'POST') return json({error: 'POST only'}, 405, {Allow: 'POST'});
    const version = request.headers.get('MCP-Protocol-Version');
    if (version && !VERSIONS.includes(version)) {
      return json(rpcError(null, -32600, 'unsupported MCP-Protocol-Version'), 400);
    }
    const {value, status} = await this.body(request);
    if (status === 413) return json(rpcError(null, -32600, 'request too big'), 413);
    if (status) return json(rpcError(null, -32700, 'not JSON'), 400);
    if (!Array.isArray(value)) {
      const answer = this.message(value);
      if (!answer) return new Response(null, {status: 202});
      return json(answer, answer.error?.code === -32600 ? 400 : 200);
    }
    // only the 2025-03-26 protocol and older send several messages at once
    if (!value.length || value.length > 20) return json(rpcError(null, -32600, 'empty or too long batch'), 400);
    const answers = value.map(m => this.message(m)).filter(Boolean);
    return answers.length ? json(answers) : new Response(null, {status: 202});
  }

  // one JSON-RPC message; null when it wants no answer
  message(m) {
    if (!isObj(m) || m.jsonrpc !== '2.0') return rpcError(null, -32600, 'not a JSON-RPC 2.0 message');
    const {id, method, params = {}} = m;
    if (method === undefined && ('result' in m || 'error' in m)) return null;       // an answer; nothing was asked
    if (typeof method !== 'string') return rpcError(null, -32600, 'no method');
    if (!('id' in m)) return null;                                                  // a notification
    if (typeof id !== 'string' && !Number.isInteger(id)) return rpcError(null, -32600, 'bad id');
    if (!isObj(params)) return rpcError(id, -32602, 'params must be an object');
    const ok = result => ({jsonrpc: '2.0', id, result});
    if (method === 'ping') return ok({});
    if (method === 'tools/list') return ok({tools: TOOLS});
    if (method === 'initialize') {
      if (typeof params.protocolVersion !== 'string') return rpcError(id, -32602, 'protocolVersion is missing');
      return ok({
        protocolVersion: VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : VERSIONS[0],
        capabilities: {tools: {}},
        serverInfo: {name: 'shades-wrist', title: 'Shades on the wrist', version: '0.1.0'},
        instructions: 'The wearer\'s watch. Its screen is tiny and has capital letters only, so keep text very short.',
      });
    }
    if (method !== 'tools/call') return rpcError(id, -32601, 'no such method');
    const tool = TOOLS.find(t => t.name === params.name);
    if (!tool) return rpcError(id, -32602, 'no such tool');
    const args = params.arguments ?? {};
    if (!isObj(args)) return rpcError(id, -32602, 'arguments must be an object');
    const say = (t, bad) => ok({content: [{type: 'text', text: t}], ...(bad ? {isError: true} : {})});
    try { return say(this[tool.name](args)); } catch (e) {
      if (e instanceof Refused) return say(e.message, true);
      return rpcError(id, -32603, 'something broke');
    }
  }

  open() { return this.now() - this.seenAt < OPEN_S * 1000; }
  // added to everything that is put on the watch, so the assistant does not promise what cannot be seen yet
  when() { return this.open() ? '' : ' The watch app is not open; it shows when the app is opened.'; }

  get_wrist() {
    const now = this.now();
    const lines = Object.keys(READINGS).filter(k => this.readings[k]).map(k => {
      const [v, at] = this.readings[k];
      const shown = k === 'hd' ? `${WINDS[Math.round(v / 45) % 8]}, ${v} degrees` : `${v} ${READINGS[k][1]}`.trim();
      return `${READINGS[k][0]}: ${shown} (${Math.max(0, Math.round((now - at) / 1000))} s old)`;
    });
    if (!this.open()) {
      return ['The watch app is not open.', ...(lines.length ? ['Last readings it sent:', ...lines] : [])].join('\n');
    }
    return lines.length ? lines.join('\n') : 'The watch app is open, but sharing is switched off on the watch.';
  }

  show_card(args) {
    const card = cleanCard(args);
    if (!card) throw new Refused('The card needs a title, a big value or rows.');
    this.card = {...card, n: ++this.shown, at: this.now()};
    return 'Card sent to the watch.' + this.when();
  }

  add_item({text: t}) {
    if (typeof t !== 'string') throw new Refused('text must be a string.');
    const x = clean(t, 200);
    if (!x) throw new Refused('The watch can show capital letters, digits and plain signs only; nothing was left.');
    if (x.length > MAX_LETTERS) throw new Refused(`That is ${x.length} letters; the watch has room for ${MAX_LETTERS}.`);
    if (this.items.length >= MAX_ITEMS) {
      const old = this.items.findIndex(i => i.d);
      if (old < 0) throw new Refused(`The list is full: ${MAX_ITEMS} lines and none ticked.`);
      this.items.splice(old, 1);
    }
    this.items.push({id: ++this.lastId, x, d: false});
    return `Added as number ${this.lastId}: ${x}.` + this.when();
  }

  list_items() {
    return this.items.map(i => `${i.id}. [${i.d ? 'x' : ' '}] ${i.x}`).join('\n') || 'The list is empty.';
  }

  done_item({number}) {
    const item = this.items.find(i => i.id === number);
    if (!item) throw new Refused('There is no line with that number; list_items gives the numbers.');
    item.d = true;
    return `Ticked: ${item.x}.`;
  }

  take_me_there({name, latitude, longitude}) {
    const good = (v, max) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= max;
    if (!good(latitude, 90)) throw new Refused('latitude must be a number from -90 to 90.');
    if (!good(longitude, 180)) throw new Refused('longitude must be a number from -180 to 180.');
    const t = typeof name === 'string' ? clean(name, 14) : '';
    if (!t) throw new Refused('name needs at least one letter or digit.');
    this.place = {t, lat: latitude, lon: longitude, n: ++this.shown, at: this.now()};
    return `The watch points the way to ${t} for 2 hours.` + this.when();
  }

  // ---- the watch's side ----
  async wrist(request) {
    if (request.method !== 'GET' && request.method !== 'POST') return json({error: 'GET or POST only'}, 405, {Allow: 'GET, POST'});
    if (request.method === 'POST') {
      const {value: b, status} = await this.body(request);
      if (status) return json({error: status === 413 ? 'too big' : 'not JSON'}, status);
      if (!isObj(b) || !('r' in b || 'stop' in b || 'done' in b)) return json({error: 'send r, stop or done'}, 400);
      if ('r' in b) {
        if (!isObj(b.r)) return json({error: 'r must be an object'}, 400);
        this.share(b.r);
      }
      if (b.stop) { this.readings = {}; this.readAt = -Infinity; }
      if ('done' in b) { const i = this.items.find(x => x.id === b.done); if (i) i.d = true; }
    }
    const now = this.now();
    this.seenAt = now;
    const place = this.place && {n: this.place.n, t: this.place.t, lat: this.place.lat, lon: this.place.lon};
    const card = this.card && {n: this.card.n, t: this.card.t, b: this.card.b, l: this.card.l, r: this.card.r};
    return json({items: this.items, place, card});
  }

  // each reading comes as [value, seconds since it was measured]; anything out of range is left out, not guessed
  share(r) {
    const now = this.now();
    const kept = {};
    for (const k of Object.keys(READINGS)) {
      const [v, age] = Array.isArray(r[k]) ? r[k] : [];
      if (typeof v !== 'number' || !(v >= READINGS[k][2] && v <= READINGS[k][3])) continue;
      if (typeof age !== 'number' || !(age >= 0 && age <= 86400)) continue;
      kept[k] = [k === 'spd' ? Math.round(v * 10) / 10 : Math.round(v), now - age * 1000];
    }
    this.readings = kept;
    this.readAt = now;
  }
}
