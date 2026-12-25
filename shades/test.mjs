import test from 'node:test';
import assert from 'node:assert/strict';
import {inflateSync} from 'node:zlib';
import {ShadesStore, sha256, clean, cleanCard, KEYS, KEEP_S} from './store/worker.js';
import door from './site/public/_worker.js';
import {jpegSize, paint, png, W, H} from './store/filter.js';

const WK = 'a'.repeat(64), AK = 'b'.repeat(64);
const keys = {watch: await sha256(WK), assistant: await sha256(AK)};
function make() {
  const m = new Map(), clock = {t: 1e12, alarm: 0};
  const storage = {get: async k => m.get(k), put: async (k, v) => void m.set(k, structuredClone(v)),
    delete: async k => m.delete(k), setAlarm: async t => { clock.alarm = t; }};
  const s = new ShadesStore({storage}, {}, keys, () => clock.t);
  const ask = (path, method = 'GET', key = null, body) => s.fetch(new Request('https://x' + path, {method, body,
    headers: key ? {Authorization: 'Bearer ' + key} : {}}));
  return {s, m, clock, ask, watch: async () => (await ask('/watch', 'GET', WK)).json()};
}
const say = b => JSON.stringify(b);

test('each key opens only its own door', async () => {
  const {ask} = make();
  assert.equal((await ask('/watch')).status, 401);
  assert.equal((await ask('/watch', 'GET', AK)).status, 401);
  assert.equal((await ask('/status', 'POST', WK, say({state: 'idle'}))).status, 401);
  assert.equal((await ask('/photo', 'POST', WK, 'x')).status, 401);
  assert.equal((await ask('/watch', 'GET', WK)).status, 200);
  assert.match(KEYS.watch, /^[0-9a-f]{64}$/);
  assert.notEqual(KEYS.watch, KEYS.assistant);
});
test('a status shows, then goes idle after 30 seconds', async () => {
  const t = make();
  assert.deepEqual(await t.watch(), {s: 'idle'});
  await t.ask('/status', 'POST', AK, say({state: 'thinking'}));
  assert.equal((await t.watch()).s, 'thinking');
  t.clock.t += 31000;
  assert.equal((await t.watch()).s, 'idle');
});
test('bad messages are refused and change nothing', async () => {
  const t = make();
  for (const b of ['{', 'null', '[]', say({state: 'x'}), say({state: 'idle', card: {}}), say({state: 'idle', card: 4})]) {
    assert.equal((await t.ask('/status', 'POST', AK, b)).status, 400, b);
  }
  assert.equal((await t.ask('/status', 'POST', AK, ' '.repeat(5000))).status, 413);
  assert.equal((await t.ask('/photo', 'POST', AK, 'not a picture')).status, 400);
  assert.deepEqual(await t.watch(), {s: 'idle'});
});
test('a card is cut to what fits and forgotten after 15 minutes', async () => {
  const t = make();
  const card = {title: 'Weather', big: '72°', label: 'sunny – Café', rows: [{label: 'Rain', value: '10%', percent: 10},
    {label: 'x'.repeat(50), value: 5, percent: 900}, {label: 'no bar', value: 'ok'}, {label: 'fourth', value: 1}]};
  await t.ask('/status', 'POST', AK, say({state: 'talking', card}));
  const w = await t.watch();
  assert.deepEqual(w.c, {t: 'WEATHER', b: '72°', l: 'SUNNY - CAFE', r: [['RAIN', '10%', 10],
    ['XXXXXXXXX', '5', 100], ['NO BAR', 'OK', -1]]});
  assert.equal(w.n, 1);
  t.clock.t += KEEP_S * 1000;
  assert.deepEqual(await t.watch(), {s: 'idle'});
  await t.s.alarm();
  assert.deepEqual([...t.m.keys()], ['count']);
});
test('text the watch cannot draw is dropped', () => {
  assert.equal(clean('héllo 😀 {x}|~', 20), 'HELLO X');
  assert.equal(cleanCard({rows: [null, 3]}), null);
});
test('the picture has a valid palette PNG in watch colours, and a card replaces it', async () => {
  const px = new Uint8Array(320 * 240 * 4);
  for (let i = 0; i < 320 * 240; i++) px.set(i % 320 < 160 ? [250, 210, 20, 255] : [30, 90, 40, 255], i * 4);
  const out = await png(paint({width: 320, height: 240, data: px}));
  const v = new DataView(out.buffer);
  assert.equal(v.getUint32(16), W); assert.equal(v.getUint32(20), H);
  let at = 8, pal, raw;
  while (at < out.length) {
    const n = v.getUint32(at), type = String.fromCharCode(...out.subarray(at + 4, at + 8));
    if (type === 'PLTE') pal = out.subarray(at + 8, at + 8 + n);
    if (type === 'IDAT') raw = inflateSync(out.subarray(at + 8, at + 8 + n));
    at += n + 12;
  }
  assert.ok(pal.every(c => c % 85 === 0));
  assert.equal(raw.length, (W + 1) * H);
  const t = make(), id = 'c'.repeat(32);
  await t.s.db.put('png', {id, png: out, at: t.clock.t});
  await t.s.show({photo: {i: id, t: 'A', l: ''}});
  assert.equal((await t.watch()).p.i, id);
  assert.equal((await t.ask(`/i/${id}.png`)).headers.get('Content-Type'), 'image/png');
  assert.equal((await t.ask(`/i/${'d'.repeat(32)}.png`)).status, 404);
  await t.ask('/status', 'POST', AK, say({state: 'idle', card: {title: 'x'}}));
  assert.equal((await t.ask(`/i/${id}.png`)).status, 404);
  assert.equal((await t.watch()).p, undefined);
});
test('a huge or broken JPEG is refused from its header', () => {
  assert.deepEqual(jpegSize(Uint8Array.of(255, 216, 255, 192, 0, 17, 8, 1, 0, 2, 0, 3, 0, 0)), {height: 256, width: 512});
  assert.throws(() => jpegSize(Uint8Array.of(1, 2)), /not a JPEG/);
  assert.throws(() => jpegSize(Uint8Array.of(255, 216, 0, 0)), /no size/);
});
test('the public door passes only the known paths', async () => {
  const env = {STORE: {idFromName: x => x, get: () => ({fetch: () => new Response('in')})}};
  const at = async p => (await door.fetch(new Request('https://x' + p), env)).status;
  assert.deepEqual([await at('/watch'), await at('/status'), await at('/'), await at('/i/x.png')], [200, 200, 404, 404]);
});
