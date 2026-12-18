import {test} from 'node:test';
import assert from 'node:assert/strict';
import {warPoints, WAR_ZONES} from '../src/war-zones.js';

test('every war zone is a red point with a real position', () => {
  const pts = warPoints();
  assert.equal(pts.length, WAR_ZONES.length);
  for (const p of pts) {
    assert.equal(p.color, '#ff2a2a');
    assert.ok(Number.isFinite(p.lat) && Number.isFinite(p.lng));
  }
});
