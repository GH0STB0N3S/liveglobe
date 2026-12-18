// Lead Tracker stops on the map. Everything runs on this phone: the password, the saved key,
// the decrypted stops and the address lookups stay here.
import {openTracker, openWithKey, readPageBlobs} from './stops-crypto.js?v=87';
import {readStopList, sortStops} from './stops.js?v=110';

const PAGE_URL = 'https://raw.githubusercontent.com/GH0STB0N3S/ttsleadtracker/main/index.html';
const GEO_KEY = 'lg_stop_geo';
const ZONE_COLOUR = {lead: '#ffe066', no: '#8a8a8a', unsorted: '#ffffff'};

// ---- Saved key: kept in the phone's IndexedDB as a non-extractable key, never the password. ----
function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('liveglobe', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('keys');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function saveKey(key) {
  const db = await openDb();
  await new Promise((res, rej) => {
    const tx = db.transaction('keys', 'readwrite');
    tx.objectStore('keys').put(key, 'tracker');
    tx.oncomplete = res;
    tx.onerror = () => rej(tx.error);
  });
  db.close();
}
async function loadKey() {
  const db = await openDb();
  const key = await new Promise((res, rej) => {
    const req = db.transaction('keys', 'readonly').objectStore('keys').get('tracker');
    req.onsuccess = () => res(req.result ?? null);
    req.onerror = () => rej(req.error);
  });
  db.close();
  return key;
}

// ---- Address lookup: each address once, saved on this phone. Slow on purpose (one a second). ----
function geoCache() {
  try { return JSON.parse(localStorage.getItem(GEO_KEY) || '{}'); } catch { return {}; }
}
function saveGeoCache(cache) {
  try { localStorage.setItem(GEO_KEY, JSON.stringify(cache)); } catch { /* full or blocked: lookups just repeat */ }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function geocode(address) {
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(address)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`lookup HTTP ${res.status}`);
  const hit = (await res.json())[0];
  return hit ? {lat: Number(hit.lat), lng: Number(hit.lon)} : null;
}
// Fills in coordinates for every stop that does not have one yet. Returns the stops that have a spot.
export async function placeStops(mapped, onUpdate = () => {}) {
  const cache = geoCache();
  let changed = false;
  for (const s of mapped) {
    if (Number.isFinite(s.lat) && Number.isFinite(s.lng)) continue; // the tracker already gave a position
    if (cache[s.address] === undefined) {
      try {
        cache[s.address] = await geocode(s.address);
      } catch {
        continue; // try again on the next refresh
      }
      changed = true;
      saveGeoCache(cache);
      onUpdate();
      await sleep(1100);
    }
  }
  if (changed) saveGeoCache(cache);
  // Copy each found position onto its stop, so the map gets a real lat and lng.
  return mapped
    .filter((s) => Number.isFinite(s.lat) || cache[s.address])
    .map((s) => (Number.isFinite(s.lat) && Number.isFinite(s.lng)
      ? s
      : {...s, lat: cache[s.address].lat, lng: cache[s.address].lng}));
}

// True when a key is already saved on this phone (so no password is needed).
export async function hasSavedKey() {
  try {
    return (await loadKey()) !== null;
  } catch {
    return false;
  }
}

// ---- Load: from the saved key if there is one, otherwise from the password the user types. ----
export async function loadStops(password) {
  const res = await fetch(PAGE_URL, {cache: 'no-store', signal: AbortSignal.timeout(20000)});
  if (!res.ok) throw new Error(`could not fetch the tracker page (HTTP ${res.status})`);
  const page = await res.text();
  const blobs = readPageBlobs(page);
  let html;
  if (password) {
    let opened;
    try {
      opened = await openTracker(password, blobs);
    } catch {
      throw new Error('that password did not open the tracker');
    }
    html = opened.html;
    await saveKey(opened.key);
  } else {
    const key = await loadKey();
    if (!key) return null; // nothing saved yet: the user needs to type the password once
    html = await openWithKey(key, blobs);
  }
  return sortStops(readStopList(html));
}

// ---- Points for the map: one record per placed stop, coloured by zone. ----
export {stopPath} from './stops.js?v=110';
export function stopPoints(placed, zoneOn) {
  return placed
    // Only stops with a real position go on the map; anything else is skipped, never drawn at (undefined, undefined).
    .filter((s) => zoneOn[s.zone] && Number.isFinite(s.lat) && Number.isFinite(s.lng))
    .map((s) => ({
      kind: 'stop',
      lat: s.lat,
      lng: s.lng,
      alt: 0.01,
      r: 0.1,
      color: ZONE_COLOUR[s.zone] ?? '#ffffff',
      icon: 'ti-map-pin',
      label: `${s.name}${s.heat ? ` · ${s.heat}` : ''}`,
      info: {name: s.name, zone: s.zone, heat: s.heat, date: s.date, note: s.note, address: s.address},
    }));
}

// The last stops placed on this phone, so they show at once on open. Saved only on this phone.
const LAST_KEY = 'lg_stops_last';
export function loadLastStops() {
  try { return JSON.parse(localStorage.getItem(LAST_KEY) || '[]'); } catch { return []; }
}
export function saveLastStops(list) {
  try { localStorage.setItem(LAST_KEY, JSON.stringify(list)); } catch { /* full or blocked: the next refresh rebuilds it */ }
}
