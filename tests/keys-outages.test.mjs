import {test} from 'node:test';
import assert from 'node:assert/strict';
import {outages} from '../src/layers/outages.js';
import {getKey, setKey} from '../src/keys.js';
import {fetchJSON} from '../src/feed.js';

test('outages: summarises the annotation count and first description', () => {
  const out = outages.parse({
    result: {annotations: [{description: 'Regional power outage'}, {description: 'Second'}]},
  });
  assert.equal(out.summary, '2 outages in 24h: Regional power outage');
  assert.deepEqual(out.points, []);
});

test('outages: a single outage and an empty list read correctly', () => {
  assert.equal(outages.parse({result: {annotations: [{}]}}).summary, '1 outage in 24h');
  assert.equal(outages.parse({}).summary, '0 outages in 24h');
});

test('outages: sends the key as a bearer token and never puts it in the URL', () => {
  assert.deepEqual(outages.headers('abc'), {Authorization: 'Bearer abc'});
  assert.equal(outages.url().includes('abc'), false);
});

test('keys: with no localStorage in this runtime, reads give an empty key and writes report failure', () => {
  assert.equal(getKey('cloudflare'), '');
  assert.equal(setKey('cloudflare', 'x'), false);
});

test('fetchJSON: passes the caller headers through with Accept kept', async () => {
  let seen;
  const fetchImpl = async (url, init) => {
    seen = init.headers;
    return {ok: true, status: 200, json: async () => ({})};
  };
  await fetchJSON('https://example.test/x', {fetchImpl, headers: {Authorization: 'Bearer t'}});
  assert.deepEqual(seen, {Accept: 'application/json', Authorization: 'Bearer t'});
});
