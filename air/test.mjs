// Checks the plane route with a made-up feed and cache. Run: node --test air/test.mjs
import {test, beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import door from './public/_worker.js';
import * as worker from './public/_worker.js';
import {tile, wait, RADIUS_KM} from './planes.js';

wait.ms = 1;
const env = {FLYITALYADSB_KEY: 'made-up'};
let asked, answers, box, jobs;
const plane = {hex: 'abc123', flight: 'TEST1  ', t: 'B738', lat: 36.21, lon: -86.7, alt_baro: 9000, gs: 300, track: 90, seen_pos: 1};
const good = (age = 0) => new Response(JSON.stringify({now: Date.now() / 1000 - age, ac: [plane]}));
beforeEach(() => {
  asked = []; answers = []; box = new Map(); jobs = [];
  globalThis.fetch = async (url, o) => { asked.push([String(url), o.headers['X-Api-Key']]); const a = answers.shift() ?? good(); if (a instanceof Error) throw a; return a; };
  globalThis.caches = {default: {match: async (k) => box.get(k.url)?.clone(), put: async (k, r) => { box.set(k.url, r); }}};
});
const get = async (path, e = env, method = 'GET') => {
  const r = await door.fetch(new Request('https://x.example' + path, {method}), e, {waitUntil: (p) => jobs.push(p)});
  await Promise.all(jobs);
  return r;
};

test('asks the feed for the middle of the box, in kilometres, with the key, and gives short planes', async () => {
  const r = await get('/planes/181_-434.json'), j = await r.json();
  assert.deepEqual(asked, [[`https://api.flyitalyadsb.com/v2/lat/36.2/lon/-86.8/dist/${RADIUS_KM}`, 'made-up']]);
  assert.deepEqual(j.a[0].slice(0, 7), ['TEST1', 'B738', 362100, -867000, 9000, 300, 90]);
  assert.ok(Number.isInteger(j.n));
});
test('the circle holds every plane within 40 nm of any place in the box', () => {
  const corner = Math.hypot(0.1 * 60, 0.1 * 60);
  assert.ok(RADIUS_KM / 1.852 >= 40 + corner);
});
test('two watches in one box: one request', async () => {
  await get('/planes/181_-434.json');
  assert.equal((await get('/planes/181_-434.json')).headers.get('X-Planes'), 'shared');
  assert.equal(asked.length, 1);
});
test('a short outage is asked again once', async () => {
  answers = [new Response('', {status: 503})];
  assert.equal((await get('/planes/1_1.json')).status, 200);
  assert.equal(asked.length, 2);
});
test('over the limit: not asked again, and the last planes are given with their own time', async () => {
  answers = [good(120)];
  const first = await (await get('/planes/1_1.json')).json();
  answers = [new Response('', {status: 429})];
  const r = await get('/planes/1_1.json');
  assert.equal(r.headers.get('X-Planes'), 'kept');
  assert.deepEqual(await r.json(), first);
  assert.equal(asked.length, 2);
});
test('nothing kept: says so, never an empty sky', async () => {
  answers = [new Response('', {status: 429})];
  assert.equal((await get('/planes/1_1.json')).status, 429);
  answers = [new Error('down'), new Error('down')];
  assert.equal((await get('/planes/2_2.json')).status, 503);
  answers = [new Response('{}'), new Response('{}')];
  assert.equal((await get('/planes/3_3.json')).status, 503);
  assert.equal((await get('/planes/4_4.json', {})).status, 503);
});
test('only that one question is answered', async () => {
  for (const p of ['/', '/planes/1.5_2.json', '/v2/lat/1/lon/1/dist/250', '/planes/1_1.json/x']) assert.equal((await get(p)).status, 404);
  assert.equal((await get('/planes/451_0.json')).status, 400);
  assert.equal((await get('/planes/0_901.json')).status, 400);
  assert.equal((await get('/planes/1_1.json', env, 'POST')).status, 405);
  assert.equal(asked.length, 0);
});
test('planes not heard for a minute are left out', () => {
  assert.equal(tile({now: 5, ac: [plane, {...plane, hex: 'b', seen_pos: 90}]}).a.length, 1);
});
test('the worker exports only its handler (Cloudflare refuses to start it otherwise)', () => {
  assert.deepEqual(Object.keys(worker), ['default']);
});
test('satellites: the square is handed to the keeper, wrong squares are not', async () => {
  const seen = [], SATS = {idFromName: (n) => n, get: () => ({fetch: async (u) => { seen.push(u); return new Response('{"n":1,"s":[]}'); }})};
  const r = await get('/sats/36_-87.json', {...env, SATS});
  assert.deepEqual([r.status, await r.text(), seen], [200, '{"n":1,"s":[]}', ['https://keeper/sats/36_-87']]);
  await get('/junk/36_-87.json', {...env, SATS}); assert.equal(seen.pop(), 'https://keeper/junk/36_-87');
  for (const p of ['/sats/90_0.json', '/sats/0_180.json']) assert.equal((await get(p, {...env, SATS})).status, 400);
  assert.equal((await get('/sats/1_1.json', env)).status, 503);
  assert.equal(seen.length, 1);
});
