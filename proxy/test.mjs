// Checks the proxy's routing and range checks with a fake upstream. Run: node proxy/test.mjs
import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import worker from './worker.js';

const realFetch = globalThis.fetch;
let seen = null;
globalThis.fetch = async (url) => {
  seen = String(url);
  return new Response('{"ac":[]}', {status: 200, headers: {'Content-Type': 'application/json'}});
};

const req = (path, method = 'GET') => new Request(`https://x.example${path}`, {method});

test('valid point query is forwarded with CORS', async () => {
  const res = await worker.fetch(req('/v2/point/40/-100/250'));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), '*');
  assert.equal(seen, 'https://opendata.adsb.fi/api/v2/lat/40/lon/-100/dist/250');
});

test('other paths are refused (not an open proxy)', async () => {
  seen = null;
  const res = await worker.fetch(req('/v2/icao/ABC123'));
  assert.equal(res.status, 404);
  assert.equal(seen, null);
});

test('out-of-range values are refused', async () => {
  assert.equal((await worker.fetch(req('/v2/point/95/0/250'))).status, 400);
  assert.equal((await worker.fetch(req('/v2/point/0/0/900'))).status, 400);
});

test('POST is refused and OPTIONS answers preflight', async () => {
  assert.equal((await worker.fetch(req('/v2/point/40/-100/250', 'POST'))).status, 405);
  assert.equal((await worker.fetch(req('/', 'OPTIONS'))).status, 200);
});

after(() => { globalThis.fetch = realFetch; });
