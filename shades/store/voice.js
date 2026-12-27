// Shades on the watch: a short spoken question in, a spoken answer out. A separate assistant with the same name and
// look as the one on the glasses; it has none of that one's memory, messages or accounts.
//   POST /ask?t=14:05&d=2026-12-25&w=Fri&u=us   the recording (Ogg/Opus or WAV); answers with what it heard and says
//   GET  /voice?v=N&i=K                         the K-th piece of the speech, of 8000 bytes or of &b=: Ogg/Opus (&f=wav for WAV); with &j=1 the
//                                               jaw's movement comes first, a digit for every 50 ms after two bytes that
//                                               say how many (the low one first). Also gives out the real Shades' answers
// Questions, answers and speech are only ever in memory, for 5 minutes at most, and never logged. All that is stored is
// the day's use of the AI allowance, a number, and the sound of set phrases like "Timer's off." (startLine).
import {json, clean, cleanCard} from './text.js';
import {audioSeconds, FORGET_MS} from './recording.js';
import {wav} from './sound.js';

const EARS = '@cf/deepgram/nova-3';                          // 0.2 to 0.5 s for a short sentence (measured 2026-12-26) ...
const SPARE_EARS = '@cf/openai/whisper-large-v3-turbo';      // ... and 0.6 to 4 s, some days 20
const BRAIN = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const SPARE_BRAIN = '@cf/meta/llama-3.1-8b-instruct-fp8';
const MOUTH = '@cf/deepgram/aura-1';

export const PIECE = 8000;             // bytes of speech in one answer to the watch
export const VOICE_WAIT_MS = 20000;    // how long /voice waits for speech still being made
export const AI_WAIT_MS = 20000;       // a model slower than this has failed, or the next question would wait for ever
export const EARS_WAIT_MS = 4000;      // the quick ears; after that the spare ones try
export const DAY_LIMIT = 8000;         // neurons; the account's free allowance is 10,000 a UTC day
export const SHORT_LIMIT = 9500;       // for listening and the few words to a command: they go on when long answers have used up the day
const MAX_LINES = 200, LINE = 'line1 ';      // sounds of such words that are kept, and their name: count up when the voice changes
const MAX_TOKENS = 220, MAX_SAY = 240;

