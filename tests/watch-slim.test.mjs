import {test} from 'node:test';
import assert from 'node:assert/strict';
import {slimPlane, slimState, slimIndex} from '../scripts/watch-slim.mjs';

test('a plane becomes a short array of whole numbers', () => {
  const p = {hex: 'a2d359', flight: 'SKW3620 ', t: 'E75L', lat: 36.333755, lon: -94.33033, alt_baro: 2100, gs: 125.7, track: 158.54};
  assert.deepEqual(slimPlane(p), ['SKW3620', 'E75L', 363338, -943303, 2100, 126, 159]);
});

test('no callsign falls back to the hex code, missing numbers become -1, ground is 0', () => {
  const p = {hex: 'ab12cd', flight: '', t: '', lat: 1, lon: 2, alt_baro: 'ground', gs: null, track: undefined};
  assert.deepEqual(slimPlane(p), ['AB12CD', '', 10000, 20000, 0, -1, -1]);
  assert.equal(slimPlane({hex: 'x', lat: 0, lon: 0, alt_baro: null})[4], -1);
});

test('a state file keeps every plane and a whole-second time', () => {
  const s = slimState(1797807333.666, [{hex: 'a', lat: 0, lon: 0}, {hex: 'b', lat: 1, lon: 1}]);
  assert.equal(s.n, 1797807334);
  assert.equal(s.a.length, 2);
});

test('the index lists each state with its circles', () => {
  const idx = slimIndex({states: [{abbr: 'KY', circles: [{lat: 37.123, lon: -85.4567, nm: 120}]}]});
  assert.deepEqual(idx, {s: [['KY', [[37123, -85457, 120]]]]});
});
