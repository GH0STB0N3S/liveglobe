import {test} from 'node:test';
import assert from 'node:assert/strict';
import {alliances, allianceOf, ALLIANCES} from '../src/layers/alliances.js';

test('a country in NATO and the EU takes the NATO colour', () => {
  assert.equal(allianceOf('Germany').key, 'nato');
});

test('an EU country outside NATO takes the EU colour', () => {
  assert.equal(allianceOf('Austria').key, 'eu');
});

test('a BRICS country outside NATO and the EU takes the BRICS colour', () => {
  assert.equal(allianceOf('India').key, 'brics');
});

test('a country in no alliance has no colour', () => {
  assert.equal(allianceOf('Japan'), null);
});

test('parse shades only member countries and counts them', () => {
  const json = {features: [
    {properties: {name: 'Germany'}, geometry: {type: 'Polygon', coordinates: []}},
    {properties: {name: 'Japan'}, geometry: {type: 'Polygon', coordinates: []}},
    {properties: {name: 'India'}, geometry: {type: 'Polygon', coordinates: []}},
  ]};
  const out = alliances.parse(json);
  assert.equal(out.polygons.length, 2);
  assert.equal(out.polygons[0].capColor, ALLIANCES[0].colour);
  assert.match(out.summary, /1 NATO, 0 EU, 1 BRICS/);
});
