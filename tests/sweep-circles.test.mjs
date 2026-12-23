import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync, mkdtempSync, readdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {nmBetween, samplePoints, sweepFor, SWEEP_NM} from '../scripts/sweep-circles.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const statesText = readFileSync(join(root, 'states.json'), 'utf8');
const states = JSON.parse(statesText).states;
const sweep = JSON.parse(readFileSync(join(root, 'scripts/data/sweep-circles.json'), 'utf8'));

test('the saved sweep was made from this states.json (else the job falls back to every state circle)', () => {
  assert.equal(sweep.states_sha256, createHash('sha256').update(statesText).digest('hex'), 'run node scripts/sweep-circles.mjs');
  assert.ok(sweep.circles.length < states.reduce((n, s) => n + s.circles.length, 0), 'fewer asks than state circles');
});

test('every spot of every state circle is inside a sweep circle (points 4 nm apart)', () => {
  for (const c of sweep.circles) {
    assert.ok(c.nm <= SWEEP_NM && c.lon >= -180 && c.lon <= 180 && Math.abs(c.lat) <= 90, JSON.stringify(c));
  }
  let worst = 0;
  for (const [la, lo] of samplePoints(states, 4)) {
    let best = Infinity;
    for (const c of sweep.circles) best = Math.min(best, nmBetween(la, lo, c.lat, c.lon));
    worst = Math.max(worst, best);
    assert.ok(best <= SWEEP_NM - 3, `spot ${la.toFixed(2)},${lo.toFixed(2)} is ${best.toFixed(1)} nm from the nearest sweep circle`);
  }
  assert.ok(worst > 150, `sanity: the farthest spot is ${worst.toFixed(0)} nm out`);
});

test('sweepFor: a changed states.json means every state circle is asked', () => {
  const t = {states: [{circles: [{lat: 1, lon: 2, nm: 3}]}, {circles: [{lat: 4, lon: 5, nm: 6}]}]};
  assert.deepEqual(sweepFor(t, {states_sha256: 'x', circles: [{lat: 0, lon: 0, nm: 250}]}, 'y'),
    {circles: [{lat: 1, lon: 2, nm: 3}, {lat: 4, lon: 5, nm: 6}], fresh: false});
  assert.equal(sweepFor(t, {states_sha256: 'y', circles: [{lat: 0, lon: 0, nm: 250}]}, 'y').fresh, true);
  assert.equal(sweepFor(t, null, 'y').fresh, false);
});

// The real job script with a one-circle sweep: states get the planes inside their own circles, and the watch tiles
// are also written into m/<5-minute mark>/ with an empty tile for every covered square without planes.
test('aircraft-states with a sweep: planes sorted into states by distance, tiles in the 5-minute folder', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lg-sweep-'));
  const st = JSON.stringify({states: [
    {abbr: 'AA', circles: [{lat: 40, lon: -100, nm: 50}]},
    {abbr: 'BB', circles: [{lat: 41, lon: -101, nm: 50}]},
    {abbr: 'CC', circles: [{lat: 35, lon: -100, nm: 120}]},
  ]});
  writeFileSync(join(dir, 'states.json'), st);
  writeFileSync(join(dir, 'sweep.json'), JSON.stringify({states_sha256: createHash('sha256').update(st).digest('hex'),
    circles: [{lat: 38, lon: -100.5, nm: 250}]}));
  const stub = join(dir, 'stub.mjs');
  writeFileSync(stub, `
    let clock = 2_000_000_100_000; let calls = 0;
    Date.now = () => clock;
    globalThis.setTimeout = (fn) => { Promise.resolve().then(fn); return 0; };
    globalThis.fetch = async (url) => {
      if (!String(url).includes('/lat/38/lon/-100.5/dist/250')) return {ok: false, status: 503};
      calls += 1; clock += 5_000;
      return {ok: true, status: 200, json: async () => ({aircraft: [
        {hex: 'aaa', flight: 'ONE', lat: 40.2, lon: -100.2, gs: 0, track: 0, alt_baro: 30000},
        {hex: 'bbb', flight: 'TWO', lat: 41.2, lon: -101.2, gs: 0, track: 0, alt_baro: 30000},
        {hex: 'far', flight: 'FAR', lat: 42.4, lon: -98.0, gs: 0, track: 0, alt_baro: 30000},
      ]})};
    };`);
  const script = join(root, 'scripts/aircraft-states.mjs');
  execFileSync(process.execPath, ['--import', stub, script, join(dir, 'out'), join(dir, 'none.json')],
    {cwd: dir, stdio: 'pipe', env: {...process.env, LG_SWEEP_FILE: join(dir, 'sweep.json')}});
  const read = (f) => JSON.parse(readFileSync(join(dir, 'out', f), 'utf8'));
  assert.deepEqual(read('AA.json').aircraft.map((a) => a.hex), ['aaa']);
  assert.deepEqual(read('BB.json').aircraft.map((a) => a.hex), ['bbb']);
  assert.deepEqual(read('CC.json').aircraft, []);
  const slot = Math.floor(2_000_000_100 / 300) * 300;
  const top = readdirSync(join(dir, 'out')).filter((f) => /^t-?\d+_-?\d+\.json$/.test(f));
  const inFolder = readdirSync(join(dir, 'out', 'm', String(slot)));
  assert.ok(top.length > 0);
  for (const f of top) assert.deepEqual(read(`m/${slot}/${f}`), read(f), `${f} is the same in the folder`);
  const empties = inFolder.filter((f) => !top.includes(f));
  assert.ok(empties.length > 0, 'empty tiles for covered squares without planes');
  for (const f of empties) {
    assert.deepEqual(read(`m/${slot}/${f}`).a, []);
    const [, la, lo] = /^t(-?\d+)_(-?\d+)\.json$/.exec(f).map(Number);
    assert.ok([[40, -100, 50], [41, -101, 50], [35, -100, 120]].some(([cl, co, r]) => nmBetween(cl, co, la + 0.5, lo + 0.5) <= r), `${f} is in coverage`);
  }
  assert.ok(!inFolder.includes('t42_-98.json'), 'no tile for the plane outside every state circle');
});
