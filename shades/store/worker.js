// Shades: what the assistant is doing right now, for one watch. Holds the latest status and the latest thing to
// show (a card or a filtered photo), nothing older, and forgets it after 15 minutes. Nothing is logged but the speed of the watch app (speed.js).
//   GET  /watch           (watch key)     the status and what to show
//   POST /status          (assistant key) {"state": "...", "card": {...}, "ms": how long a spoken answer lasts}
//   POST /photo?title=&note=  (assistant key) a JPEG; only the small filtered picture is kept
//   GET  /picture         (watch key)     the filtered picture, as rows of letters
//   POST /ask, GET /voice (watch key)     the watch's own voice, see voice.js
//   POST /ask?to=shades, GET /question, POST /answer     the watch calls the real assistant, see call.js
//   GET, POST /lights    (watch key)     the owner's Govee lights, see lights.js
//   GET, POST /speed     (watch key)     how well the watch app keeps up, see speed.js
//   /sandbox, /look, /box                                small programs the assistant writes for the watch, see sandbox.js
// This file is public: it holds only SHA-256 fingerprints of the two random 256-bit keys.
import {filterPhoto} from './filter.js';
import {json, clean, cleanCard} from './text.js';
import {Inbox, timeLine} from './recording.js';
import {Voice} from './voice.js';
import {fromSound} from './notes.js';
import {Call} from './call.js';
import {Lights} from './lights.js';
import {Shelf} from './sandbox.js';
import {Speed} from './speed.js';

export const KEYS = {
  watch: 'cd77cde319c34b8834af450b6160b113be22315dce6e0da111ed8429c45e2201',
  assistant: '904af0e8d85668ed4ce1b9c2a4047f3fe9090716513df0e4fe7fbb46f6720399',
};
// who may use each path, and how
const PATHS = {
  '/watch': ['watch', 'GET'], '/picture': ['watch', 'GET'], '/voice': ['watch', 'GET'], '/ask': ['watch', 'POST'],
  '/status': ['assistant', 'POST'], '/photo': ['assistant', 'POST'], '/question': ['assistant', 'GET'], '/answer': ['assistant', 'POST'],
  '/sandbox': ['assistant', 'GET', 'POST'], '/sandbox/picture': ['assistant', 'GET'], '/box': ['watch', 'GET', 'POST'], '/lights': ['watch', 'GET', 'POST'], '/speed': ['watch', 'GET', 'POST'],
};
const STATES = ['idle', 'listening', 'thinking', 'talking'];
export const STALE_S = 30;         // a status older than this counts as idle, unless it said how long it lasts
export const KEEP_S = 15 * 60;     // a card or photo is deleted after this
const MAX_JPEG = 3 * 1024 * 1024;

const BAD_TIME = 't, d and w must look like 14:05, 2026-12-25 and Fri; u can only be us';

const laterBy = (ms, fn) => { const id = setTimeout(fn, ms); return () => clearTimeout(id); };

