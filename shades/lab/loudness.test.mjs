import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { jawTrack } from '../store/loudness.js';

const RATE = 16000;
const sound = (ms, f) => Int16Array.from({ length: RATE * ms / 1000 }, (_, i) => f(i / RATE));

// a made-up voice: syllables of changing length and height with pauses and a little hiss, the same on every run
function babble() {
  let seed = 7;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const out = [];
  while (out.length < RATE * 6) {
    const n = Math.floor(RATE * (0.06 + 0.25 * rnd())), high = rnd() < 0.2 ? 0 : 1500 + 20000 * rnd(), tone = 90 + 200 * rnd();
    for (let i = 0; i < n; i++) out.push(Math.round(high * Math.sin(Math.PI * i / n) * Math.sin(2 * Math.PI * tone * i / RATE) + 300 * (rnd() - 0.5)));
  }
  return Int16Array.from(out);
}

function wav(pcm) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length * 2, 4); h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(RATE, 24);
  h.writeUInt32LE(RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length * 2, 40);
  return Buffer.concat([h, Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength)]);
}

test('silence and very soft hiss keep the jaw shut', () => {
  assert.equal(jawTrack(new Int16Array(0), RATE), '');
  assert.match(jawTrack(new Int16Array(RATE), RATE), /^0{21}$/);
  assert.match(jawTrack(sound(1000, t => 10 * Math.sin(9000 * t)), RATE), /^0{21}$/);
});

test('a tone burst opens and shuts the jaw on time', () => {
  const s = jawTrack(sound(2000, t => (t >= 0.6 && t < 1.2 ? 12000 * Math.sin(2 * Math.PI * 220 * t) : 0)), RATE);
  assert.ok(Math.abs(s.search(/[1-9]/) - 12) <= 1, s);                 // opens at 0.6 s
  assert.ok(Math.abs(s.search(/[0-3]+$/) - 24) <= 1, s);              // starts to shut at 1.2 s
  assert.match(s, /4{10}/);
  // the fall is meant to take a while: 90 ms release down to the gate at 6%, so about 250 ms
  assert.ok(Math.abs(s.search(/0*$/) - 29) <= 1, s);
});

test('no height ever lasts a single step as a spike or a dip', () => {
  const s = [...jawTrack(babble(), RATE)].map(Number);
  assert.ok(new Set(s).size === 5, 'all five heights are used');
  for (let i = 1; i < s.length - 1; i++) assert.ok((s[i] - s[i - 1]) * (s[i] - s[i + 1]) <= 0, `step ${i}`);
});

// the watch project lives next door on the maker's machine; elsewhere there is nothing to compare with
const tool = process.env.MAKE_TRACK || fileURLToPath(new URL('../../../fenix8-face/shades/lab/lipsync/make_track.py', import.meta.url));
test('the same answer as the Python tool', { skip: !existsSync(tool) }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'jaw-'));
  try {
    for (const pcm of [babble(), babble().subarray(0, 50123), new Int16Array(5000)]) {
      writeFileSync(join(dir, 'a.wav'), wav(pcm));
      assert.equal(execFileSync('python3', [tool, join(dir, 'a.wav')], { encoding: 'utf8' }).trim(), jawTrack(pcm, RATE));
    }
  } finally { rmSync(dir, { recursive: true }); }
});
