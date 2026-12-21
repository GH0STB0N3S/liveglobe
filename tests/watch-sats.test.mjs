import test from 'node:test';
import assert from 'node:assert/strict';
import {parseTle, satModel, shortName} from '../scripts/watch-sats.mjs';

test('watch satellites: TLE text splits into named sets', () => {
  const t = 'ISS (ZARYA)\n1 25544U 98067A   26355.5 x\n2 25544  51.6 y\nSTARLINK-1007\n1 44713U a\n2 44713 b\n';
  const r = parseTle(t);
  assert.equal(r.length, 2);
  assert.equal(r[1].name, 'STARLINK-1007');
  assert.ok(r[1].line2.startsWith('2 44713'));
});

test('watch satellites: names and models match the watch', () => {
  assert.equal(satModel('ISS (ZARYA)'), 16);
  assert.equal(satModel('STARLINK-1007'), 17);
  assert.equal(satModel('HST'), 18);
  assert.equal(satModel('NOAA 19'), 19);
  assert.equal(shortName('ISS (ZARYA)'), 'ISS');
  assert.equal(shortName('STARLINK-1007'), '1007');
  assert.equal(shortName('HST'), 'HUBBLE');
});
