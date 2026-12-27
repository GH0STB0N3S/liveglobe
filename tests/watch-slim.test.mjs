import {test} from 'node:test';
import assert from 'node:assert/strict';
import {slimPlane, feedPlane, tiles, tileName, MARGIN, lonMargin, pathPoints, addFirst, AHEAD_S} from '../scripts/watch-slim.mjs';

test('a plane becomes a short array of whole numbers', () => {
  const p = {hex: 'a2d359', flight: 'SKW3620 ', t: 'E75L', lat: 36.333755, lon: -94.33033, alt_baro: 2100, gs: 125.7, track: 158.54};
  assert.deepEqual(slimPlane(p), ['SKW3620', 'E75L', 363338, -943303, 2100, 126, 159, 0, 0, -1]);
});

test('no callsign falls back to the hex code, missing numbers become -1, ground is 0', () => {
  const p = {hex: 'ab12cd', flight: '', t: '', lat: 1, lon: 2, alt_baro: 'ground', gs: null, track: undefined};
  assert.deepEqual(slimPlane(p), ['AB12CD', '', 10000, 20000, 0, -1, -1, 0, -1, 0]);
  assert.equal(slimPlane({hex: 'x', lat: 0, lon: 0, alt_baro: null})[4], -1);
});

test('climbing 1, descending 2, level or on the ground 0, not told -1; the height by GPS stands in for a missing rate', () => {
  const p = {hex: 'a', lat: 36, lon: -87, alt_baro: 9000};
  const of = (more) => slimPlane(feedPlane({...p, ...more}))[9];
  assert.equal(of({baro_rate: 1800}), 1);
  assert.equal(of({baro_rate: -900}), 2);
  assert.equal(of({baro_rate: 64}), 0);
  assert.equal(of({geom_rate: -640}), 2);
  assert.equal(of({}), -1);
  assert.equal(of({alt_baro: 'ground', baro_rate: 900}), 0);
});

test('military planes are marked with a 1 at the end', () => {
  const p = {hex: 'ae1234', flight: 'RCH123', t: 'C17', lat: 36, lon: -87, alt_baro: 20000, gs: 400, track: 90, mil: 1};
  assert.equal(slimPlane(p)[7], 1);
});

test('tiles are named after their south-west corner, west longitudes negative', () => {
  assert.equal(tileName(36, -87), 't36_-87.json');
});

test('a still plane in the middle of a tile: that tile and, at 36 N, its east and west neighbours (the circle is wider in longitude)', () => {
  const t = tiles(100.4, [{hex: 'a', lat: 36.5, lon: -86.5}]);
  assert.deepEqual([...t.keys()].sort(), ['t36_-86.json', 't36_-87.json', 't36_-88.json']);
  assert.equal(t.get('t36_-87.json').n, 100);
});

test('the longitude margin covers the same distance as the latitude one, so it widens going north', () => {
  assert.ok(Math.abs(lonMargin(0) - MARGIN) < 0.001);
  assert.ok(lonMargin(48) > lonMargin(36) && lonMargin(36) > MARGIN);
  // 25 nm (LiveGlobe's circle) fits inside the margin at the tile's far edge
  assert.ok(lonMargin(48) * 60 * Math.cos((49 * Math.PI) / 180) >= 25);
});

test('a plane that will fly into a tile within 6 minutes is in it; the same plane flying away is not', () => {
  const north = {hex: 'n', lat: 34.0, lon: -86.5, gs: 480, track: 0, alt_baro: 35000};
  const south = {...north, hex: 's', track: 180};
  assert.ok(tiles(0, [north]).has('t35_-87.json'));
  assert.ok(!tiles(0, [south]).has('t35_-87.json'));
  assert.equal(AHEAD_S, 360);
});

test('the path: now, then each minute for 6 minutes; a plane on the ground stays put', () => {
  const pts = pathPoints({lat: 36, lon: -87, gs: 600, track: 0, alt_baro: 30000});
  assert.equal(pts.length, 7);
  assert.ok(Math.abs(pts[6][0] - 37) < 1e-9);   // 600 kt for 6 minutes is 60 nm, one degree north
  assert.equal(pathPoints({lat: 36, lon: -87, gs: 15, track: 90, alt_baro: 'ground'}).length, 1);
});

test('the tiles keep the first copy of a plane, as LiveGlobe does when it merges the state files', () => {
  const m = new Map();
  addFirst(m, [{hex: 'a', lat: 1}]);
  addFirst(m, [{hex: 'a', lat: 2}, {hex: 'b', lat: 3}]);
  assert.equal(m.get('a').lat, 1);
  assert.equal(m.get('b').lat, 3);
});

test('a plane near a corner is also in the neighbouring tiles, within the margin', () => {
  const t = tiles(0, [{hex: 'a', lat: 36.9, lon: -86.1}]);
  assert.deepEqual([...t.keys()].sort(), ['t36_-86.json', 't36_-87.json', 't37_-86.json', 't37_-87.json']);
  for (const [name, tile] of t) {
    const [la, lo] = name.slice(1, -5).split('_').map(Number);
    const p = tile.a[0];
    assert.ok(p[2] / 1e4 >= la - MARGIN && p[2] / 1e4 <= la + 1 + MARGIN);
    assert.ok(p[3] / 1e4 >= lo - lonMargin(la) && p[3] / 1e4 <= lo + 1 + lonMargin(la));
  }
});
