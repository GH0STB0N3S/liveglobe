import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, writeFileSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {moveBy, alignStates} from '../scripts/snapshot-time.mjs';
import {projectPlane} from '../src/layers/planes.js';

test('moveBy uses LiveGlobe\'s own projection, exactly', () => {
  const a = {hex: 'a1', lat: 37.5, lon: -86.2, gs: 452, track: 63};
  const m = moveBy(a, 97);
  const p = projectPlane({lat: a.lat, lng: a.lon, track: a.track, info: {speedKt: a.gs}, fixAt: 0}, 97_000);
  assert.equal(m.lat, p.lat);
  assert.equal(m.lon, p.lng);
  assert.equal(m.hex, 'a1');
  assert.equal(a.lat, 37.5, 'the original is not changed');
});

test('moveBy: 450 kt due north for 2 minutes is 15 nm (0.25 degrees)', () => {
  const m = moveBy({lat: 40, lon: -100, gs: 450, track: 0}, 120);
  assert.ok(Math.abs(m.lat - 40.25) < 0.001, `${m.lat}`);
  assert.ok(Math.abs(m.lon + 100) < 1e-9);
});

test('moveBy leaves planes with no speed, no track or no shift alone', () => {
  for (const [a, s] of [[{lat: 1, lon: 2, gs: null, track: 90}, 60], [{lat: 1, lon: 2, gs: 300, track: null}, 60],
    [{lat: 1, lon: 2, gs: 300, track: 90}, 0], [{lat: 1, lon: 2, gs: 0, track: 90}, 60]]) {
    assert.equal(moveBy(a, s), a);
  }
});

test('alignStates moves each plane from its own arrival to the end time', () => {
  const early = {hex: 'e', lat: 40, lon: -100, gs: 360, track: 0};
  const late = {hex: 'l', lat: 40, lon: -100, gs: 360, track: 0};
  const at = new Map([[early, 1000], [late, 1100]]);
  const out = alignStates([{state: 'A', aircraft: [early]}, {state: 'B', aircraft: [late]}], at, 1100);
  assert.ok(Math.abs(out[0].aircraft[0].lat - (40 + 10 / 60)) < 0.001, 'moved 100 s at 360 kt = 10 nm');
  assert.equal(out[1].aircraft[0], late, 'the last answer is not moved');
  assert.equal(out[1].state, 'B');
});

// The real script, run against a stand-in feed: 2 states, the second answered 90 s after the first.
test('aircraft-states: files and watch tiles carry the last answer\'s time, planes moved to it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lg-snap-'));
  writeFileSync(join(dir, 'states.json'), JSON.stringify({states: [
    {abbr: 'AA', circles: [{lat: 40, lon: -100, nm: 50}]},
    {abbr: 'BB', circles: [{lat: 41, lon: -101, nm: 50}]},
  ]}));
  const stub = join(dir, 'stub.mjs');
  writeFileSync(stub, `
    let clock = 2_000_000_000_000; let calls = 0;
    Date.now = () => clock;
    globalThis.setTimeout = (fn) => { Promise.resolve().then(fn); return 0; };
    globalThis.fetch = async (url) => {
      if (!String(url).includes('/lat/')) return {ok: false, status: 503};
      calls += 1; clock += 90_000;          // each answer arrives 90 s after the one before
      const aircraft = calls === 1
        ? [{hex: 'aaa', flight: 'ONE', lat: 40.2, lon: -100.2, gs: 360, track: 0, alt_baro: 30000}]
        : [{hex: 'bbb', flight: 'TWO', lat: 41.2, lon: -101.2, gs: 360, track: 0, alt_baro: 30000}];
      return {ok: true, status: 200, json: async () => ({aircraft})};
    };`);
  const script = fileURLToPath(new URL('../scripts/aircraft-states.mjs', import.meta.url));
  execFileSync(process.execPath, ['--import', stub, script, join(dir, 'out'), join(dir, 'none.json')], {cwd: dir, stdio: 'pipe'});
  const read = (f) => JSON.parse(readFileSync(join(dir, 'out', f), 'utf8'));
  const last = (2_000_000_000_000 + 180_000) / 1000;
  const aa = read('AA.json'); const bb = read('BB.json');
  assert.equal(aa.now, last);
  assert.equal(bb.now, last);
  assert.ok(Math.abs(aa.aircraft[0].lat - (40.2 + 9 / 60)) < 0.001, `AA's plane moved 90 s at 360 kt: ${aa.aircraft[0].lat}`);
  assert.equal(bb.aircraft[0].lat, 41.2, 'the last answer\'s plane is where the feed put it');
  assert.equal(aa.aircraft[0].at, undefined, 'no arrival time in the files');
  const t = read('t40_-101.json');
  assert.equal(t.n, Math.round(last));
  assert.ok(Math.abs(t.a[0][2] - (40.2 + 9 / 60) * 1e4) <= 1, `tile copy moved too: ${t.a[0][2]}`);
});