const PROMPT = `You are Ghost, a dry, warm ghost behind a smiling theatre mask, living on the owner's wrist watch.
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
  hear: seconds => 473 * Math.max(3, seconds) / 60,
  hearAgain: seconds => 47 * Math.max(0.25, seconds / 60),
  think: input => (26.7 * tokens(input) + 204.8 * MAX_TOKENS) / 1000,
  speak: say => 1364 * say.length / 1000,
};

class DailyLimit extends Error {}

export class Voice {
  constructor(db, ai, speech, now, after) {
    this.db = db;
    this.ai = ai;
    this.speech = speech;  // a sound file as the watch's speech: {pcm, ogg, jaw}, see sound.js
    this.now = now;
    this.after = after;    // runs a function later and returns a way to call it off
    this.busy = false;
    this.number = 0;
    this.talk = [];        // the last question and answer pairs, for follow-ups
    this.last = null;      // the last speech: its number, the sound, and the forms it was asked for in
    this.said = null;      // the last words, for "say that again"
    this.full = false;     // the day's allowance had no room for the last call
  }

  async ask(audio, when) {
    if (this.busy) return json({error: 'still answering the last question'}, 409);
    this.busy = true;
    this.last = null;
    try { return json(await this.answer(audio, when)); } finally { this.busy = false; }
  }

  async answer(audio, when) {
    let heard;
    try { heard = await this.hear(audio); } catch (e) { return nothing(e instanceof DailyLimit ? 'DAILY LIMIT' : 'NO ANSWER'); }
    return /[a-z0-9]/i.test(heard) ? this.reply(heard, when) : nothing("DIDN'T HEAR YOU");
  }

  async reply(heard, when) {
    const h = clean(heard, 80);
    try {
      const {say, card} = await this.think(heard, when);
      const a = clean(say, MAX_SAY);
      if (!a) return nothing('NO ANSWER', h);
      this.remember(heard, say);
      const v = await this.startSpeech(say);
      this.answered(a, card, v);
      return {h, a, ...(card && {c: card}), v};
    } catch (e) {
      return e instanceof DailyLimit ? nothing('DAILY LIMIT') : nothing('NO ANSWER', h);
    }
  }

  // What was said. When the quick ears fail or hear nothing, the slow ones have a go: a watch's microphone is small.
  async hear(audio, wait = EARS_WAIT_MS) {
    const s = audioSeconds(audio), wav = audio[0] === 0x52;
    await this.reserve(cost.hear(s), SHORT_LIMIT);
    try {
      const r = await this.within(wait, this.ai.run(EARS, {language: 'en', smart_format: true, mip_opt_out: true,      // not for training
        audio: {body: new Response(audio).body, contentType: wav ? 'audio/wav' : 'audio/ogg'}}));
      const text = r.results.channels[0].alternatives[0].transcript.trim();
      if (/[a-z0-9]/i.test(text)) return text;
    } catch { /* the slow ones */ }
    await this.reserve(cost.hearAgain(s), SHORT_LIMIT);
    const r = await this.within(AI_WAIT_MS, this.ai.run(SPARE_EARS, {audio: base64(audio), language: 'en', vad_filter: true}));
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
  // plain: not sung in the style of style.js
  // mute: the watch only shows the words, so none is made
  async startSpeech(say, plain) {
    if (this.mute) return 0;
    try { await this.reserve(cost.speak(say)); } catch { return 0; }
    return this.keep(this.speak(say, plain));
  }

  // The few words to a command (lines.js), as startSpeech does it. They come again and again, so their sound is made once
  // and then stored: it is there at once and costs nothing. Words with a number in digits, like the time, are not stored.
  async startLine(say) {
    if (this.mute) return 0;
    const name = LINE + say, stays = !/\d/.test(say), had = stays && await this.db.get(name);
    if (had) return this.keep(had);
    try { await this.reserve(cost.speak(say), SHORT_LIMIT); } catch { return 0; }
    const sound = this.speak(say);
    if (stays) this.store(name, sound).catch(() => {});        // then it is made again next time
    return this.keep(sound);
  }
  async store(name, sound) {
    const s = await sound, n = await this.db.get('lines') ?? 0;
    if (!s || n >= MAX_LINES || await this.db.get(name)) return;
    await this.db.put('lines', n + 1);
    await this.db.put(name, s);
  }

  // the last words are remembered like the rest of the talk, and can be said again; v: the number of their speech, or 0
  answered(a, card, v) {
    const said = this.said = {a, card, sound: v ? this.last.sound : null};
    this.after(FORGET_MS, () => { if (this.said === said) this.said = null; });
  }
  again(h) {
    const s = this.said;
    return s && {h, a: s.a, ...(s.card && {c: s.card}), v: s.sound ? this.keep(s.sound) : 0};
  }

  // keeps a sound, or the promise of one, for the watch to fetch, and returns its number
  keep(sound) {
    // numbered by the clock, so an old number stays wrong after a restart has emptied the memory; kept under 16 million,
    // because the watch may read it as a Float
    this.number = Math.max(this.number + 1, Math.floor(this.now() / 1000) % 1e7);
    const last = this.last = {v: this.number, sound, forms: {}};
    this.after(FORGET_MS, () => { if (this.last === last) this.last = null; });
    return last.v;
  }

  // the finished speech, or null when it could not be made
  async speak(say, plain) {
    try {
      return this.speech(await audioBytes(await this.ai.run(MOUTH, {text: say, speaker: 'zeus', encoding: 'linear16', container: 'wav', sample_rate: 16000})), plain);
    } catch { return null; }
  }

  async piece(q) {
    const v = q.get('v') || '', i = q.get('i') || '', f = q.get('f'), j = q.get('j'), b = Number(q.get('b') ?? PIECE);
    if (!/^\d{1,10}$/.test(v) || !/^\d{1,4}$/.test(i) || (f !== null && f !== 'wav') || (j !== null && j !== '1') || !(Number.isInteger(b) && b >= 500 && b <= PIECE)) {
      return json({error: `needs v and i as numbers; f can only be wav, j only 1, and b from 500 to ${PIECE}`}, 400);
    }
    const last = this.last;
    if (!last || last.v !== Number(v)) return json({error: 'no such voice'}, 404);
    let sound;
    try { sound = await this.within(VOICE_WAIT_MS, last.sound); } catch { return json({error: 'speech not ready'}, 504); }
    if (!sound) return json({error: 'no speech'}, 502);
    const bytes = last.forms[f + j] ??= form(sound, f, j);
    return new Response(bytes.slice(i * b, (Number(i) + 1) * b), {headers: {
      'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Total': String(bytes.length),
    }});
  }

  // Counts a call before it is made, so a failed or half-counted one can never push the day over the free allowance.
  // Nothing else runs between the read and the write: a Durable Object holds other events back while storage works.
  async reserve(neurons, most = DAY_LIMIT) {
    const day = new Date(this.now()).toISOString().slice(0, 10);
    const spent = await this.db.get('spent');
    const used = (spent?.day === day ? spent.used : 0) + Math.ceil(neurons * 1.1);
    this.full = used > most;
    if (this.full) throw new DailyLimit();
    await this.db.put('spent', {day, used});
  }

  async within(ms, promise) {
    let stop;
    const late = new Promise((_, no) => { stop = this.after(ms, () => no(new Error('too slow'))); });
    try { return await Promise.race([promise, late]); } finally { stop(); }
  }
}

const nothing = (x, h = '') => ({h, a: '', v: 0, x});

function form(sound, f, j) {
  const bytes = f ? wav(sound.pcm) : sound.ogg;
  if (!j) return bytes;
  const n = sound.jaw.length, out = new Uint8Array(2 + n + bytes.length);
  out.set([n & 255, n >> 8, ...sound.jaw]);        // each digit as a byte from 0 to 4
  out.set(bytes, 2 + n);
  return out;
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
export function speakable(s, most = MAX_SAY) {
  const plain = s.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^\s*(#+|[-*•>])\s+/gm, '')
    .replace(/(\d) ?\* ?(?=\d)/g, '$1 times ').replace(/[*`_]+|~~/g, '')
    .replace(/\p{Extended_Pictographic}|[\u200d\u20e3\ufe0f\u{1f3fb}-\u{1f3ff}\u{1f1e6}-\u{1f1ff}]/gu, '')
    .replace(/\s+/g, ' ').trim();
  if (plain.length <= most) return plain;
  const room = plain.slice(0, most + 1);
  // a very early "." is more likely "Dr." than the end of the answer
  const sentence = Math.max(...['. ', '! ', '? '].map(e => room.lastIndexOf(e)));
  if (sentence > most / 3) return room.slice(0, sentence + 1);
  const word = room.lastIndexOf(' ');
  return room.slice(0, word > 0 ? word : most);
}

// The card as the watch gets it. A number too long for its place is left out: cut short it would be a wrong number.
function voiceCard(c) {
  if (!c || typeof c !== 'object') return null;
  const big = clean(c.big, 40);
  const card = cleanCard({...c, big: big.length <= 7 && /\d/.test(big) ? big : '',
    rows: Array.isArray(c.rows) ? c.rows.filter(r => clean(r?.value, 40).length <= 9) : []});
  return card && (card.b || card.r.length) ? card : null;
}
