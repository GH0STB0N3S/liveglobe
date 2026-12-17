import {test} from 'node:test';
import assert from 'node:assert/strict';
import {minutesOf, clockLabel, sunFraction, skyState, skyPhrase} from '../src/sun-math.js';

test('reads a local ISO time into minutes after midnight', () => {
  assert.equal(minutesOf('2026-12-17T07:02'), 7 * 60 + 2);
  assert.equal(minutesOf('2026-12-17T16:51'), 16 * 60 + 51);
});

test('formats clock times for the card', () => {
  assert.equal(clockLabel(7 * 60 + 2), '7:02 AM');
  assert.equal(clockLabel(16 * 60 + 51), '4:51 PM');
  assert.equal(clockLabel(12 * 60), '12:00 PM');
  assert.equal(clockLabel(0), '12:00 AM');
});

test('the sun marker sits at 0 at sunrise, 1 at sunset, and is held at the ends', () => {
  const rise = minutesOf('2026-12-17T07:02');
  const set = minutesOf('2026-12-17T16:51');
  assert.equal(sunFraction(rise, rise, set), 0);
  assert.equal(sunFraction(set, rise, set), 1);
  assert.equal(sunFraction(rise - 60, rise, set), 0);
  assert.equal(sunFraction(set + 60, rise, set), 1);
  assert.ok(Math.abs(sunFraction(13 * 60 + 30, rise, set) - 0.6587) < 0.001);
});

test('a broken day length gives 0, not a division by zero', () => {
  assert.equal(sunFraction(600, 700, 700), 0);
});

test('sky state: rain beats cloud, cloud beats clear', () => {
  assert.equal(skyState(0.1, 90), 'rain');
  assert.equal(skyState(0, 80), 'cloudy');
  assert.equal(skyState(0, 20), 'clear');
});

test('one state for every hour reads as one plain sentence', () => {
  const labels = (i) => `${i} PM`;
  assert.equal(skyPhrase(['clear', 'clear', 'clear'], labels), 'Clear for the next 3 hours');
});

test('a change in the hours reads as "until ... then ..."', () => {
  const labels = (i) => ({7: '7 AM', 3: '3 PM'})[i] ?? `${i}h`;
  const states = ['clear', 'clear', 'clear', 'rain', 'rain'];
  assert.equal(skyPhrase(states, (i) => `${i}h`), 'Clear until 3h, then rain');
  const two = ['clear', 'clear', 'rain', 'rain', 'cloudy'];
  assert.equal(skyPhrase(two, (i) => `${i}h`), 'Clear until 2h, then rain until 4h, then cloudy');
  assert.equal(skyPhrase([], labels), '');
});
