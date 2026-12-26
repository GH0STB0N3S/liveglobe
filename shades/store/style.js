// How Shades sounds: melodic trap. Every syllable is pulled onto a note of a minor scale and held there (hard auto-tune),
// the ends of lines are drawn out, long notes get a little vibrato, a second voice runs an octave lower, and echoes and a small room
// fill the gaps. It is an effect on the assistant's own synthetic voice, in that style. It does not copy, and must not be
// made to copy, the voice of a real artist.
const RATE = 16000;
const STEP = RATE / 100;                      // pitch is looked at every 10 ms
const HOME = 110;                             // A: the note it moves around; it always sings in A minor
const NOTES = [-9, -7, -5, -2, 0, 3, 5, 7, 10, 12];           // that scale's five notes, in half tones from there
const WIDER = 1.6;                            // speech moves too little to be a melody
const HOLD = 40;                              // how unwilling it is to leave a note
const LAZY = 1.06;                            // everything a little slower ...
const DRAWN = 1.35;                           // ... and the last vowel of a line even more
const LOW = 0.42, ECHO = 0.20, ROOM = 0.13;   // loudness of the lower voice, the echoes and the room
const BEAT = Math.round(RATE * 60 / 136 * 0.75);              // echoes three quarters of a beat apart, at 136 beats a minute
const TAIL = Math.round(RATE * 0.9);          // the last echo rings out

// 16 kHz samples in; out come the voice alone, for the jaw, and the full sound
export function style(pcm) {
  const x = Float32Array.from(pcm, v => v / 32768), hz = pitch(x), middle = median(hz.filter(Boolean));
  if (!middle) return {voice: pcm, sound: pcm};               // no tone in it anywhere: nothing to sing
  const plan = melody(hz, middle, middle < 150 ? HOME : 2 * HOME), marks = pulses(x, hz);
  const voice = sing(x, marks, plan, 1, 1), low = sing(x, marks, plan, 0.5, 1.12);
  return {voice: whole(voice), sound: whole(mix(voice, low))};
}

// as samples again, as loud as they go
function whole(x) {
  const top = x.reduce((most, v) => Math.max(most, Math.abs(v)), 1e-9);
  return Int16Array.from(x, v => Math.round(v / top * 31000));
}
const median = list => Float64Array.from(list).sort()[list.length >> 1];

// The voice's pitch in Hz for every 10 ms, 0 where there is no tone. A first look over the whole range finds the
// speaker's middle, a second one near it cannot mistake a note for its octave.
function pitch(x) {
  const y = new Float32Array(x.length >> 1);                  // 8 kHz is enough for this, and a quarter of the work
  for (let i = 1; i < y.length; i++) y[i] = (x[2 * i - 1] + 2 * x[2 * i] + x[2 * i + 1]) / 4;
  const WIN = 256, count = Math.ceil(x.length / STEP), like = new Float32Array(200);
  let top = 0;
  for (const v of y) top = Math.max(top, Math.abs(v));
  const look = (k, from, to) => {
    const at = Math.max(0, k * STEP / 2 - WIN / 2 | 0);
    if (at + WIN + to + 1 >= y.length) return [0, 0];
    let e = 0;
    for (let i = 0; i < WIN; i++) e += y[at + i] ** 2;
    if (e < WIN * (0.02 * top) ** 2) return [0, 0];
    let best = 0;
    for (let lag = from; lag <= to; lag++) {
      let s = 0, f = 1e-9;
      for (let i = 0; i < WIN; i++) { const b = y[at + i + lag]; s += y[at + i] * b; f += b * b; }
      like[lag] = s / Math.sqrt(e * f);
      best = Math.max(best, like[lag]);
    }
    for (let lag = from + 1; lag < to; lag++) {               // the shortest good one: twice the period fits as well
      const [a, b, c] = [like[lag - 1], like[lag], like[lag + 1]];
      if (b < 0.9 * best || b < a || b < c) continue;
      return [8000 / (lag + (a - c) / (2 * (a - 2 * b + c) || 1)), b];
    }
    return [0, 0];
  };
  const sure = [];
  for (let k = 0; k < count; k += 2) { const [f, score] = look(k, 20, 133); if (score > 0.8) sure.push(f); }
  const middle = median(sure), out = new Float32Array(count);
  if (!middle) return out;
  const from = Math.max(20, Math.floor(8000 / middle / 1.8)), to = Math.min(180, Math.ceil(8000 / middle * 1.8));
  for (let k = 0; k < count; k++) { const [f, score] = look(k, from, to); out[k] = score > 0.5 ? f : 0; }
  for (let k = 1; k < count - 1; k++) {                       // a single step on or off is a mistake
    if (!out[k] && out[k - 1] && out[k + 1]) out[k] = Math.sqrt(out[k - 1] * out[k + 1]);
    if (out[k] && !out[k - 1] && !out[k + 1]) out[k] = 0;
  }
  return out;
}

