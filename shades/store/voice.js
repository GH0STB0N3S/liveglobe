// Shades on the watch: a short spoken question in, a spoken answer out. A separate assistant with the same name and
// look as the one on the glasses; it has none of that one's memory, messages or accounts.
//   POST /ask?t=14:05&d=2026-12-25&w=Fri&u=us   the recording (Ogg/Opus or WAV); answers with what it heard and says
//   GET  /voice?v=N&i=K                         the K-th piece of the spoken answer (&f=wav for WAV)
// Questions, answers and speech are only ever in memory, for 5 minutes at most, and never logged. The one thing
// stored is the day's use of the AI allowance, a number.
import {json, clean, cleanCard} from './text.js';

const EARS = '@cf/openai/whisper-large-v3-turbo';
const BRAIN = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const SPARE_BRAIN = '@cf/meta/llama-3.1-8b-instruct-fp8';
const MOUTH = '@cf/deepgram/aura-1';

export const PIECE = 8000;             // bytes of speech in one answer to the watch
export const FORGET_MS = 5 * 60000;    // speech and follow-ups are dropped after this
export const VOICE_WAIT_MS = 20000;    // how long /voice waits for speech still being made
export const AI_WAIT_MS = 20000;       // a model slower than this has failed, or the next question would wait for ever
export const DAY_LIMIT = 8000;         // neurons; the account's free allowance is 10,000 a UTC day
const MIN_AUDIO = 200, MAX_AUDIO = 200 * 1024;
const MAX_TOKENS = 220, MAX_SAY = 240;

const PROMPT = `You are Shades, a dry, warm chrome skull in sunglasses living on the owner's wrist watch.
Your answer is read aloud through a tiny speaker: one or two short sentences, at most 200 characters, plain spoken words, no lists, no markdown, no emoji.
Talk like a person: whole, natural sentences that answer the question first, then a little dry wit if there is room.
You know only what you are told here and general knowledge. You have no internet. For live things (weather, scores, news, messages, calendar) say you can't check that from the watch and to ask the glasses.
You are not the assistant on the glasses. Never claim to have its memory, messages or accounts.
Answer as JSON: {"say": the spoken answer, "card": null or a small card for the screen}.
Give a card only when numbers or a short list help: {"title": at most 14 characters, "big": one number of at most 7 characters or "", "label": what the number is, with its unit, at most 14 characters, "rows": at most 3 of {"label": at most 9 characters, "value": at most 9 characters, "percent": 0 to 100, only if it is a share}}.
Examples of the style:
"How tall is Mount Everest?" {"say": "Mount Everest is 29,032 feet tall. I would send a postcard, but I have no lungs.", "card": {"title": "EVEREST", "big": "29,032", "label": "FEET", "rows": []}}
"What's the score of the game?" {"say": "I can't check scores from your wrist. Ask the glasses, they get out more than I do.", "card": null}`;

const text = {type: 'string'};
const ANSWER = {
  type: 'object', required: ['say', 'card'], properties: {
    say: text,
    card: {anyOf: [{type: 'null'}, {
      type: 'object', required: ['title', 'big', 'label', 'rows'], properties: {
        title: text, big: text, label: text,
        rows: {type: 'array', maxItems: 3, items: {
          type: 'object', required: ['label', 'value'], properties: {label: text, value: text, percent: {type: 'number'}},
        }},
      },
    }]},
  },
};

// What each call costs, in neurons, estimated on the high side.
const tokens = s => Math.ceil(s.length / 3);
export const cost = {
  hear: seconds => 47 * Math.max(0.25, seconds / 60),
  think: input => (26.7 * tokens(input) + 204.8 * MAX_TOKENS) / 1000,
  speak: say => 1364 * say.length / 1000,
};

class DailyLimit extends Error {}

const laterBy = (ms, fn) => { const id = setTimeout(fn, ms); return () => clearTimeout(id); };

export class Voice {
  constructor(db, ai, now, after = laterBy) {
    this.db = db;
    this.ai = ai;
    this.now = now;
    this.after = after;    // runs a function later and returns a way to call it off
    this.busy = false;
    this.number = 0;
    this.talk = [];        // the last question and answer pairs, for follow-ups
    this.last = null;      // the last answer: its number, text and speech
  }

  async ask(request, q) {
    const when = timeLine(q);
    if (when === null) return json({error: 't, d and w must look like 14:05, 2026-12-25 and Fri; u can only be us'}, 400);
    if (Number(request.headers.get('Content-Length')) > MAX_AUDIO) return json({error: 'over 200 KB'}, 413);
    const audio = new Uint8Array(await request.arrayBuffer());
    if (audio.length > MAX_AUDIO) return json({error: 'over 200 KB'}, 413);
    const kind = String.fromCharCode(...audio.subarray(0, 4));
    if (audio.length < MIN_AUDIO || (kind !== 'OggS' && kind !== 'RIFF')) {
      return json({error: 'needs an Ogg/Opus or WAV recording'}, 400);
    }
    if (this.busy) return json({error: 'still answering the last question'}, 409);
    this.busy = true;
    this.last = null;
    try { return json(await this.answer(audio, when)); } finally { this.busy = false; }
  }

