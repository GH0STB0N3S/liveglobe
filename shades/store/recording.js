// What the watch sends with a question: the recording, whole or in parts, and its own time and units.
import {json} from './text.js';
import {wavFile} from './sound.js';

export const FORGET_MS = 5 * 60000;    // nothing that was said is kept longer than this
const MIN_AUDIO = 200, MAX_AUDIO = 200 * 1024;

export class Inbox {
  constructor(after) {
    this.after = after;
    this.part = null;                  // a recording that is still coming in
  }

  // The recording as bytes, or an answer for the watch: refused, or {"at": how much has come}. The phone link may refuse
  // a long message, so a recording can come in parts: id is the recording, at where this part begins, all the whole size.
  async read(request, q) {
    if (Number(request.headers.get('Content-Length')) > MAX_AUDIO) return json({error: 'over 200 KB'}, 413);
    let audio = new Uint8Array(await request.arrayBuffer());
    if (audio.length > MAX_AUDIO) return json({error: 'over 200 KB'}, 413);
    if (q.has('id')) {
      const [id, at, all] = ['id', 'at', 'all'].map(k => /^\d{1,9}$/.test(q.get(k) ?? '') ? Number(q.get(k)) : NaN);
      if (isNaN(id) || !(at + audio.length <= all) || all > MAX_AUDIO) return json({error: 'id, at and all must be whole numbers that fit the part'}, 400);
      if (at === 0) {
        const part = this.part = {id, got: 0, bytes: new Uint8Array(all)};
        this.after(FORGET_MS, () => { if (this.part === part) this.part = null; });
      }
      const p = this.part;
      if (p?.id !== id || at > p.got || p.bytes.length !== all) return json({error: 'the part before this one is missing'}, 409);
      p.bytes.set(audio, at);
      p.got = Math.max(p.got, at + audio.length);          // a part can come twice, when the watch did not hear that it came
      if (p.got < all) return json({at: p.got});
      this.part = null;
      audio = p.bytes;
    }
    const kind = String.fromCharCode(...audio.subarray(0, 4));
    if (audio.length < MIN_AUDIO || !['OggS', 'RIFF', 'SQ81'].includes(kind)) return json({error: 'needs an Ogg/Opus or WAV recording'}, 400);
    return kind === 'SQ81' ? unsqueeze(audio) : audio;
  }
}

// The watch's own small form of plain sound, 8000 samples a second (class Squeeze in the app), as a WAV file: for every
// 160 samples a byte s, the step being e^(s/8), then 4 bits for each of them, high tones first made louder.
export function unsqueeze(b) {
  const blocks = Math.floor((b.length - 4) / 81), pcm = new Int16Array(blocks * 160);
  let last = 0;
  for (let k = 0; k < blocks; k++) {
    const at = 4 + 81 * k, step = Math.exp(b[at] / 8);
    for (let i = 0; i < 160; i++) {
      const two = b[at + 1 + (i >> 1)];
      last = ((i & 1 ? two & 15 : two >> 4) - 7.5) * step + 0.9 * last;
      pcm[160 * k + i] = Math.max(-32768, Math.min(32767, Math.round(last)));
    }
  }
  return wavFile(pcm, 8000);
}

// the watch's local time and units as a line of text; null when a value is not what the watch would send
export function timeLine(q) {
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