// For every 10 ms: the pitch to sing, in Hz, and how many times longer it lasts.
function melody(hz, middle, home) {
  const note = new Float32Array(hz.length), slow = new Float32Array(hz.length).fill(1);
  for (let from = 0; from < hz.length; from++) {
    if (!hz[from]) continue;
    let to = from;
    while (to < hz.length && hz[to]) to++;
    const want = Array.from({length: to - from}, (_, i) => {
      let s = 0, n = 0;
      for (let k = Math.max(from, from + i - 2); k < Math.min(to, from + i + 3); k++) { s += 12 * Math.log2(hz[k] / middle); n++; }
      return WIDER * s / n;
    });
    const steps = tune(want);
    let quiet = to;
    while (quiet < hz.length && !hz[quiet]) quiet++;
    const last = quiet === hz.length || quiet - to > 18;      // the end of a line
    const drawn = last ? Math.min(28, (to - from) * 0.6 | 0) : 0;
    let held = 0;
    for (let i = 0; i < steps.length; i++) {
      const k = from + i;
      let s = steps[i];
      held = i && steps[i - 1] === s ? held + 1 : 0;
      if (i && held < 2) s = (steps[i - 1 - held] * (2 - held) + s * (1 + held)) / 3;      // 20 ms from note to note
      if (held > 14) s += 0.35 * Math.min(1, (held - 14) / 12) * Math.sin(held * 0.01 * 2 * Math.PI * 5.4);
      note[k] = home * 2 ** (s / 12);
      slow[k] = LAZY * (steps.length - i <= drawn ? DRAWN : 1);
    }
    from = to;
  }
  return {note, slow};
}

// the notes that stay closest to the wanted line without leaving a note for a moment only
function tune(want) {
  const cost = NOTES.map(n => (want[0] - n) ** 2), back = [];
  for (let i = 1; i < want.length; i++) {
    let low = 0;
    for (let j = 1; j < cost.length; j++) if (cost[j] < cost[low]) low = j;
    const least = cost[low] + HOLD;
    back.push(cost.map((c, j) => { const stay = c <= least; cost[j] = (stay ? c : least) + (want[i] - NOTES[j]) ** 2; return stay ? j : low; }));
  }
  let j = cost.indexOf(Math.min(...cost));
  const out = [NOTES[j]];
  for (let i = back.length - 1; i >= 0; i--) { j = back[i][j]; out.push(NOTES[j]); }
  return out.reverse();
}

// where the voice's pulses are: {at, size: a period, tone}; without a tone, every 8 ms
function pulses(x, hz) {
  let skew = 0;
  for (const v of x) skew += v * v * v;
  const up = skew < 0 ? -1 : 1, out = [];
  for (let at = 0; at < x.length;) {
    const f = hz[Math.min(hz.length - 1, Math.round(at / STEP))], before = out.at(-1);
    if (!f) { out.push({at, size: 128, tone: false}); at += 128; continue; }
    const size = RATE / f, from = Math.round(before?.tone ? before.at + 0.8 * size : at), to = Math.min(x.length - 1, Math.round(before?.tone ? before.at + 1.2 * size : at + size));
    let best = Math.min(from, x.length - 1);
    for (let i = from; i <= to; i++) if (up * x[i] > up * x[best]) best = i;
    out.push({at: best, size, tone: true});
    at = best + Math.round(0.8 * size);
  }
  return out;
}

