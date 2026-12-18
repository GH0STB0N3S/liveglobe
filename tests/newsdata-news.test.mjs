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

test('the same story from two outlets is shown once with both counted', () => {
  const stories = newsdataStories({results: [
    {title: 'Same headline', link: 'https://a.example.com/1', pubDate: '2026-12-18 09:00:00', description: 'One.', source_id: 'a'},
    {title: 'Same headline!', link: 'https://b.example.org/2', pubDate: '2026-12-18 10:00:00', description: 'Two.', source_id: 'b'},
  ]});
  assert.equal(stories.length, 1);
  assert.equal(stories[0].outlets, 2);
  assert.deepEqual(stories[0].domains, ['a.example.com', 'b.example.org']);
});

test('stories written in a non-Latin script are skipped', () => {
  const stories = newsdataStories({results: [
    {title: 'ସାବଧାନ! ମୋଟା ଅଙ୍କର', link: 'https://odia.example.in/x', description: 'ଟ୍ରାଫିକ', language: 'english'},
    {title: 'English story', link: 'https://en.example.com/y', description: 'Plain text.', language: 'english'},
  ]});
  assert.equal(stories.length, 1);
  assert.equal(stories[0].title, 'English story');
});

test('a story keeps its picture when the link is https, and drops other picture links', () => {
  const [a] = newsdataStories({results: [{title: 'Picture story', link: 'https://p.example.com/1', image_url: 'https://img.example.com/x.jpg'}]});
  assert.equal(a.image, 'https://img.example.com/x.jpg');
  const [b] = newsdataStories({results: [{title: 'No picture', link: 'https://p.example.com/2', image_url: 'http://insecure.example.com/x.jpg'}]});
  assert.equal(b.image, '');
});
