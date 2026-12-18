import {test} from 'node:test';
import assert from 'node:assert/strict';
import {quakes} from '../src/layers/quakes.js';
import {planes, projectPlane} from '../src/layers/planes.js';
import {alerts} from '../src/layers/alerts.js';
import {iss} from '../src/layers/iss.js';
import {fetchJSON, FeedError} from '../src/feed.js';
import {escapeHtml, clamp, toNumber} from '../src/util.js';

test('quakes: keeps valid coordinates, defaults a missing magnitude to 0', () => {
  const out = quakes.parse({
    features: [
      {geometry: {coordinates: [-122.4, 37.8, 5]}, properties: {mag: 4.2, flynn_region: 'Test A'}},
      {geometry: {coordinates: [null, 10]}, properties: {mag: 3}},
      {geometry: null, properties: {}},
      {geometry: {coordinates: [10, 20]}, properties: {}},
    ],
  });
  assert.equal(out.points.length, 2);
  assert.deepEqual([out.points[0].lat, out.points[0].lng], [37.8, -122.4]);
  assert.equal(out.points[0].label, 'M4.2 Test A');
  assert.equal(out.points[1].label, 'M0');
  assert.equal(out.polygons.length, 0);
});

test('planes: drops aircraft without a position and converts feet to globe units', () => {
  const out = planes.parse({
    ac: [
      {hex: 'abc123', flight: 'UAL100  ', lat: 40, lon: -100, alt_baro: 30000},
      {hex: 'def456', lat: null, lon: -100, alt_baro: 1000},
      {hex: 'fff000', lat: 41, lon: -101, alt_baro: 'ground'},
    ],
  });
  assert.equal(out.points.length, 2);
  assert.equal(out.points[0].label, 'UAL100 30000 ft');
  assert.ok(out.points[0].alt > out.points[1].alt);
  assert.equal(out.points[1].label, 'fff000 0 ft');
});

test('planes: url asks adsb.lol once for the scanned spot and clamps the radius', () => {
  assert.equal(planes.url({lat: '51.5074', lon: '-0.1278', radiusNm: '22'}), 'https://api.adsb.lol/v2/lat/51.5074/lon/-0.1278/dist/22');
  assert.equal(planes.url({lat: '40', lon: '-100', radiusNm: '900'}), 'https://api.adsb.lol/v2/lat/40/lon/-100/dist/50');
  assert.equal(planes.url({lat: '40', lon: '-100', radiusNm: '0'}), 'https://api.adsb.lol/v2/lat/40/lon/-100/dist/1');
});

test('planes: no position means no request', () => {
  assert.throws(() => planes.url({lat: '', lon: '', radiusNm: '22'}), /LOCATE/);
  assert.throws(() => planes.url({lat: 'nonsense', lon: '1', radiusNm: '22'}), /LOCATE/);
  assert.equal(planes.once, true);
});

test('alerts (GDACS): keeps only current non-quake alerts with a position', () => {
  const out = alerts.parse({
    features: [
      {geometry: {type: 'Point', coordinates: [30, -5]}, properties: {iscurrent: 'true', eventtype: 'FL', alertlevel: 'Orange', name: 'Flood in Test'}},
      {geometry: {type: 'Point', coordinates: [10, 10]}, properties: {iscurrent: 'true', eventtype: 'EQ', alertlevel: 'Green', name: 'Quake'}},
      {geometry: {type: 'Point', coordinates: [0, 0]}, properties: {iscurrent: 'false', eventtype: 'DR', alertlevel: 'Green', name: 'Old'}},
      {geometry: null, properties: {iscurrent: 'true', eventtype: 'WF'}},
    ],
  });
  assert.equal(out.points.length, 1);
  assert.equal(out.points[0].label, 'Orange Flood in Test');
  assert.deepEqual([out.points[0].lat, out.points[0].lng], [-5, 30]);
  assert.equal(out.polygons.length, 0);
});

test('iss: parses a position and ignores an unusable one', () => {
  const ok = iss.parse({latitude: 12.5, longitude: -40.25, altitude: 420});
  assert.equal(ok.points.length, 1);
  assert.equal(ok.points[0].lat, 12.5);
  assert.equal(iss.parse({latitude: 'x', longitude: 1}).points.length, 0);
});