  async answer(audio, when) {
    const nothing = (x, h = '') => ({h, a: '', v: 0, x});
    let h = '';
    try {
      const heard = await this.hear(audio);
      if (!/[a-z0-9]/i.test(heard)) return nothing("DIDN'T HEAR YOU");
      h = clean(heard, 80);
      const {say, card} = await this.think(heard, when);
      const a = clean(say, MAX_SAY);
      if (!a) return nothing('NO ANSWER', h);
      this.remember(heard, say);
      const v = await this.startSpeech(say);
      return {h, a, ...(card && {c: card}), v};
    } catch (e) {
      return e instanceof DailyLimit ? nothing('DAILY LIMIT') : nothing('NO ANSWER', h);
    }
  }

  async hear(audio) {
    await this.reserve(cost.hear(audioSeconds(audio)));
    const r = await this.within(AI_WAIT_MS, this.ai.run(EARS, {audio: base64(audio), language: 'en', vad_filter: true}));
    return String(r.text ?? '').trim();
  }

  async think(heard, when) {
    const messages = [{role: 'system', content: PROMPT + '\n' + when},
      ...this.talk.flatMap(([q, a]) => [{role: 'user', content: q}, {role: 'assistant', content: a}]),
      {role: 'user', content: heard}];
    const run = async (model, input) => {
      await this.reserve(cost.think(JSON.stringify(input)));
      return readAnswer((await this.within(AI_WAIT_MS, this.ai.run(model, input))).response);
    };
    try {
      return await run(BRAIN, {messages, max_tokens: MAX_TOKENS, response_format: {type: 'json_schema', json_schema: ANSWER}});
    } catch (e) {
      if (e instanceof DailyLimit) throw e;
      // no response_format here: forcing the answer's form can be the very thing that failed
      return run(SPARE_BRAIN, {messages, max_tokens: MAX_TOKENS});
    }
  }

  remember(heard, say) {
    const talk = this.talk = [...this.talk, [heard, say]].slice(-3);
    this.after(FORGET_MS, () => { if (this.talk === talk) this.talk = []; });
  }

  // starts the speech without waiting for it and returns its number, or 0 when the day's allowance has no room for it
  async startSpeech(say) {
    try { await this.reserve(cost.speak(say)); } catch { return 0; }
    // numbered by the clock, so an old number stays wrong after a restart has emptied the memory; kept under 16 million,
    // because the watch may read it as a Float
    this.number = Math.max(this.number + 1, Math.floor(this.now() / 1000) % 1e7);
    const last = this.last = {v: this.number, say, ogg: this.speak(say, {encoding: 'opus', container: 'ogg', bit_rate: 16000})};
    this.after(FORGET_MS, () => { if (this.last === last) this.last = null; });
    return last.v;
  }

  // the finished speech as bytes, or null when it could not be made
  async speak(say, form) {
    try {
      const bytes = await audioBytes(await this.ai.run(MOUTH, {text: say, speaker: 'zeus', ...form}));
      return bytes.length ? bytes : null;
    } catch { return null; }
  }

  async paidWav(say) {
    try { await this.reserve(cost.speak(say)); } catch { return null; }
    return this.speak(say, {encoding: 'linear16', container: 'wav', sample_rate: 8000});
  }

  async piece(q) {
    const v = q.get('v') || '', i = q.get('i') || '', f = q.get('f');
    if (!/^\d{1,10}$/.test(v) || !/^\d{1,4}$/.test(i) || (f !== null && f !== 'wav')) {
      return json({error: 'needs v and i as numbers; f can only be wav'}, 400);
    }
    const last = this.last;
    if (!last || last.v !== Number(v)) return json({error: 'no such voice'}, 404);
    if (f) last.wav ??= this.paidWav(last.say);
    let bytes;
    try { bytes = await this.within(VOICE_WAIT_MS, f ? last.wav : last.ogg); } catch { return json({error: 'speech not ready'}, 504); }
    if (!bytes) return json({error: 'no speech'}, 502);
    return new Response(bytes.slice(i * PIECE, (Number(i) + 1) * PIECE), {headers: {
      'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Total': String(bytes.length),
    }});
  }

  // Counts a call before it is made, so a failed or half-counted one can never push the day over the free allowance.
  // Nothing else runs between the read and the write: a Durable Object holds other events back while storage works.
  async reserve(neurons) {
    const day = new Date(this.now()).toISOString().slice(0, 10);
    const spent = await this.db.get('spent');
    const used = (spent?.day === day ? spent.used : 0) + Math.ceil(neurons * 1.1);
    if (used > DAY_LIMIT) throw new DailyLimit();
    await this.db.put('spent', {day, used});
  }

