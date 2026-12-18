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
