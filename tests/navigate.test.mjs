import {test} from 'node:test';
import assert from 'node:assert/strict';
import {describeStep, lanesText, rainbowSegments, nearestIndex, nextStep, zoomFor, haversineM} from '../src/navigate.js';

test('describeStep: plain words for a turn, a start and an arrival', () => {
  assert.equal(describeStep({maneuver: {type: 'turn', modifier: 'left'}, name: 'Main St'}), 'Turn left onto Main St');
  assert.equal(describeStep({maneuver: {type: 'depart'}, name: ''}), 'Start');
  assert.equal(describeStep({maneuver: {type: 'arrive'}}), 'Arrive at destination');
});

test('lanesText: valid lanes are bracketed; no lane data is said plainly', () => {
  assert.equal(lanesText([{indications: ['left'], valid: false}, {indications: ['straight'], valid: true}]), ' left  [straight]');
  assert.equal(lanesText(undefined), 'no lane data for this turn');
});

test('rainbowSegments: one segment per step, travelled part dimmed', () => {
  const path = [[36.6, -88.3], [36.61, -88.31], [36.62, -88.32]];
  const segs = rainbowSegments(path, 1);
  assert.equal(segs.length, 2);
  assert.equal(segs[0].opacity, 0.25);
  assert.equal(segs[1].opacity, 0.95);
});

test('nearestIndex and nextStep skip steps already passed', () => {
  const path = [[36.6, -88.3], [36.61, -88.31], [36.62, -88.32]];
  assert.equal(nearestIndex(path, {lat: 36.6105, lng: -88.3105}), 1);
  const steps = [
    {location: {lat: 36.6, lng: -88.3}},
    {location: {lat: 36.61, lng: -88.31}},
    {location: {lat: 36.62, lng: -88.32}},
  ];
  const n = nextStep(steps, {lat: 36.6, lng: -88.3}, 0);
  assert.equal(n.index, 1);
});

test('zoomFor: far from a turn zooms out to 12, within two miles zooms in', () => {
  assert.equal(zoomFor(5000), 12);
  assert.equal(zoomFor(1000), 15);
});

test('haversineM: about 111 km per degree of latitude', () => {
  const d = haversineM({lat: 0, lng: 0}, {lat: 1, lng: 0});
  assert.ok(Math.abs(d - 111195) < 200);
});
