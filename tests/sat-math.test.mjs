import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseTle, wikiTitle, satCategory, withinKm} from '../src/sat-math.js';

const SAMPLE = `ISS (ZARYA)
1 25544U 98067A   24001.50000000  .00016717  00000+0  10270-3 0  9000
2 25544  51.6400 208.9163 0006317  69.9862  25.2906 15.54225995 67660
STARLINK-1007
1 44713U 19074A   24001.50000000  .00001000  00000+0  50000-4 0  9990
2 44713  53.0500 100.0000 0001000  90.0000 270.0000 15.19000000 10000
`;

test('parseTle reads name, catalogue number and both lines', () => {
  const recs = parseTle(SAMPLE);
  assert.equal(recs.length, 2);
  assert.equal(recs[0].name, 'ISS (ZARYA)');
  assert.equal(recs[0].norad, 25544);
  assert.ok(recs[0].line1.startsWith('1 25544'));
  assert.equal(recs[1].norad, 44713);
});

test('parseTle skips broken blocks', () => {
  assert.equal(parseTle('JUNK\nnot a line\nnot either\n').length, 0);
});

test('wikiTitle uses the alias for the ISS and the name otherwise', () => {
  assert.equal(wikiTitle(25544, 'ISS (ZARYA)'), 'International Space Station');
  assert.equal(wikiTitle(44713, 'STARLINK-1007'), 'Starlink');
  assert.equal(wikiTitle(12345, 'GPS BIIR-2'), 'Global Positioning System');
  assert.equal(wikiTitle(99999, 'COSMOS 1408 DEB'), 'COSMOS 1408 DEB');
});

test('satCategory gives a backup icon by name', () => {
  assert.equal(satCategory('STARLINK-1007').icon, 'ti-antenna');
  assert.equal(satCategory('GPS BIIR-2').icon, 'ti-map-pin');
  assert.equal(satCategory('WHATEVER-1').icon, 'ti-satellite');
});

test('withinKm: 25 miles is about 40 km, and a point 1 degree away is outside', () => {
  const c = {lat: 36.6, lng: -88.3};
  assert.equal(withinKm(36.6, -88.3, c, 40.2), true);
  assert.equal(withinKm(37.6, -88.3, c, 40.2), false);
});
