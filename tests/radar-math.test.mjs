import {test} from 'node:test';
import assert from 'node:assert/strict';
import {radarPoint, hitPlane, infoLines, REFRESH_MIN_S} from '../src/radar-math.js';

const home = {lat: 36.6, lng: -88.3};

test('an aircraft over the user sits at the centre', () => {
  assert.deepEqual(radarPoint(36.6, -88.3, home, 40), {x: 0, y: 0});
});

test('north is up on the box and east is right', () => {
  const north = radarPoint(36.6 + 20 / 111.32, -88.3, home, 40);
  assert.ok(Math.abs(north.x) < 1e-9);
  assert.ok(north.y < 0 && Math.abs(north.y + 0.5) < 1e-6);
  const east = radarPoint(36.6, -88.3 + 20 / (111.32 * Math.cos(36.6 * Math.PI / 180)), home, 40);
  assert.ok(east.x > 0 && Math.abs(east.x - 0.5) < 1e-6);
});

test('aircraft beyond the radius are left out', () => {
  assert.equal(radarPoint(37.6, -88.3, home, 40), null);
});

test('a tap picks the nearest dot within reach, and nothing further away', () => {
  const planes = [{info: {hex: 'a'}, dot: {x: 50, y: 50}}, {info: {hex: 'b'}, dot: {x: 56, y: 50}}, {info: {hex: 'c'}, dot: null}];
  assert.equal(hitPlane(planes, 54, 50).info.hex, 'b');
  assert.equal(hitPlane(planes, 200, 200), null);
});

test('details show the callsign, and the minimum refresh is 5 seconds', () => {
  const p = {fixAt: 1000, info: {callsign: 'DAL123', type: 'B738', altitudeFt: 32000, speedKt: 450, track: 270}};
  const lines = infoLines(p, 6000);
  assert.equal(lines[0], 'DAL123 · B738');
  assert.ok(lines.includes('snapshot 5 s old (position estimated since)'));
  assert.equal(REFRESH_MIN_S, 300);
  assert.ok(lines.some((l) => l.startsWith('minimum refresh 5 min')));
});
