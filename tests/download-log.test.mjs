import {test} from 'node:test';
import assert from 'node:assert/strict';
import {appendEntry} from '../src/download-log.js';

test('appendEntry puts the newest first and keeps only the most recent entries', () => {
  let list = [];
  for (let i = 1; i <= 5; i += 1) list = appendEntry(list, {n: i}, 3);
  assert.deepEqual(list.map((e) => e.n), [5, 4, 3]);
});
