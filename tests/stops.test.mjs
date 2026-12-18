import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readStopList, sortStops, zoneOf, addressOf} from '../src/stops.js';

const page = (list) => `<html><script>const DATA = ${JSON.stringify(list)};</script></html>`;

// Made-up stops only: no real business names, addresses or phone numbers in this public repo.
const stops = [
  {tab: 'Testville', company: 'Example Shop A', cid: '1', address: '100 Test St', city: 'Testville', state: 'KY', zip: '00000', phone: '000-000-0000', interest: 'Y', date: '2026-01-01', heat: 'hot', note: 'quote', photos: [{id: 'p1', cap: '', date: ''}]},
  {tab: 'Testville', company: 'Example Shop B', cid: '2', address: '200 Test St', city: 'Testville', state: 'KY', zip: '00000', interest: 'N', date: '2026-01-02'},
  {tab: 'Testville', company: 'Example Shop C', cid: '3', address: '', interest: '', date: '2026-01-03'},
  {tab: 'Testville', company: 'Example Shop D', cid: '4', address: 'NO ADDRESS', city: 'Testville', state: 'KY', interest: 'Y', date: '2026-01-04'},
];

test('reads the stop list from the page', () => {
  const list = readStopList(page(stops));
  assert.equal(list.length, 4);
  assert.equal(list[0].company, 'Example Shop A');
});

test('a page with no stop list is refused', () => {
  assert.throws(() => readStopList('<html>nothing</html>'), /not found/);
});

test('interest Y is a lead, N is not interested, blank is unsorted', () => {
  assert.equal(zoneOf({interest: 'Y'}), 'lead');
  assert.equal(zoneOf({interest: 'N'}), 'no');
  assert.equal(zoneOf({interest: ''}), 'unsorted');
});

test('the address is built from street, city, state and zip', () => {
  assert.equal(addressOf(stops[0]), '100 Test St, Testville, KY, 00000');
});

test('stops with no usable address are kept apart, not placed', () => {
  const {mapped, noAddress} = sortStops(readStopList(page(stops)));
  assert.equal(mapped.length, 2);
  assert.equal(noAddress.length, 2);
  assert.deepEqual(noAddress.map((s) => s.name).sort(), ['Example Shop C', 'Example Shop D']);
});

test('phone, contact and email are never kept on the map records', () => {
  const {mapped} = sortStops(readStopList(page(stops)));
  for (const rec of mapped) {
    assert.equal('phone' in rec, false);
    assert.equal('email' in rec, false);
    assert.equal('contact' in rec, false);
  }
});

test('heat is kept when the stop has one', () => {
  const {mapped} = sortStops(readStopList(page(stops)));
  assert.equal(mapped.find((s) => s.name === 'Example Shop A').heat, 'hot');
  assert.equal(mapped.find((s) => s.name === 'Example Shop B').heat, null);
});

test('sortStops keeps coordinates the tracker gives, and counts a coordinate-only stop as mapped', () => {
  const out = sortStops(readStopList(page([
    {tab: 'Testville', company: 'Example Shop E', cid: '5', address: '300 Test St', interest: 'Y', lat: 36.5, lng: -88.1},
    {tab: 'Testville', company: 'Example Shop F', cid: '6', address: 'NO ADDRESS', interest: 'N', lat: 36.6, lng: -88.2},
  ])));
  assert.equal(out.mapped.length, 2);
  assert.equal(out.mapped[0].lat, 36.5);
  assert.equal(out.mapped[0].lng, -88.1);
});

test('PATH runs through placed stops by date, then tracker order, skipping stops with no spot', async () => {
  const {stopPath} = await import('../src/stops.js');
  const placed = [
    {date: '2026-01-02', order: 5, lat: 3, lng: 3},
    {date: '2026-01-01', order: 9, lat: 2, lng: 2},
    {date: '2026-01-01', order: 1, lat: 1, lng: 1},
    {date: '2026-01-03', order: 0, lat: undefined, lng: undefined},
    {date: '2026-01-04', order: 2, lat: 3, lng: 3},
  ];
  assert.deepEqual(stopPath(placed), [[1, 1], [2, 2], [3, 3]]);
  assert.deepEqual(stopPath([]), []);
});

test('sortStops keeps each stop\'s place in the tracker list', () => {
  const {mapped} = sortStops(stops);
  assert.deepEqual(mapped.map((s) => s.order), [0, 1]);
});
