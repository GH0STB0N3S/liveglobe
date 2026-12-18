import {test} from 'node:test';
import assert from 'node:assert/strict';
import {newsdataUrl, newsdataStories} from '../src/newsdata-news.js';

test('the request carries the key and asks for English top stories', () => {
  const url = newsdataUrl('KEY123');
  assert.ok(url.startsWith('https://newsdata.io/api/1/latest?'));
  assert.ok(url.includes('apikey=KEY123'));
  assert.ok(url.includes('language=en'));
});

test('replies become stories with a link and a short description', () => {
  const stories = newsdataStories({results: [
    {title: 'Made-up headline', link: 'https://www.example.org/a', pubDate: '2026-12-18 09:00:00', description: '<p>Short text.</p>', source_id: 'example'},
  ]});
  assert.equal(stories.length, 1);
  assert.equal(stories[0].domains[0], 'example.org');
  assert.equal(stories[0].seen, '20261218');
  assert.equal(stories[0].text, 'Short text.');
});
