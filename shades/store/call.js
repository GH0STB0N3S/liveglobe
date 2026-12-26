// Calling the real Shades, the assistant on the glasses, from the watch. It works like a radio: ask, wait, hear.
//   POST /ask?to=shades        (watch key) the recording. It waits here and the bell rings: {"h": what was heard, "q": number}
//   GET  /bell/<code>?after=N  (the door's; no key) {"summoned": true or false, "n": number}, held open until it rings.
//                              For the assistant's small script, which wakes it. It says nothing else.
//   GET  /question             (assistant key) {"n", "text": what was heard, "when"}; ?audio=1 gives the recording itself
//   POST /answer               (assistant key) {"n", "text", "audio": MP3, WAV or Ogg/Opus as base64, "card"}
//   GET  /watch?q=N            (watch key) has the answer in "r" as soon as it is there
// When the assistant is away or takes too long, the watch's own voice (voice.js) stands in and says so: "away": 1.
// Questions, recordings and answers are only ever in memory, for 5 minutes at most, and never logged.
import {json, clean, cleanCard} from './text.js';
import {FORGET_MS} from './recording.js';
import {speakable} from './voice.js';

export const GAP_MS = 2500;        // the script asks again and again; this is more than the gap between two asks
export const NEAR_MS = 90000;      // and it may stay away from the bell while the assistant works on the last question
export const RING_MS = 120000;     // a bell nobody answered goes quiet
// the stand-in speaks after this long: nobody at the bell, nobody came for the question, no answer
export const NOBODY_MS = 12000, LEFT_MS = 45000, LATE_MS = 120000;
const MAX_ANSWER = 6 * 1024 * 1024, MAX_TEXT = 600;

export class Call {
  constructor(ctx, voice, speech, now, after) {
    this.ctx = ctx;
    this.voice = voice;
    this.speech = speech;
    this.now = now;
    this.after = after;
    this.open = null;              // the question being worked on
    this.number = 0;
    this.seenAt = -Infinity;       // when the assistant, or its script, was last here
    this.arrived = () => {};
  }

  // ---- the watch asks ----
  async ask(audio, when) {
    const there = this.there();
    let heard = null;              // null: this server could not listen, so the assistant has to
    try { heard = await this.voice.hear(audio); } catch { /* the recording is still there */ }
    if (heard !== null && !/[a-z0-9]/i.test(heard)) return json({h: '', a: '', v: 0, x: "DIDN'T HEAR YOU"});
    if (!await there) return json({...await this.standIn(heard, when), away: 1});
    this.number = Math.max(this.number + 1, Math.floor(this.now() / 1000) % 1e7);      // by the clock, like the voice's
    const open = this.open = {n: this.number, at: this.now(), audio, heard, when, rang: false, taken: false, late: false, answer: null};
    this.after(FORGET_MS, () => { if (this.open === open) this.open = null; });
    for (const ws of this.listeners()) { ws.send(String(open.n)); ws.close(1000, 'rang'); open.rang = true; }
    return json({h: clean(heard, 80), a: '', v: 0, q: open.n});
  }

  standIn(heard, when) { return heard === null ? {h: '', a: '', v: 0, x: 'NO ANSWER'} : this.voice.reply(heard, when); }

  // what the watch gets while it waits for the answer to question n
  reply(n) {
    const o = this.open;
    if (o?.n !== n) return {q: n, x: 'NO ANSWER'};         // forgotten, or there is a newer one
    if (o.answer) return {q: n, ...o.answer};
    if (!o.late && this.now() - o.at > (o.taken ? LATE_MS : o.rang ? LEFT_MS : NOBODY_MS)) {
      o.late = true;
      Promise.resolve(this.standIn(o.heard, o.when)).then(r => { o.answer = {...r, away: 1}; });
    }
    return {q: n, ...(o.taken && !o.late && {k: 1})};       // k: the assistant has the question
  }

  // ---- the bell ----
  listeners() { return this.ctx.getWebSockets().filter(ws => ws.readyState === 1); }

  seen() { this.seenAt = this.now(); this.arrived(); }

  // is anybody at the bell, or was a moment ago, or comes back within the gap?
  there() {
    if (this.listeners().length || this.now() - this.seenAt < NEAR_MS) return Promise.resolve(true);
    return new Promise(done => {
      const stop = this.after(GAP_MS, () => done(false));
      this.arrived = () => { stop(); done(true); };
    });
  }

  // A script comes to the bell. If it is ringing, it is told at once; "after" is the last ring it knows, so one ring
  // never wakes the assistant twice. Otherwise it waits on a line that lets this object sleep: held open any other way,
  // it would use up the day's free running time.
  listen(after) {
    this.seen();
    const o = this.open;
    if (o && o.n !== after && !o.taken && !o.late && !o.answer && this.now() - o.at < RING_MS) {
      o.rang = true;
      return json({n: o.n});
    }
    const [theirs, ours] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(ours);
    return new Response(null, {status: 101, webSocket: theirs});
  }

  // ---- the assistant ----
  question(q) {
    this.seen();
    const o = this.open;
    if (!o || o.late || o.answer) return json({error: 'no question is waiting'}, 404);
    o.taken = true;
    if (q.has('audio')) {
      return new Response(o.audio, {headers: {'Content-Type': o.audio[0] === 0x52 ? 'audio/wav' : 'audio/ogg', 'Cache-Control': 'no-store'}});
    }
    return json({n: o.n, text: o.heard ?? '', when: o.when, ...(o.heard === null && {note: 'not transcribed: listen to /question?audio=1'})});
  }

  async answer(request) {
    this.seen();
    const text = await request.text();
    if (text.length > MAX_ANSWER) return json({error: 'over 6 MB'}, 413);
    let b;
    try { b = JSON.parse(text); } catch { return json({error: 'not JSON'}, 400); }
    const o = this.open;
    if (!o || o.late || o.answer || (b?.n !== undefined && b.n !== o.n)) return json({error: 'that question is over; the watch no longer waits for this answer'}, 409);
    const say = typeof b?.text === 'string' ? speakable(b.text, MAX_TEXT) : '';
    const a = clean(say, MAX_TEXT);
    if (!a) return json({error: 'text must hold the words of the answer'}, 400);
    const card = cleanCard(b.card);
    if (b.card && !card) return json({error: 'card needs a title, a big value or rows'}, 400);
    let sound = null;
    if (b.audio) {
      try { sound = this.speech(fromBase64(b.audio)); } catch (e) {
        return json({error: `audio refused: ${e.message}. Send MP3, WAV or Ogg/Opus as base64, or leave audio out: then the server speaks the text in a voice of its own`}, 400);
      }
    }
    const v = sound ? this.voice.keep(sound) : await this.voice.startSpeech(say);
    if (o.late) return json({error: 'too late, the watch already has another answer'}, 409);
    o.answer = {a, ...(card && {c: card}), v};
    o.audio = null;
    return json({ok: true, ...(sound && {seconds: Math.round(sound.pcm.length / 1600) / 10})});
  }
}

function fromBase64(s) {
  let bytes;
  try { bytes = Uint8Array.from(atob(String(s).replace(/^data:[^,]*,/, '')), c => c.charCodeAt(0)); } catch { throw new Error('not base64'); }
  return bytes;
}