export async function sha256(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export class ShadesStore {
  constructor(ctx, env, {speech, web, keys = KEYS, now = () => Date.now(), after = laterBy} = {}) {
    this.db = ctx.storage;
    this.keys = keys;
    this.now = now;
    this.voice = new Voice(ctx.storage, env.AI, speech, now, after);
    this.call = new Call(ctx, this.voice, speech, now, after);
    this.inbox = new Inbox(after);
    this.lights = new Lights(ctx.storage, env.GOVEE_API_KEY, now, web);
    this.speed = new Speed(ctx.storage, now);
    this.shelf = this.call.shelf = new Shelf(ctx.storage, this.call, now);
  }

  async fetch(request) {
    const {pathname, searchParams, origin} = new URL(request.url);
    // only the door comes this way, after it has checked the bell's code
    if (pathname === '/bell') return this.call.listen(Number(searchParams.get('after')));
    const look = /^\/look\/([0-9a-f]{32})\.png$/.exec(pathname);
    if (look && request.method === 'GET') return this.shelf.looked(look[1], searchParams);
    const [who, ...methods] = PATHS[pathname] ?? ['assistant', 'POST'];
    const sent = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get('Authorization') || '');
    if (!sent || await sha256(sent[1]) !== this.keys[who]) return json({error: 'wrong or missing key'}, 401);
    if (!methods.includes(request.method)) return json({error: methods.join(' or ') + ' only'}, 405);
    const posted = request.method === 'POST';
    if (pathname === '/watch') return this.watch(searchParams.get('q'), searchParams.get('b'));
    if (pathname === '/picture') return this.picture();
    if (pathname === '/ask') return this.ask(request, searchParams);
    if (pathname === '/voice') return this.voice.piece(searchParams);
    if (pathname === '/status') return this.status(request);
    if (pathname === '/photo') return this.photo(request, searchParams);
    if (pathname === '/question') return this.call.question(searchParams);
    if (pathname === '/answer') return this.answer(request);
    if (pathname === '/sandbox') return posted ? this.shelf.post(request, origin) : this.shelf.list(searchParams, origin);
    if (pathname === '/sandbox/picture') return this.shelf.picture(searchParams.get('name'), searchParams);
    if (pathname === '/lights') return json(await this.lights.handle(posted, searchParams));
    if (pathname === '/speed') return posted ? this.speed.add(request) : this.speed.list();
    if (pathname === '/box') return posted ? this.told(request, searchParams) : this.shelf.box(searchParams);
    return json({error: 'not found'}, 404);
  }

  // the watch's time of day, and the sandbox that is open there; null when it is not written right
  stamp(q) {
    const line = timeLine(q);
    return line === null ? null : {line, t: q.get('t'), d: q.get('d'), us: q.has('u'), box: clean(q.get('box'), 16)};
  }
  async told(request, q) {
    const stamp = this.stamp(q);
    this.voice.mute = q.get('mute') === '1';
    return stamp ? this.shelf.tell(request, q, stamp) : json({error: BAD_TIME}, 400);
  }

  async ask(request, q) {
    const stamp = this.stamp(q);
    if (!stamp) return json({error: BAD_TIME}, 400);
    const audio = await this.inbox.read(request, q);
    if (audio instanceof Response) return audio;           // not all of it yet, or refused
    this.voice.mute = q.get('mute') === '1';               // this watch shows its answers and never says them
    if (q.get('to') === 'note') return json(await fromSound(this.voice, audio, stamp));      // the assistant never hears of it
    return q.get('to') === 'shades' ? this.call.ask(audio, stamp) : this.voice.ask(audio, stamp.line);
  }

  async answer(request) {
    const r = await this.call.answer(request);
    // the watch says the answer itself, so whatever the assistant was doing is over
    if (r.ok) await this.db.put('state', {state: 'idle', at: this.now()});
    return r;
  }

  // question: the number of the one the watch waits for, if it does
  // number: the last change of the sandboxes it knows of
  async watch(question, number) {
    const st = await this.db.get('state');
    const show = await this.db.get('show');
    const now = this.now();
    const fresh = st && now < (st.until ?? st.at + STALE_S * 1000);
    const out = {s: fresh ? st.state : 'idle'};
    if (fresh && st.until) out.e = st.until - now;
    if (show && now - show.at < KEEP_S * 1000) {
      out.n = show.n;
      out.a = Math.round((now - show.at) / 1000);
      if (show.card) out.c = show.card;
      if (show.photo) out.p = show.photo;
    }
    if (number !== null && await this.shelf.newer(Number(number) || 0)) out.b = 1;
    if (question) out.r = this.call.reply(Number(question));
    return json(out);
  }

  async status(request) {
    const text = await request.text();
    if (text.length > 4000) return json({error: 'too long (4000 characters at most)'}, 413);
    let b;
    try { b = JSON.parse(text); } catch { return json({error: 'not JSON'}, 400); }
    if (!b || !STATES.includes(b.state)) return json({error: 'state must be one of: ' + STATES.join(', ')}, 400);
    if (b.ms !== undefined && !(Number.isInteger(b.ms) && b.ms >= 500 && b.ms <= 120000)) {
      return json({error: 'ms must be a whole number from 500 to 120000'}, 400);
    }
    if (b.card !== undefined) {
      const card = cleanCard(b.card);
      if (!card) return json({error: 'card needs a title, a big value or rows'}, 400);
      await this.show({card});
    }
    const at = this.now();
    await this.db.put('state', b.state === 'talking' && b.ms ? {state: b.state, at, until: at + b.ms} : {state: b.state, at});
    return json({ok: true});
  }

  async photo(request, q) {
    if (Number(request.headers.get('Content-Length')) > MAX_JPEG) return json({error: 'over 3 MB'}, 413);
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.length > MAX_JPEG) return json({error: 'over 3 MB'}, 413);
    let rows;
    try { rows = await filterPhoto(bytes); } catch (e) { return json({error: 'photo refused: ' + e.message}, 400); }
    await this.db.put('picture', rows);
    await this.show({photo: {t: clean(q.get('title'), 12), l: clean(q.get('note'), 14)}});
    await this.db.put('state', {state: 'idle', at: this.now()});
    return json({ok: true});
  }

  // the newest thing to show replaces the last one; the alarm deletes it
  async show(what) {
    const n = ((await this.db.get('count')) || 0) + 1;
    await this.db.put('count', n);
    if (!what.photo) await this.db.delete('picture');
    await this.db.put('show', {...what, n, at: this.now()});
    await this.db.setAlarm(this.now() + KEEP_S * 1000);
  }

  async alarm() {
    await this.db.delete('show');
    await this.db.delete('picture');
    // an answer still being spoken keeps its state until its own end
    if (!((await this.db.get('state'))?.until > this.now())) await this.db.delete('state');
  }

  async picture() {
    const show = await this.db.get('show');
    const rows = await this.db.get('picture');
    if (!show?.photo || !rows || this.now() - show.at >= KEEP_S * 1000) return json({error: 'no picture'}, 404);
    return json({n: show.n, r: rows});
  }
}

export default {fetch: () => new Response('not found', {status: 404})};
