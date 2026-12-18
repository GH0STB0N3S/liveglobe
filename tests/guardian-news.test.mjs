import {test} from 'node:test';
import assert from 'node:assert/strict';
import {guardianUrl, guardianStories} from '../src/guardian-news.js';

test('the request asks for world news with the key and short summaries only', () => {
  const url = guardianUrl('KEY123');
  assert.ok(url.startsWith('https://content.guardianapis.com/search?'));
  assert.ok(url.includes('api-key=KEY123'));
  assert.ok(url.includes('section=world'));
  assert.ok(url.includes('show-fields=trailText'));
  assert.ok(!url.includes('bodyText'));
});

test('replies become stories with a link and a short summary', () => {
  const stories = guardianStories({response: {results: [
    {webTitle: 'Made-up headline', webUrl: 'https://example.org/a', webPublicationDate: '2026-12-18T09:00:00Z', fields: {trailText: '<p>Short summary.</p>'}},
  ]}});
  assert.equal(stories.length, 1);
  assert.equal(stories[0].title, 'Made-up headline');
  assert.equal(stories[0].url, 'https://example.org/a');
  assert.equal(stories[0].seen, '20261218');
  assert.equal(stories[0].text, 'Short summary.');
});
