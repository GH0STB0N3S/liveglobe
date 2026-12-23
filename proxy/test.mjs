// Checks the proxy's routing and range checks with a fake upstream. Run: node proxy/test.mjs
import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import worker, {watchRetry} from './worker.js';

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

// ---- the watch's live tile
import {tiles, tileName, tileCircle, oneTile, feedPlane} from '../scripts/watch-slim.mjs';

test('watch tile: asks the feed for the square\'s centre only, answers the watch\'s tile format', async () => {
  const feed = {ac: [
    {hex: 'a1', flight: 'AAL12 ', t: 'B738', lat: 36.4, lon: -86.6, alt_baro: 31000, gs: 450, track: 90},
    {hex: 'a2', flight: 'FAR', t: 'C172', lat: 30.0, lon: -80.0, alt_baro: 3000, gs: 100, track: 0},
    {hex: 'a3', lat: 36.5, lon: -86.5, alt_baro: 'ground', gs: 0, dbFlags: 1},
    {hex: 'nopos', flight: 'X'},
  ]};
  let asked = null;
  globalThis.fetch = async (url) => { asked = String(url); return new Response(JSON.stringify(feed), {status: 200}); };
  const res = await worker.fetch(req('/watch/t36_-87.json'));
  assert.equal(res.status, 200);
  const c = tileCircle(36, -87);
  assert.equal(asked, `https://api.adsb.lol/v2/point/36.5/-86.5/${c.nm}`);
  const body = await res.json();
  assert.ok(Math.abs(body.n - Date.now() / 1000) < 5, 'stamped now');
  assert.deepEqual(body.a.map((p) => p[0]), ['AAL12', 'A3']);
  assert.equal(body.a[1][7], 1, 'military flag kept');
  assert.deepEqual(body, tiles(body.n, feed.ac.map(feedPlane).filter(Boolean)).get(tileName(36, -87)),
    'the same tile the data branch would hold for the same planes');
});

test('watch tile: a 429 or 5xx is asked again; still failing after 3 tries is a 502 (the watch then uses the data branch tile)', async () => {
  watchRetry.waitsMs = [0, 0];
  let n = 0;
  globalThis.fetch = async () => { n += 1; return n < 3 ? new Response('slow down', {status: n === 1 ? 429 : 503}) : new Response(JSON.stringify({ac: []}), {status: 200}); };
  let res = await worker.fetch(req('/watch/t36_-87.json'));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('X-Feed-Tries'), '3');
  n = 0;
  globalThis.fetch = async () => { n += 1; return new Response('slow down', {status: 429}); };
  res = await worker.fetch(req('/watch/t36_-87.json'));
  assert.equal(res.status, 502);
  assert.equal(n, 3, 'three tries, no more');
  assert.equal(res.headers.get('X-Feed-Tries'), '3');
  n = 0;
  globalThis.fetch = async () => { n += 1; throw new Error('down'); };
  assert.equal((await worker.fetch(req('/watch/t36_-87.json'))).status, 502);
  assert.equal(n, 3);
  n = 0;
  globalThis.fetch = async () => { n += 1; return new Response('bad', {status: 404}); };
  assert.equal((await worker.fetch(req('/watch/t36_-87.json'))).status, 502);
  assert.equal(n, 1, 'a 404 is not asked again');
  n = 0;
  globalThis.fetch = async () => { n += 1; return new Response('later', {status: 429, headers: {'Retry-After': '60'}}); };
  assert.equal((await worker.fetch(req('/watch/t36_-87.json'))).status, 502);
  assert.equal(n, 1, 'a long Retry-After is not waited for');
  watchRetry.waitsMs = [800, 1600];
});

test('watch tile: bad squares are refused without asking the feed', async () => {
  let asked = false;
  globalThis.fetch = async () => { asked = true; return new Response('{}'); };
  for (const p of ['/watch/t95_0.json', '/watch/t36_-200.json', '/watch/t36.5_-87.json', '/watch/x36_-87.json']) {
    assert.notEqual((await worker.fetch(req(p))).status, 200, p);
  }
  assert.equal(asked, false);
});

test('oneTile equals the data branch tiles for random planes, everywhere', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const planes = [];
  for (let i = 0; i < 3000; i++) {
    planes.push({hex: `h${i}`, flight: `F${i}`, lat: -70 + rnd() * 140, lon: -180 + rnd() * 360,
      alt_baro: rnd() < 0.1 ? 'ground' : Math.round(rnd() * 40000), gs: rnd() < 0.05 ? null : rnd() * 600, track: rnd() * 360});
  }
  const all = tiles(1000, planes);
  let checked = 0;
  for (const name of [...all.keys()].slice(0, 400)) {
    const [, la, lo] = /^t(-?\d+)_(-?\d+)\.json$/.exec(name).map(Number);
    assert.deepEqual(oneTile(la, lo, 1000, planes), all.get(name), name);
    checked += 1;
  }
  assert.deepEqual(oneTile(89, 179, 1000, []), {n: 1000, a: []});
  assert.ok(checked >= 400);
});

test('tileCircle holds every plane oneTile can keep (6 minutes at 600 kt)', () => {
  for (const [la, lo] of [[36, -87], [0, 0], [-34, 151], [64, -150], [-1, 10], [79, 20]]) {
    const c = tileCircle(la, lo);
    assert.ok(c.nm <= 250 && c.nm >= 100, `${la},${lo}: ${c.nm}`);
    // a plane just inside the tile's far margin corner, flying away at 600 kt, was this far from the centre 6 min ago
    const lm = (0.5 / Math.cos((Math.min(Math.max(Math.abs(la), Math.abs(la + 1)), 80) * Math.PI) / 180));
    for (const [cl, co] of [[la - 0.5, lo - lm], [la + 1.5, lo + 1 + lm], [la - 0.5, lo + 1 + lm], [la + 1.5, lo - lm]]) {
      const dy = (cl - c.lat) * 60;
      const dx = (co - c.lon) * 60 * Math.cos((cl * Math.PI) / 180);
      assert.ok(Math.sqrt(dx * dx + dy * dy) + 60 <= c.nm + 1e-9, `${la},${lo} corner ${cl},${co}`);
    }
  }
});