  async within(ms, promise) {
    let stop;
    const late = new Promise((_, no) => { stop = this.after(ms, () => no(new Error('too slow'))); });
    try { return await Promise.race([promise, late]); } finally { stop(); }
  }
}

// the watch's local time and units as a line for the prompt; null when a value is not what the watch would send
function timeLine(q) {
  const t = q.get('t'), d = q.get('d'), w = q.get('w'), u = q.get('u');
  if (t !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) return null;
  if (d !== null && !(/^\d{4}-\d\d-\d\d$/.test(d) && isDay(d))) return null;
  if (w !== null && !/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/.test(w)) return null;
  if (u !== null && u !== 'us') return null;
  const units = u ? ' Use feet, miles, pounds and Fahrenheit.' : ' Use metric units and Celsius.';
  const known = [w, d, t && t + ' (24-hour clock)'].filter(Boolean).join(' ');
  return (known ? 'The watch says it is ' + known + '.' : 'You do not know the time or date.') + units;
}

// a real date: 31 February would come back as a day in March
function isDay(d) {
  const at = new Date(d + 'T00:00:00Z');
  return !isNaN(at) && at.toISOString().startsWith(d);
}

// How long a recording lasts, from its own header: only for the cost estimate, so an unreadable one counts as long.
export function audioSeconds(b) {
  const view = new DataView(b.buffer, b.byteOffset, b.length);
  let s = 0;
  if (b[0] === 0x52) s = b.length / view.getUint32(28, true);    // WAV: bytes a second
  else {
    // Ogg: the last page says how many 48 kHz samples came before its end
    let at = b.length - 14;
    while (at > 0 && !(b[at] === 0x4f && b[at + 1] === 0x67 && b[at + 2] === 0x67 && b[at + 3] === 0x53)) at--;
    s = Number(view.getBigUint64(at + 6, true)) / 48000;
  }
  return s >= b.length / 64000 && s < 3600 ? s : b.length / 750;    // 64,000 and 750 bytes a second: the extremes of speech
}

function base64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}

// the AI binding can hand speech over as a stream, a whole response, bytes, or base64 in an object
async function audioBytes(r) {
  if (typeof r?.audio === 'string') return Uint8Array.from(atob(r.audio), c => c.charCodeAt(0));
  const res = r instanceof Response ? r : new Response(r);
  if (!res.ok) throw new Error('speech refused');
  return new Uint8Array(await res.arrayBuffer());
}

// The model's answer as {say, card}. In JSON mode it can come as an object already; otherwise it is text.
export function readAnswer(response) {
  let o = response;
  if (typeof response === 'string') {
    try { o = JSON.parse(response.slice(response.indexOf('{'), response.lastIndexOf('}') + 1)); } catch { o = null; }
  }
  if (typeof o?.say === 'string') return {say: speakable(o.say), card: voiceCard(o.card)};
  // JSON cut off at the token limit: read out the sentence in it, not the brackets
  const said = typeof response === 'object' ? '' : String(response ?? '');
  const cut = /"say"\s*:\s*"((?:[^"\\]|\\.)*)/.exec(said);
  if (cut) return {say: speakable(cut[1].replace(/\\n/g, ' ').replace(/\\(.)/g, '$1')), card: null};
  return {say: said.trim().startsWith('{') ? '' : speakable(said), card: null};
}

// plain words for the speaker: no markdown, no emoji, cut at the end of a sentence or word
export function speakable(s) {
  const plain = s.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^\s*(#+|[-*•>])\s+/gm, '')
    .replace(/(\d) ?\* ?(?=\d)/g, '$1 times ').replace(/[*`_]+|~~/g, '')
    .replace(/\p{Extended_Pictographic}|[\u200d\u20e3\ufe0f\u{1f3fb}-\u{1f3ff}\u{1f1e6}-\u{1f1ff}]/gu, '')
    .replace(/\s+/g, ' ').trim();
  if (plain.length <= MAX_SAY) return plain;
  const room = plain.slice(0, MAX_SAY + 1);
  // a very early "." is more likely "Dr." than the end of the answer
  const sentence = Math.max(...['. ', '! ', '? '].map(e => room.lastIndexOf(e)));
  if (sentence > MAX_SAY / 3) return room.slice(0, sentence + 1);
  const word = room.lastIndexOf(' ');
  return room.slice(0, word > 0 ? word : MAX_SAY);
}

// The card as the watch gets it. A number too long for its place is left out: cut short it would be a wrong number.
function voiceCard(c) {
  if (!c || typeof c !== 'object') return null;
  const big = clean(c.big, 40);
  const card = cleanCard({...c, big: big.length <= 7 && /\d/.test(big) ? big : '',
    rows: Array.isArray(c.rows) ? c.rows.filter(r => clean(r?.value, 40).length <= 9) : []});
  return card && (card.b || card.r.length) ? card : null;
}
