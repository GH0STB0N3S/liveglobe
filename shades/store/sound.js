// Speech for the watch: takes a spoken answer as MP3, WAV or Ogg/Opus and gives back the Ogg/Opus the watch plays,
// with the jaw's movement measured from the sound itself. The heavy part is codec/codec.wasm.
import {jawTrack} from './loudness.js';
import {style} from './style.js';

export const LONGEST_S = 45;
const RATE = 16000, FRAME = RATE / 50, BITS = 16000;

// bytes of a sound file -> {pcm: 16 kHz mono samples, as loud as they go, ogg, jaw: one digit for every 50 ms}
// plain: as it came, without the way Shades sings (style.js)
export function speech(file, module, plain) {
  const c = open(module), dry = louder(isOgg(file) ? readOgg(c, file) : readFile(c, file));
  const {voice, sound} = plain ? {voice: dry, sound: dry} : style(dry);
  return {pcm: sound, ogg: writeOgg(c, sound), jaw: jawTrack(voice, RATE)};      // the mouth does not move to its own echo
}

// a new codec every time: its memory only ever grows, and a broken file cannot leave anything behind
function open(module) {
  const x = new WebAssembly.Instance(module, {wasi_snapshot_preview1: new Proxy({}, {get: (_, name) => () => {
    if (name === 'proc_exit') throw new Error('the codec stopped');
    return 8;                                  // "no such file": it has no files and no screen here
  }})}).exports;
  x._initialize();
  return {...x, bytes: (at, n) => new Uint8Array(x.memory.buffer, at, n), samples: (at, n) => new Int16Array(x.memory.buffer, at, n)};
}

function readFile(c, file) {
  const most = LONGEST_S * RATE, at = c.take(file.length), out = c.take(2 * (most + 1));
  c.bytes(at, file.length).set(file);
  const n = c.read_file(at, file.length, out, most + 1);
  if (n < 0) throw new Error('not an MP3, WAV or Ogg/Opus file');
  if (n > most) throw new Error(`longer than ${LONGEST_S} seconds`);
  return c.samples(out, n).slice();
}

const isOgg = b => b[0] === 0x4f && b[1] === 0x67 && b[2] === 0x67 && b[3] === 0x53;

function readOgg(c, file) {
  const [head, , ...packets] = oggPackets(file);
  if (String.fromCharCode(...(head ?? []).slice(0, 8)) !== 'OpusHead') throw new Error('an Ogg file must hold Opus');
  const early = Math.round((head[10] + 256 * head[11]) / 3);      // what the decoder says before the sound begins
  const parts = [];
  let n = 0;
  for (const p of packets) {
    if (p.length === 0 || p.length > 1500) continue;
    c.bytes(c.packet_at(), p.length).set(p);
    const got = c.read_packet(p.length);
    if (got <= 0) continue;                    // one broken packet is a click, not the end
    parts.push(c.samples(c.samples_at(), got).slice());
    n += got;
    if (n - early > LONGEST_S * RATE) throw new Error(`longer than ${LONGEST_S} seconds`);
  }
  const all = new Int16Array(n);
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  return all.subarray(early);
}

function oggPackets(b) {
  const out = [];
  let part = [];
  for (let at = 0; at + 27 <= b.length && isOgg(b.subarray(at));) {
    const n = b[at + 26];
    let from = at + 27 + n;
    for (const size of b.subarray(at + 27, from)) {
      part.push(b.subarray(from, from += size));
      if (size < 255) { out.push(join(part)); part = []; }      // a packet goes on for as long as its pieces are full
    }
    at = from;
  }
  return out;
}

function join(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

// a watch's speaker is small: the loudest moment is brought up to just under the limit
function louder(pcm) {
  let top = 0;
  for (const v of pcm) top = Math.max(top, Math.abs(v));
  if (top < 100) throw new Error('nothing to hear in it');
  const by = Math.min(31000 / top, 8);
  return pcm.map(v => Math.round(v * by));
}

function writeOgg(c, pcm) {
  const late = c.write_start(BITS), head = new Uint8Array(19), tags = new Uint8Array(24);
  head.set([...'OpusHead'].map(l => l.charCodeAt(0)));
  head.set([1, 1, late * 3 & 255, late * 3 >> 8, RATE & 255, RATE >> 8], 8);      // version, mono, what to skip, the rate it came in
  tags.set([...'OpusTags'].map(l => l.charCodeAt(0)));
  tags.set([6], 8);
  tags.set([...'Shades'].map(l => l.charCodeAt(0)), 12);
  const pages = [page([head], 0, 0, 2), page([tags], 0, 1, 0)];
  const count = Math.ceil((pcm.length + late) / FRAME);
  let packets = [];
  for (let k = 0; k < count; k++) {
    const frame = c.samples(c.samples_at(), FRAME);
    frame.fill(0);
    frame.set(pcm.subarray(k * FRAME, (k + 1) * FRAME));
    const n = c.write_packet();
    if (n < 0) throw new Error('could not be written');
    packets.push(c.bytes(c.packet_at(), n).slice());
    const last = k === count - 1;
    if (packets.length === 50 || last) {
      // a page's time is in 48 kHz samples; the last page's says where the sound really ends
      pages.push(page(packets, 3 * (last ? pcm.length + late : (k + 1) * FRAME), pages.length, last ? 4 : 0));
      packets = [];
    }
  }
  return join(pages);
}

const CRC = Uint32Array.from({length: 256}, (_, i) => {
  let r = i << 24;
  for (let k = 0; k < 8; k++) r = r & 0x80000000 ? r << 1 ^ 0x04c11db7 : r << 1;
  return r;
});
function page(packets, time, number, kind) {
  const sizes = packets.flatMap(p => [...Array(Math.floor(p.length / 255)).fill(255), p.length % 255]);
  const out = join([new Uint8Array(27), Uint8Array.from(sizes), ...packets]), view = new DataView(out.buffer);
  view.setUint32(0, 0x4f676753);
  out[5] = kind;                               // 2 begins the file, 4 ends it
  view.setBigUint64(6, BigInt(time), true);
  view.setUint32(14, 1, true);                 // the stream's number: there is only one
  view.setUint32(18, number, true);
  out[26] = sizes.length;
  let crc = 0;
  for (const v of out) crc = crc << 8 ^ CRC[crc >>> 24 ^ v];
  view.setUint32(22, crc, true);
  return out;
}

// the same sound without any packing, for a watch that will not play Opus: 8 kHz, 16 bits
export function wav(pcm) {
  return wavFile(Int16Array.from({length: pcm.length >> 1}, (_, i) => pcm[2 * i] + pcm[2 * i + 1] >> 1), 8000);
}
export function wavFile(pcm, rate) {
  const n = pcm.length, out = new DataView(new ArrayBuffer(44 + 2 * n));
  const words = (at, ...w) => w.forEach((v, i) => out.setUint32(at + 4 * i, v, true));
  out.setUint32(0, 0x52494646); words(4, 36 + 2 * n);
  out.setUint32(8, 0x57415645); out.setUint32(12, 0x666d7420);
  words(16, 16, 1 | 1 << 16, rate, 2 * rate, 2 | 16 << 16);
  out.setUint32(36, 0x64617461); words(40, 2 * n);
  for (let i = 0; i < n; i++) out.setInt16(44 + 2 * i, pcm[i], true);
  return new Uint8Array(out.buffer);
}