test('fetchJSON: maps an HTTP error to a FeedError with the status', async () => {
  const fetchImpl = async () => ({ok: false, status: 503});
  await assert.rejects(fetchJSON('https://example.test/x', {fetchImpl}), (err) => {
    assert.ok(err instanceof FeedError);
    assert.equal(err.message, 'HTTP 503');
    return true;
  });
});

test('fetchJSON: a generic network failure says the site may block browser access', async () => {
  const fetchImpl = async () => {
    throw new TypeError('Failed to fetch');
  };
  await assert.rejects(fetchJSON('https://example.test/x', {fetchImpl}), (err) => {
    assert.ok(err instanceof FeedError);
    assert.match(err.message, /may not allow browser access/);
    return true;
  });
});

test('fetchJSON: returns parsed JSON on success', async () => {
  const fetchImpl = async () => ({ok: true, status: 200, json: async () => ({hello: 'world'})});
  assert.deepEqual(await fetchJSON('https://example.test/x', {fetchImpl}), {hello: 'world'});
});

test('util: escapeHtml neutralises markup in feed text', () => {
  assert.equal(escapeHtml('<img src=x onerror="a">'), '&lt;img src=x onerror=&quot;a&quot;&gt;');
  assert.equal(escapeHtml(undefined), '');
});

test('util: clamp and toNumber', () => {
  assert.equal(clamp(5, 0, 3), 3);
  assert.equal(toNumber('12', 0), 12);
  assert.equal(toNumber('abc', 7), 7);
});

test('pickInteresting: at most 10, no ground traffic, spread across height zones', async () => {
  const {pickInteresting} = await import('../src/layers/planes.js');
  const mk = (i, alt, spd, type) => ({kind: 'plane', lat: 0, lng: 0, info: {callsign: `X${i}`, altitudeFt: alt, speedKt: spd, type}});
  const pts = [];
  for (let i = 0; i < 30; i++) pts.push(mk(i, 38000 + i, 450, 'B738'));
  for (let i = 0; i < 10; i++) pts.push(mk(100 + i, 20000 + i, 400, 'A320'));
  for (let i = 0; i < 10; i++) pts.push(mk(200 + i, 3000 + i, 200, 'C172'));
  pts.push(mk(300, 0, 0, 'GND'));
  const out = pickInteresting(pts, 10);
  assert.equal(out.length, 10);
  assert.ok(!out.some((p) => p.info.altitudeFt === 0));
  const zones = new Set(out.map((p) => (p.info.altitudeFt >= 30000 ? 'high' : p.info.altitudeFt >= 10000 ? 'mid' : 'low')));
  assert.equal(zones.size, 3);
});

test('crossesKentucky: inside the box, a known route over the state, and a heading that reaches it', async () => {
  const {crossesKentucky} = await import('../src/kentucky.js');
  const plane = (lat, lng, track, kt) => ({lat, lng, track, info: {speedKt: kt}});
  assert.equal(crossesKentucky(plane(38, -85, 0, 0), null), true); // already over the state
  assert.equal(crossesKentucky(plane(45, -120, 90, 400), null), false); // far west, flying east
  assert.equal(crossesKentucky(plane(44, -85, 180, 450), null), true); // heading south into the state within the hour
  const route = {origin: {lat: 42, lng: -90}, destination: {lat: 34, lng: -80}};
  assert.equal(crossesKentucky(plane(42, -90, 0, 0), route), true); // known route crosses Kentucky
});

test('projectPlane: a plane moves along its track for up to six minutes after its fix', () => {
  const fixAt = 1_000_000;
  const p = {lat: 36.5, lng: -88.3, track: 90, fixAt, info: {speedKt: 500}};
  const at4min = projectPlane(p, fixAt + 4 * 60_000);
  assert.ok(at4min.lng > p.lng, 'moves east on a 90 degree track after 4 minutes');
  const at6min = projectPlane(p, fixAt + 6 * 60_000);
  const at9min = projectPlane(p, fixAt + 9 * 60_000);
  assert.equal(at9min.lng, at6min.lng, 'stops guessing after six minutes');
});
