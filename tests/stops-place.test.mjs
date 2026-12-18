import {test} from 'node:test';
import assert from 'node:assert/strict';

// Fake browser pieces: a lookup service and a place to save results.
const store = new Map();
globalThis.localStorage = {getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v))};
globalThis.fetch = async (url) => ({ok: true, json: async () => (String(url).includes('Test%20St') ? [{lat: '36.1', lon: '-88.2'}] : [])});

const {placeStops} = await import('../src/stops-layer.js');

test('every placed stop carries a real lat and lng', async () => {
  const mapped = [
    {name: 'Example A', address: '100 Test St, Testville, KY, 00000', zone: 'lead'},
    {name: 'Example B', address: 'Nowhere Road, Testville, KY, 00000', zone: 'no'},
  ];
  const placed = await placeStops(mapped);
  assert.equal(placed.length, 1);
  assert.equal(placed[0].name, 'Example A');
  assert.equal(placed[0].lat, 36.1);
  assert.equal(placed[0].lng, -88.2);
});

test('stops without a real position are never handed to the map', async () => {
  const {stopPoints} = await import('../src/stops-layer.js');
  const pts = stopPoints([
    {name: 'Good', zone: 'lead', lat: 36.1, lng: -88.2},
    {name: 'Bad', zone: 'lead', lat: undefined, lng: undefined},
    {name: 'Half', zone: 'no', lat: 36.1},
  ], {lead: true, no: true});
  assert.deepEqual(pts.map((p) => p.label), ['Good']);
});

test('the last placed stops are saved and come back on the next open', async () => {
  const {saveLastStops, loadLastStops} = await import('../src/stops-layer.js');
  const list = [{name: 'Example A', zone: 'lead', lat: 36.1, lng: -88.2}];
  saveLastStops(list);
  assert.deepEqual(loadLastStops(), list);
});

test('a stop that already has coordinates is not looked up again', async () => {
  let calls = 0;
  const real = globalThis.fetch;
  globalThis.fetch = async (...a) => { calls += 1; return real(...a); };
  try {
    const out = await placeStops([{name: 'Example Shop G', address: 'Other St', lat: 36.7, lng: -88.3}]);
    assert.equal(calls, 0);
    assert.equal(out[0].lat, 36.7);
    assert.equal(out[0].lng, -88.3);
  } finally {
    globalThis.fetch = real;
  }
});
