// The satellites' keeper, with a made-up source. The last test needs satellite.js (npm install --no-save satellite.js@7.2.0).
import {test, beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Keeper, kind, junkName, DEBRIS, STAGE, REFRESH_S, AGAIN_S, TOO_OLD_S, SLOT_S} from './sats.js';
import {satPasses, parseTle} from '../../scripts/watch-sats.mjs';

const real = await import('satellite.js').catch(() => null);
const none = {gstime: () => 0, twoline2satrec: () => ({}), propagate: () => null};
const line2 = (mm) => '2 25544  51.6000 100.0000 0001000 100.0000 100.0000 ' + mm + '000000    10';
const list = (n) => Array.from({length: n}, (_, i) => `SAT ${i}\n1 25544U 98067A   26355.5\n${line2('15.0')}\n`).join('');
let asked, answer, disk;
beforeEach(() => { asked = 0; answer = () => new Response(list(6000)); disk = []; globalThis.fetch = async () => { asked++; return answer(); }; });
const make = () => new Keeper({sat: none, load: () => disk, save: (p) => { disk = p; }, later: () => {}});

test('satellites, junk, and what flies too high', () => {
  const of = (name, mm = '15.0') => kind({name, line2: line2(mm)});
  for (const n of ['ISS (ZARYA)', 'STARLINK-1007', 'HST', 'DEBUT', 'TBA - TO BE ASSIGNED']) assert.equal(of(n), 0, n);
  for (const n of ['COSMOS 1408 DEB', 'FALCON 9 R/B', 'SL-16 R/B']) assert.equal(of(n), 1, n);
  assert.equal(of('GPS BIIF-2', '02.0'), -1);
  assert.equal(of('DELTA 1 DEB', '02.0'), -1);
});
test('junk: every piece has a name of its own, and says what it came from', () => {
  const j = (name) => junkName({name, line1: '1 01314U 98067A   26355.5'});
  assert.deepEqual(j('FENGYUN 1C DEB'), {name: 'DEB 1314', model: DEBRIS, from: 'FENGYUN 1C'});
  assert.deepEqual(j('FALCON 9 R/B'), {name: 'RKT 1314', model: STAGE, from: 'FALCON 9'});
  assert.deepEqual(j('THOR ABLESTAR R/B DEB'), {name: 'DEB 1314', model: DEBRIS, from: 'THOR ABLESTAR'});
});
test('one download for many asks at once, and none again until it is old', async () => {
  const k = make(), t = 1e9;
  const all = await Promise.all([k.square(1, 1, t), k.square(2, 2, t), k.square(1, 1, t)]);
  assert.ok(all.every((r) => r.status === 200 && r.body.n % SLOT_S === 0));
  await k.square(3, 3, t + REFRESH_S - 1);
  assert.equal(asked, 1);
  await k.square(3, 3, t + REFRESH_S + 1); await k.running;
  assert.equal(asked, 2);
});
test('after a restart the stored orbits are used', async () => {
  await make().square(1, 1, 1e9);
  const k = make();
  assert.equal((await k.square(1, 1, 1e9 + 60)).status, 200);
  assert.equal(k.sets[0].length, 6000);
  assert.equal(asked, 1);
});
test('source down: the old orbits go on, asked again only after a while, and too old ones are not used', async () => {
  const k = make(), t = 1e9;
  await k.square(1, 1, t);
  answer = () => new Response('out', {status: 500});
  const u = t + REFRESH_S + 1;
  assert.equal((await k.square(1, 1, u)).status, 200); await k.running;
  await k.square(1, 1, u + 60);
  assert.equal(asked, 2);
  await k.square(1, 1, u + AGAIN_S + 1); await k.running;
  assert.equal(asked, 3);
  assert.equal((await k.square(1, 1, t + TOO_OLD_S + 1)).status, 503);
});
test('a short or broken list never replaces a good one', async () => {
  const k = make(), t = 1e9;
  await k.square(1, 1, t);
  for (const bad of ['', '<html>', list(20)]) {
    answer = () => new Response(bad);
    k.triedAt = 0; await k.square(1, 1, t + REFRESH_S + 1); await k.running;
  }
  assert.equal(k.sets[0].length, 6000);
});
test('the same passes as working out every one', {skip: !real || !process.env.TLE_FILE}, async () => {
  const text = readFileSync(process.env.TLE_FILE, 'utf8'), t = Math.floor(Date.now() / 1000 / SLOT_S) * SLOT_S;
  answer = () => new Response(text);
  const k = new Keeper({sat: real, load: () => [], save() {}, later() {}}), squares = [[37, -89], [40, -74], [0, 0], [-34, 151], [52, 179], [70, 25], [89, 0]];
  const on = (n) => squares.some(([a, b]) => n === `t${a}_${b}.json`), sort = (a) => a.map(String).sort();
  const full = satPasses(real, parseTle(text).filter((r) => kind(r) === 0), t, on);
  for (const [a, b] of squares) {
    const s = (await k.square(a, b, t + 1)).body.s;
    assert.ok(s.length > 0);
    assert.deepEqual(sort(s), sort(full.get(`t${a}_${b}.json`) ?? []), `${a}, ${b}`);
  }
  // the same orbits, called junk
  const junk = text.replace(/^([^12\n].*|[12][^ \n].*)$/gm, '$1 DEB'), g = new Keeper({sat: real, load: () => [], save() {}, later() {}});
  g.sets = [[], parseTle(junk).filter((r) => kind(r) === 1)]; g.at = t;
  for (const [a, b] of squares) {
    const s = (await g.square(a, b, t + 1, true)).body.s, f = full.get(`t${a}_${b}.json`) ?? [];
    assert.deepEqual(sort(s.map((p) => p.slice(2, 9))), sort(f.map((p) => p.slice(2))), `junk ${a}, ${b}`);
    assert.ok(s.every((p) => p.length === 10 && p[1] === DEBRIS && /^DEB \w+$/.test(p[0])));
  }
});