// Lays the voice's own pulses down again at the wanted pitch and speed, so the words and the character stay.
//   by: 0.5 is an octave lower; big: above 1 the voice comes from a bigger chest
function sing(x, marks, {note, slow}, by, big) {
  const time = new Float64Array(slow.length + 1);
  slow.forEach((s, k) => { time[k + 1] = time[k] + s * STEP; });
  const total = Math.ceil(time.at(-1)), out = new Float32Array(total), sum = new Float32Array(total);
  let k = 0, m = 0;
  for (let t = 0; t < total;) {
    while (k < slow.length - 1 && time[k + 1] <= t) k++;
    const from = (k + (t - time[k]) / (slow[k] * STEP)) * STEP;                             // where in the recording we are
    while (m < marks.length - 1 && Math.abs(marks[m + 1].at - from) <= Math.abs(marks[m].at - from)) m++;
    const p = marks[m], f = p.tone ? note[Math.min(note.length - 1, Math.round(p.at / STEP))] || RATE / p.size : 0;
    const half = p.size * (p.tone ? big : 1);
    for (let i = Math.max(0, Math.ceil(t - half)); i <= Math.min(total - 1, t + half); i++) {
      const w = 0.5 + 0.5 * Math.cos(Math.PI * (i - t) / half), s = p.at + (i - t) / (p.tone ? big : 1), j = Math.floor(s);
      if (j < 0 || j + 1 >= x.length) continue;
      out[i] += w * (x[j] + (s - j) * (x[j + 1] - x[j]));
      sum[i] += w;
    }
    t += p.tone ? RATE / (f * by) : p.size;
  }
  for (let i = 0; i < total; i++) out[i] /= Math.max(1, sum[i]);
  return out;
}

function mix(voice, low) {
  const n = voice.length + TAIL, out = new Float32Array(n), echo = new Float32Array(BEAT);
  const rooms = [475, 594, 658, 699].map(d => ({line: new Float32Array(d), back: 10 ** (-3 * d / RATE / 0.9), dull: 0}));
  const smears = [80, 27].map(d => new Float32Array(d));
  let level = 0, lp = 0, hp = 0;
  for (let i = 0; i < n; i++) {
    const a = i < voice.length ? voice[i] : 0, b = i >= 240 && i - 240 < low.length ? low[i - 240] : 0;     // the lower voice 15 ms late
    const v = Math.tanh(1.5 * (a + LOW * b)) / 1.15;          // a little rough, like a hot microphone
    // echo and room step back while it speaks and come forward in the pauses, so the words stay clear
    level = Math.max(Math.abs(a), level * 0.9997);
    const gap = 1 + 0.6 * Math.max(0, 1 - level / 0.12);
    const e = echo[i % BEAT];
    lp += 0.55 * (v + 0.38 * e - lp);
    hp += 0.12 * (lp - hp);
    echo[i % BEAT] = lp - hp;
    let r = 0;
    for (const c of rooms) {
      const at = i % c.line.length, y = c.line[at];
      c.dull += 0.6 * (y - c.dull);
      c.line[at] = v + 0.4 * e + c.back * c.dull;
      r += y / 4;
    }
    for (const s of smears) { const at = i % s.length, y = s[at], z = r + 0.6 * y; s[at] = z; r = y - 0.6 * z; }
    out[i] = (v + gap * (ECHO * e * 1.6 + ROOM * r * 2)) * Math.min(1, (n - i) / (RATE * 0.25));
  }
  return out;
}
