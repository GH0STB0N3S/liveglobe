import {test} from 'node:test';
import assert from 'node:assert/strict';
import {alerts} from '../src/layers/alerts.js';

const feature = (eventtype) => ({properties: {iscurrent: 'true', eventtype, alertlevel: 'Green', name: 'x'}, geometry: {coordinates: [10, 20]}});

test('each GDACS disaster type gets its own icon', () => {
  const types = ['TC', 'FL', 'VO', 'DR', 'WF', 'TS'];
  const icons = types.map((t) => alerts.parse({features: [feature(t)]}).points[0].icon);
  assert.equal(new Set(icons).size, types.length);
  for (const i of icons) assert.match(i, /^ti-/);
});

test('an unknown type falls back to the generic alert icon', () => {
  assert.equal(alerts.parse({features: [feature('ZZ')]}).points[0].icon, 'ti-alert-triangle');
});
