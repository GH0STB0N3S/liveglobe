import {test} from 'node:test';
import assert from 'node:assert/strict';
import {currentEventsUrl, parseCurrentEvents} from '../src/wiki-news.js';

test('the day page name uses the UTC date', () => {
  const url = currentEventsUrl(new Date(Date.UTC(2026, 11, 18, 3, 0)));
  assert.ok(url.includes(encodeURIComponent('Portal:Current events/2026 December 18')));
  assert.ok(url.includes('origin=*'));
});

test('list items become stories with their outside link', () => {
  const html = '<ul><li>Short</li><li>Made-up event happened in <a href="https://example.org/story">Testville</a> on Tuesday.</li><li><a href="https://en.wikipedia.org/wiki/X">Only wiki link here so no outside source is used at all here.</a></li></ul>';
  const items = parseCurrentEvents(html);
  assert.equal(items.length, 2);
  assert.equal(items[0].url, 'https://example.org/story');
  assert.equal(items[1].url, '');
});
