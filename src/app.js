// Entry point. Starts each enabled layer on its own timer, merges the results
// onto the globe, and pauses everything while the page is hidden.
import {startLavaLamp} from './lava-lamp.js?v=88';
import {showSplash} from './splash.js?v=88';
import {projectPlane, trackVector, pickInteresting, zoneOf} from './layers/planes.js?v=87';
import {crossesKentucky} from './kentucky.js?v=87';
import {startStars} from './stars.js?v=87';
import {createWeatherScreen} from './weather-screen.js?v=118';
import {layers} from './layers/index.js?v=114';
import {loadLayerData} from './layers/satellites.js?v=90';
import {renderLog} from './download-log.js?v=88';
import {createGlobe, setLabelsForAltitude, GLOBE_ALTITUDE} from './globe.js?v=117';
import {renderKeys, renderPanel} from './ui.js?v=87';
import {fetchJSON} from './feed.js?v=87';
import {createFlat} from './flat.js?v=114';
import {fetchRoute, rainbowSegments, nearestIndex, nextStep, zoomFor as navZoomFor, lanesText, ARRIVE_M} from './navigate.js?v=87';
import {createRegion} from './region.js?v=88';
import {KEY_DEFS, getKey, setKey} from './keys.js?v=87';
import {lookupRoute, knownRoute} from './route.js?v=87';
import {loadStops, placeStops, stopPoints, stopPath, hasSavedKey, loadLastStops, saveLastStops} from './stops-layer.js?v=110';
import {warPoints} from './war-zones.js?v=88';

const byId = new Map(layers.map((layer) => [layer.id, layer]));
const results = new Map(); // layer id -> {points, polygons}
const runs = new Map(); // layer id -> {controller, timer, busy}
const resumeOnShow = new Set();
const statusText = new Map(); // layer id -> last status line
const SHORT = {planes: 'AIRCRAFT', quakes: 'QUAKES', alerts: 'ALERTS', iss: 'ISS', outages: 'OUTAGES'};

// Each optional part starts on its own: if one fails, the rest still load.
const shownProblems = new Set(); // each distinct message is shown once, not on every retry
function problem(msg) {
  const box = document.getElementById('errbox');
  if (box && !shownProblems.has(msg)) {
    shownProblems.add(msg);
    box.hidden = false;
    box.textContent += msg + '\n';
  }
}

function tryInit(name, fn) {
  try {
    return fn();
  } catch (err) {
    problem(`${name} unavailable: ${err.message}`);
    return null;
  }
}

// ---- The one popup style: every detail opens here. ----
const stash = document.getElementById('stash');
const sheet = document.getElementById('sheet');
const sheetBody = document.getElementById('sheet-body');
const sheetTitle = document.getElementById('sheet-title');
let borrowed = []; // nodes that live in the stash and go back there on close
let sheetKey = null;

function closeSheet() {
  for (const node of borrowed) stash.append(node);
  borrowed = [];
  sheetKey = null;
  sheetBody.replaceChildren();
  sheet.hidden = true;
}

function openSheet(title, nodes = [], {borrow = [], key = null} = {}) {
  closeSheet();
  sheetTitle.textContent = title;
  borrowed = borrow;
  sheetKey = key;
  sheetBody.replaceChildren(...nodes, ...borrow);
  sheet.hidden = false;
}

document.getElementById('sheet-x').addEventListener('click', closeSheet);

function note(text) {
  const el = document.createElement('div');
  el.className = 'row';
  el.textContent = text;
  return el;
}

function tap(text, onClick) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'row';
  el.textContent = text;
  el.addEventListener('click', onClick);
  return el;
}

// ---- Aircraft ----
function routeText(callsign) {
  if (!callsign) return 'route: no callsign';
  const r = knownRoute(callsign.trim());
  if (r === undefined) return 'route: looking up...';
  if (r === null) return 'route: not in database';
  return `route ${r.origin.icao || '?'} → ${r.destination.icao || '?'}`;
}

function openPlane(d) {
  const i = d.info;
  const key = `plane:${i.hex}`;
  const summary = `Aircraft: ${i.callsign || i.hex}, type ${i.type || 'unknown'}, reg ${i.registration || 'unknown'}, altitude ${i.altitudeFt} ft, speed ${i.speedKt ?? 'unknown'} kt, heading ${i.track ?? 'unknown'}°, route ${routeText(i.callsign)}. Explain what this flight is and what the numbers mean.`;
  const copyBtn = tap('Copy details to paste into chat', async () => {
    try {
      await navigator.clipboard.writeText(summary);
      copyBtn.textContent = 'Copied. Paste it into the chat.';
    } catch {
      copyBtn.textContent = 'Copy failed. Select the text above instead.';
    }
  });
  openSheet('AIRCRAFT', [
    note(i.callsign || '(no callsign)'),
    note(`type ${i.type || '—'}  ·  reg ${i.registration || '—'}`),
    note(`altitude ${i.altitudeFt} ft  ·  speed ${i.speedKt ?? '—'} kt`),
    note(`heading ${i.track ?? '—'}°  ·  icao ${i.hex}`),
    note(routeText(i.callsign)),
    ...glossary([
      ['Callsign', 'the flight name used on the radio, e.g. UAL1243 is United flight 1243.'],
      ['Type', 'the aircraft model code, e.g. E75L is an Embraer 175 jet.'],
      ['Reg', 'the aircraft’s tail number, like a licence plate.'],
      ['Altitude', 'height above sea level in feet. FL350 means 35,000 ft.'],
      ['Speed', 'ground speed in knots. 1 knot is about 1.15 mph.'],
      ['Heading', 'the compass direction it is flying. 0° is north, 90° east.'],
      ['ICAO', 'a unique code the aircraft’s transponder broadcasts.'],
      ['Route', 'departure and arrival airport codes, when the lookup finds them.'],
    ]),
    copyBtn,
    note('Data: adsb.lol (ODbL licence).'),
  ], {key});
  const cs = i.callsign?.trim();
  if (cs && knownRoute(cs) === undefined) {
    lookupRoute(cs).then(() => {
      publish();
      if (sheetKey === key) openPlane(d);
    }).catch((err) => problem(`route: ${err.message}`));
  }
}

// ---- Layer lists and the weather popup ----
function openLayerList(id) {
  const layer = byId.get(id);
  const title = SHORT[id] ?? layer.label;
  const nodes = [note(statusText.get(id) ?? 'not started')];
  if (layer.needsKey && !getKey(layer.needsKey)) {
    nodes.push(note('add the API key in MENU'));
  }
  let pts = results.get(id)?.points ?? [];
  if (id === 'planes') pts = [...pts].sort((a, b) => (b.info?.altitudeFt ?? 0) - (a.info?.altitudeFt ?? 0));
  for (const p of pts.slice(0, 80)) {
    nodes.push(id === 'planes' ? tap(p.label, () => openPlane(p)) : note(p.label));
  }
  if (pts.length > 80) nodes.push(note(`…and ${pts.length - 80} more`));
  openSheet(title, nodes);
}

// ---- Globe, flat map and weather ----
const weatherEl = document.getElementById('weather');
const region = createRegion(weatherEl);

// Any map point: aircraft open the aircraft popup, everything else shows its label.
function openPoint(p) {
  if (p.kind === 'plane' && p.info) return openPlane(p);
  const meaning = {
    quake: ['Magnitude', 'M is earthquake strength. Each whole step is about 30 times more energy.'],
    alert: ['Alert level', 'Green is minor, Orange is serious, Red is the most serious.'],
    iss: ['ISS', 'the International Space Station, orbiting about 400 km up.'],
  }[p.kind];
  openSheet((p.kind || 'POINT').toUpperCase(), [
    note(p.label || '(no label)'),
    note(`lat ${Number(p.lat).toFixed(2)}  ·  lon ${Number(p.lng).toFixed(2)}`),
    ...(meaning ? glossary([meaning]) : []),
  ]);
}

// Plain-English lines under a popup: a heading, then term and meaning pairs.
function glossary(pairs) {
  return [note('what this means'), ...pairs.map(([term, text]) => note(`${term}: ${text}`))];
}

startStars(document.getElementById('stars'));

// The dashboard (weather screen) is the default view. "my world" shrinks the globe into the top-right corner and
// peels the dashboard away; the Dashboard circle reverses it. Holding either corner button opens settings.
const wxScreen = document.getElementById('weather-screen');
const wxLocateBtn = document.getElementById('locate');
const worldBtn = document.getElementById('my-world');
const dashBtn = document.getElementById('to-dash');
const spinBtn = document.getElementById('spin-lock');
const globeBox = document.getElementById('globe');
const TIMING = {peel: 600, expand: 800, unpeel: 700}; // ms
let viewState = 'dash'; // 'dash' or 'globe'
let busy = false; // true while the peel or expand runs; taps are ignored then
let cornerTop = 0;

// Corner buttons sit level with the dashboard tabs, on the right.
function placeCorners() {
  const tabs = wxScreen.querySelector('.wx-tabs');
  if (tabs) cornerTop = Math.round(tabs.getBoundingClientRect().top);
  dashBtn.style.top = `${cornerTop}px`;
  spinBtn.style.top = `${cornerTop + 86}px`; // under the Dashboard circle
  // my world sits in the bottom-right corner (above the home bar).
  worldBtn.style.top = 'auto';
  worldBtn.style.bottom = 'calc(16px + env(safe-area-inset-bottom))';
}
// The globe's CSS scale and offset that put the whole globe inside the my-world circle.
function aimGlobe() {
  const ring = worldBtn.getBoundingClientRect();
  // Measure the globe's full box with its transform switched off, then put the transform back.
  const wasMini = globeBox.classList.contains('mini');
  const prevTransition = globeBox.style.transition;
  globeBox.style.transition = 'none'; // measuring must not start the globe's move
  globeBox.classList.remove('mini');
  const full = globeBox.getBoundingClientRect();
  globeBox.classList.toggle('mini', wasMini);
  void globeBox.offsetWidth; // apply the restored state before the transition comes back
  globeBox.style.transition = prevTransition;
  globeBox.style.setProperty('--gs', String(ring.width / Math.min(full.width, full.height)));
  globeBox.style.setProperty('--gclip', `${Math.min(full.width, full.height) / 2}px`); // the sphere's radius, before scaling
  globeBox.style.setProperty('--gx', `${ring.left + ring.width / 2 - (full.left + full.width / 2)}px`);
  globeBox.style.setProperty('--gy', `${ring.top + ring.height / 2 - (full.top + full.height / 2)}px`);
}
function goToGlobe() {
  if (busy || viewState !== 'dash') return;
  busy = true;
  wxScreen.classList.add('peel'); // the dashboard peels off the screen
  setTimeout(() => {
    wxScreen.classList.remove('peel');
    wxScreen.classList.add('gone');
    globeBox.classList.remove('mini'); // the globe moves to the centre and grows to its full size
    document.body.classList.add('globe-on'); // shows the layers tab on the globe only
    globe?.setSpin(false); // the full globe stays still
    globe?.resetAltitude(0); // opens at the approved zoom (GLOBE_ALTITUDE)
    locateQuiet(); // your crosshair, if location is allowed
  }, TIMING.peel);
  setTimeout(() => {
    worldBtn.classList.add('off');
    dashBtn.classList.remove('off');
    spinBtn.classList.remove('off');
    viewState = 'globe';
    busy = false;
  }, TIMING.peel + TIMING.expand);
}
function goToDash() {
  if (busy || viewState !== 'globe') return;
  busy = true;
  dashBtn.classList.add('off');
  spinBtn.classList.add('off');
  document.body.classList.remove('globe-on');
  aimGlobe();
  globeBox.classList.add('mini'); // the globe shrinks back into the corner
  globe?.setSpin(true); // and spins there
  setTimeout(() => {
    wxScreen.classList.remove('gone');
    wxScreen.classList.add('unpeel'); // the dashboard opens back up from the corner
    worldBtn.classList.remove('off');
  }, TIMING.expand);
  setTimeout(() => {
    wxScreen.classList.remove('unpeel');
    viewState = 'dash';
    busy = false;
  }, TIMING.expand + TIMING.unpeel);
}
// Tap runs the action; holding for half a second opens settings instead.
let pressTimer = 0;
let longFired = false;
function bindCorner(btn, onTap) {
  btn.addEventListener('pointerdown', () => {
    longFired = false;
    pressTimer = setTimeout(() => { longFired = true; openSettings(); }, 500);
  });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) btn.addEventListener(ev, () => clearTimeout(pressTimer));
  btn.addEventListener('click', () => {
    if (longFired) { longFired = false; return; }
    onTap();
  });
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
}
bindCorner(worldBtn, goToGlobe);
bindCorner(dashBtn, goToDash);
// Rotate button: turns one-finger turning of the globe off and on; pinch zoom always works.
let rotateOn = true;
spinBtn.addEventListener('click', () => {
  rotateOn = !rotateOn;
  globe?.setRotate(rotateOn);
  spinBtn.innerHTML = rotateOn ? 'Rotate<br>on' : 'Rotate<br>off';
  spinBtn.setAttribute('aria-pressed', String(!rotateOn));
  spinBtn.setAttribute('aria-label', rotateOn ? 'Turn rotation off' : 'Turn rotation on');
});

// Settings: the drawer with Zoom to me, the layers, keys and credits. Opened by a long press, closed by CLOSE.
function openSettings() {
  renderLog(document.getElementById('dlog'));
  stash.hidden = false;
  stash.classList.add('open');
}
function closeSettings() {
  stash.classList.remove('open');
  stash.hidden = true;
}
document.getElementById('settings-close').addEventListener('click', closeSettings);

// Layers tab on the globe: tap to open the layer squares, tap again to close.
const glTab = document.getElementById('glayers-tab');
const glPanel = document.getElementById('glayers');
// The arrow now sits at the end of the search bar: it opens and closes the rest of the sheet (chips, layers, menu).
// The old side tab and its rail are hidden in styles.css.
glTab.addEventListener('click', () => {
  const open = !document.body.classList.contains('dock-open');
  document.body.classList.toggle('dock-open', open);
  glTab.setAttribute('aria-expanded', String(open));
  glTab.textContent = open ? '▾' : '▸';
  const bar = document.getElementById('place-toggle');
  if (bar) bar.textContent = open ? '▾' : '▸';
});
showSplash();
createWeatherScreen(wxScreen, {onGlobe: goToGlobe}).start();
// Start on the dashboard: the globe is already in its corner, with no animation on load.
globeBox.style.transition = 'none';
globeBox.classList.add('mini');
setTimeout(() => {
  placeCorners();
  aimGlobe();
  globe?.setSpin(true); // the Dashboard's small globe spins
  setTimeout(() => { globeBox.style.transition = ''; }, 50);
}, 0);
window.addEventListener('resize', () => {
  placeCorners();
  if (viewState === 'dash') aimGlobe();
});
const globe = tryInit('globe', () => createGlobe(document.getElementById('globe'), {onPlaneClick: openPlane, onPointClick: openPoint}));
globe?.resize(); // size to the globe's box on load, not the whole screen

const keyBox = renderKeys(document.getElementById('keys'), KEY_DEFS, (keyId, value) => {
  const ok = setKey(keyId, value);
  keyBox.showSaved(keyId, getKey(keyId) !== '');
  for (const layer of layers) {
    if (layer.needsKey === keyId && panel.isOn(layer.id)) start(layer.id);
  }
  return ok;
});
for (const def of KEY_DEFS) keyBox.showSaved(def.id, getKey(def.id) !== '');

const LOCATE_LABEL = '◎ Zoom to me';
const locateBtn = document.getElementById('locate');
locateBtn.addEventListener('click', () => {
  if (!navigator.geolocation) {
    problem('location: this browser cannot give a position');
    return;
  }
  locateBtn.textContent = 'LOCATING…'; // visible feedback: iPhones do not show the title tooltip
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      locateBtn.textContent = LOCATE_LABEL;
      const lat = pos.coords.latitude;
      const lng = pos.coords.longitude;
      // Mark the spot, then go straight to a close view over it (the zoom view, at LOCATE_ZOOM).
      userPoint = {lat, lng, alt: 0.01, r: 0.12, color: '#f3e9d2', kind: 'me', label: 'You are here', info: null};
      startDriveWatch(); // keeps your spot current on this phone only
      publish();
      if (flat) {
        if (!flatMode) {
          flatMode = true;
          document.getElementById('globe').style.visibility = 'hidden';
          glitch(flatEl);
        }
        flat.show(lat, lng, LOCATE_ZOOM);
      } else {
        globe?.zoomTo(lat, lng, 0.15);
      }
    },
    (err) => {
      locateBtn.textContent = LOCATE_LABEL;
      problem(`location: ${err?.message || 'denied or unavailable'} (allow location for this site in Settings)`);
    },
    {enableHighAccuracy: false, timeout: 15000, maximumAge: 600000},
  );
});

// Opening the globe: find your spot without asking again or zooming in, so the crosshair shows where you are.
// Quiet: if location is off or refused, nothing is shown and no message appears.
function locateQuiet() {
  if (!navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      userPoint = {lat: pos.coords.latitude, lng: pos.coords.longitude, alt: 0.01, r: 0.12, color: '#f3e9d2', kind: 'me', label: 'You are here', info: null};
      startDriveWatch();
      publish();
    },
    () => {},
    {enableHighAccuracy: false, timeout: 15000, maximumAge: 600000},
  );
}

// ---- Aircraft (planes): the whole country's 5-minute snapshots are fetched and merged on this
// phone, then picked locally (line of sight from your spot). Your position is never sent.
const COUNTRY_RAW = 'https://raw.githubusercontent.com/GH0STB0N3S/liveglobe/data';
let driveWatch = null;
async function loadCountryPlanes(signal) {
  const layer = byId.get('planes');
  const table = await fetchJSON('states.json', {signal});
  const abbrs = table.states.map((st) => st.abbr);
  const stamp = `?t=${Math.floor(Date.now() / 300_000)}`; // a changing query stops the browser reusing an old copy
  const files = await Promise.all(abbrs.map((a) => fetchJSON(`${COUNTRY_RAW}/${a}.json${stamp}`, {signal}).catch(() => null)));
  const byHex = new Map();
  const seenAt = new Map();
  for (const f of files) {
    if (!f) continue;
    const at = (Number(f.now) || 0) * 1000;
    for (const a of f.aircraft ?? []) {
      if (!byHex.has(a.hex)) {
        byHex.set(a.hex, a);
        seenAt.set(a.hex, at);
      }
    }
  }
  if (!byHex.size) throw new Error('no aircraft files yet');
  const data = layer.parse({aircraft: [...byHex.values()]});
  for (const pt of data.points) pt.fixAt = seenAt.get(pt.info.hex) || Date.now();
  return data;
}
// Keeps your spot current from the phone's GPS (no network request). Re-filters the planes as you move.
function startDriveWatch() {
  if (driveWatch !== null || !navigator.geolocation) return;
  driveWatch = navigator.geolocation.watchPosition((p) => {
    if (!userPoint) return;
    userPoint = {...userPoint, lat: p.coords.latitude, lng: p.coords.longitude};
    shownPlanes = filterBand(zoomBand);
    drawAll();
  }, () => {}, {enableHighAccuracy: true, maximumAge: 5000});
}

// Switches a layer on or off. Used by the menu checkboxes and the layer chips.
function setLayerOn(id, on) {
  if (on) {
    start(id);
  } else {
    stop(id);
    results.delete(id);
    publish();
    setStatus(id, 'off');
  }
}

function toggleLayer(id) {
  const box = document.getElementById(`on-${id}`);
  if (!box) return;
  box.checked = !box.checked;
  setLayerOn(id, box.checked);
}

const panel = renderPanel(document.getElementById('panel'), layers, {
  onToggle(id, on) {
    setLayerOn(id, on);
  },
  onInput(id) {
    if (runs.has(id)) start(id);
  },
});

const flatEl = document.getElementById('flat');
let flatMode = false;
const flat = tryInit('zoom view', () => createFlat(flatEl, {
  onExit: () => leaveFlat(),
  onProblem: problem,
  onPointClick: openPoint,
  onMove: (lat, lng, zoom) => region.update(lat, lng, zoom >= 6 ? 1 : 0),
  onMapClick: (lat, lng) => askRoute(lat, lng),
}));

// ---- Turn-by-turn route (navigate.js). A tap on the flat map asks first, because the route
// request sends your position to the routing server. Tap the line at the top to stop.
let nav = null; // {route, index, watch, lastText}
const navLine = document.createElement('div');
navLine.id = 'nav-line';
navLine.hidden = true;
navLine.title = 'Tap to stop the route';
document.body.append(navLine);
navLine.addEventListener('click', () => stopNav());

// ---- Place search (Nominatim, OpenStreetMap). Only when you press Enter; one request per search.
// The search area is around your position, so that position is part of the request.
const placeBox = document.createElement('div');
placeBox.id = 'place-search';
placeBox.hidden = true;
const placeInput = document.createElement('input');
placeInput.type = 'search';
placeInput.placeholder = 'search near you';
placeInput.enterKeyHint = 'search';
const placeList = document.createElement('div');
placeList.id = 'place-results';
// Category chips: each one fills the box and searches the same way Enter does.
const chipRow = document.createElement('div');
chipRow.id = 'place-chips';
for (const word of ['Food', 'Gas', 'Coffee', 'Lodging']) {
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.textContent = word;
  chip.addEventListener('click', () => {
    placeInput.value = word;
    searchPlaces(word);
  });
  chipRow.append(chip);
}
// Menu grid: the six buttons from the design, wired to what already exists.
const menuGrid = document.createElement('div');
menuGrid.id = 'dock-menu';
const selectWeatherTab = (name) => {
  // The dashboard opens with a slide, so the tab is picked after it lands.
  goToDash();
  setTimeout(() => wxScreen.querySelector(name === 'news' ? '.wx-tab:nth-child(2)' : '.wx-tab:nth-child(1)')?.click(), 700);
};
const menuButtons = [
  ['Dashboard', '▦', () => goToDash()],
  ['Planes', '✈', () => toggleLayer('planes')],
  ['Layers', '▤', () => { glPanel.hidden = !glPanel.hidden; }],
  ['Weather', '☁', () => selectWeatherTab('weather')],
  ['News', '□', () => selectWeatherTab('news')],
  ['Settings', '⚙', () => openSettings()],
];
for (const [label, icon, action] of menuButtons) {
  const b = document.createElement('button');
  b.type = 'button';
  b.innerHTML = `<i>${icon}</i>${label.toUpperCase()}`;
  b.addEventListener('click', () => action());
  menuGrid.append(b);
}
// Search row: the input and the arrow share one bar, so there is no separate tab on the globe.
const placeRow = document.createElement('div');
placeRow.id = 'place-row';
const placeToggle = document.createElement('button');
placeToggle.id = 'place-toggle';
placeToggle.type = 'button';
placeToggle.setAttribute('aria-label', 'Show more');
placeToggle.textContent = '▸';
placeToggle.addEventListener('click', () => glTab.click());
placeRow.append(placeInput, placeToggle);
placeBox.append(placeRow, chipRow, menuGrid, placeList);
// The layer buttons live in the sheet, between the chips and the menu. The sheet's lava lamp sits behind it.
placeBox.insertBefore(glPanel, menuGrid);
glPanel.hidden = true;
const dockLava = document.createElement('canvas');
dockLava.className = 'wx-lava';
dockLava.setAttribute('aria-hidden', 'true');
placeBox.prepend(dockLava);
startLavaLamp(dockLava, () => {});
document.body.append(placeBox);
placeInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') searchPlaces(placeInput.value.trim());
});

async function searchPlaces(q) {
  if (!q) return;
  const params = new URLSearchParams({format: 'jsonv2', q, limit: '5'});
  if (userPoint) {
    const d = 0.5; // about 35 miles either side of you
    params.set('viewbox', `${userPoint.lng - d},${userPoint.lat + d},${userPoint.lng + d},${userPoint.lat - d}`);
  }
  placeList.textContent = 'searching…';
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/search?${params}`);
    if (!res.ok) throw new Error(`search ${res.status}`);
    const hits = await res.json();
    if (!hits.length) {
      placeList.textContent = 'no results';
      return;
    }
    placeList.replaceChildren(...hits.map((h) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = h.display_name;
      b.addEventListener('click', () => askRoute(Number(h.lat), Number(h.lon)));
      return b;
    }));
  } catch (err) {
    placeList.textContent = '';
    problem(`search: ${err.message}`);
  }
}

function askRoute(lat, lng) {
  if (nav || !flatMode) return;
  if (!window.confirm('Route here? Your position is sent to the public routing server (router.project-osrm.org) and logged there.')) return;
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const from = {lat: pos.coords.latitude, lng: pos.coords.longitude};
      fetchRoute(from, {lat, lng})
        .then((route) => {
          nav = {route, index: 0, watch: null, lastText: ''};
          navLine.hidden = false;
          navLine.textContent = `route ${(route.distance / 1609.34).toFixed(1)} mi · ${Math.round(route.duration / 60)} min`;
          flat.setRoute(rainbowSegments(route.path, 0));
          nav.watch = navigator.geolocation.watchPosition(
            (p) => updateNav({lat: p.coords.latitude, lng: p.coords.longitude}),
            (err) => problem(`location: ${err.message}`),
            {enableHighAccuracy: true, maximumAge: 5000},
          );
          updateNav(from);
        })
        .catch((err) => problem(`route: ${err.message}`));
    },
    (err) => problem(`location: ${err?.message || 'unavailable'}`),
    {enableHighAccuracy: false, timeout: 15000, maximumAge: 60000},
  );
}

function updateNav(pos) {
  if (!nav) return;
  const {route} = nav;
  const doneAt = nearestIndex(route.path, pos);
  const n = nextStep(route.steps, pos, nav.index);
  nav.index = n.index;
  flat.setRoute(rainbowSegments(route.path, doneAt));
  flat.follow(pos.lat, pos.lng, navZoomFor(n.metres));
  const arrived = n.step.text.startsWith('Arrive') && n.metres < ARRIVE_M;
  const text = arrived
    ? 'Arrived. Tap to close.'
    : `${n.step.text} in ${Math.round(n.metres * 3.28084)} ft · lanes ${lanesText(n.step.lanes)}`;
  if (text !== nav.lastText) { // only write the line when it changes
    nav.lastText = text;
    navLine.textContent = text;
  }
}

function stopNav() {
  if (!nav) return;
  if (nav.watch !== null) navigator.geolocation.clearWatch(nav.watch);
  nav = null;
  flat.setRoute([]);
  navLine.hidden = true;
}

// Zoom from globe altitude to a Leaflet zoom level (about 3 to 12).
function zoomFor(altitude) {
  return Math.max(3, Math.min(12, Math.round(2 + Math.log2(0.9 / altitude) * 1.6)));
}

// Brief TV-style glitch when the view switches between globe and flat map.
function glitch(el) {
  el.classList.remove('glitch');
  void el.offsetWidth;
  el.classList.add('glitch');
  setTimeout(() => el.classList.remove('glitch'), 450);
}

function enterFlat(pov) {
  if (!flat) return;
  flatMode = true;
  document.getElementById('globe').style.visibility = 'hidden';
  flat.show(pov.lat, pov.lng, zoomFor(pov.altitude));
  glitch(flatEl);
}

// Looked up by id when called, so it is safe to call before the search box is created.
function setPlaceVisible(visible) {
  const el = document.getElementById('place-search');
  if (el) el.hidden = !visible;
}
// The search bar shows on the globe only (never on the dashboard or the flat map). The rest of the sheet opens with the arrow.
function syncPlaceDock() {
  setPlaceVisible(document.body.classList.contains('globe-on'));
}
// Swipe the search bar sideways to tuck it away. A tab on the right edge brings it back.
let barTucked = false;
let barDrag = null;
const barTab = document.createElement('button');
barTab.id = 'place-tab';
barTab.type = 'button';
barTab.textContent = 'SEARCH';
barTab.hidden = true;
document.body.append(barTab);
function updateBarTab() {
  barTab.hidden = !(barTucked && document.body.classList.contains('globe-on'));
}
barTab.addEventListener('click', () => {
  barTucked = false;
  placeBox.style.transform = '';
  updateBarTab();
});
placeBox.addEventListener('pointerdown', (e) => {
  if (barTucked || e.target === placeInput) return; // text entry keeps its own touch
  barDrag = {id: e.pointerId, x: e.clientX, dx: 0, moved: false};
});
placeBox.addEventListener('pointermove', (e) => {
  if (!barDrag || e.pointerId !== barDrag.id) return;
  const dx = e.clientX - barDrag.x;
  if (!barDrag.moved) {
    if (Math.abs(dx) < 8) return; // a tap, not a swipe
    barDrag.moved = true;
    placeBox.setPointerCapture(e.pointerId);
    placeBox.style.transition = 'none';
  }
  barDrag.dx = dx;
  placeBox.style.transform = `translateX(${dx}px)`;
});
function endBarDrag(e) {
  if (!barDrag || e.pointerId !== barDrag.id) return;
  const {dx, moved} = barDrag;
  barDrag = null;
  if (!moved) return;
  placeBox.style.transition = '';
  if (Math.abs(dx) > window.innerWidth * 0.35) {
    barTucked = true;
    placeBox.style.transform = `translateX(${Math.sign(dx) * (window.innerWidth + 40)}px)`;
  } else {
    placeBox.style.transform = '';
  }
  updateBarTab();
}
placeBox.addEventListener('pointerup', endBarDrag);
placeBox.addEventListener('pointercancel', endBarDrag);
new MutationObserver(() => {
  syncPlaceDock();
  updateBarTab();
}).observe(document.body, {attributes: true, attributeFilter: ['class']});
syncPlaceDock();
function leaveFlat() {
  if (!flatMode) return;
  flatMode = false;
  const c = flat?.center() ?? {lat: 0, lng: 0};
  flat?.hide();
  document.getElementById('globe').style.visibility = 'visible';
  globe?.zoomTo(c.lat, c.lng, GLOBE_ALTITUDE, 0);
  glitch(document.getElementById('globe'));
}

globe?.onChange((pov) => {
  setLabelsForAltitude(document.getElementById('globe'), pov.altitude);
  globe.setPolygonFade(pov.altitude);
  // Zoom band decides which planes show (see bandOf and filterBand).
  const band = bandOf(pov.altitude);
  if (band !== zoomBand) {
    zoomBand = band;
    shownPlanes = filterBand(zoomBand);
    drawAll();
  }
  if (!flatMode && pov.altitude < 0.5) enterFlat(pov);
  if (!flatMode && pov.altitude < 2) region.update(pov.lat, pov.lng, pov.altitude < 0.2 ? 1 : 0);
  else region.hide();
});

// ---- Routes: one dashed arc per aircraft whose route is known ----
function routeArcs(planePoints) {
  const seen = new Set();
  const arcs = [];
  for (const p of planePoints) {
    const cs = p.info?.callsign?.trim();
    if (!cs || seen.has(cs)) continue;
    seen.add(cs);
    const r = knownRoute(cs);
    if (!r) continue;
    arcs.push({startLat: r.origin.lat, startLng: r.origin.lng, endLat: r.destination.lat, endLng: r.destination.lng});
  }
  return arcs;
}

// Looks up routes for up to 12 aircraft per refresh; cached, so each callsign is asked once.
let routeErrorShown = false;
async function resolveRoutes(planePoints) {
  const todo = [];
  for (const p of planePoints) {
    const cs = p.info?.callsign?.trim();
    if (cs && knownRoute(cs) === undefined && !todo.includes(cs)) todo.push(cs);
    if (todo.length >= 12) break;
  }
  for (const cs of todo) {
    try {
      await lookupRoute(cs);
    } catch (err) {
      if (err.message !== 'HTTP 429' && !routeErrorShown) {
        routeErrorShown = true;
        problem(`routes: ${err.message}`);
      }
      break;
    }
    publish();
  }
}

// ---- Readout bar: one chip per layer, plus WEATHER ----
const bar = document.getElementById('bar');
const chips = new Map();

function addChip(id, text, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'chip';
  b.textContent = text;
  if (onClick) b.addEventListener('click', onClick);
  bar.append(b);
  chips.set(id, b);
}

addChip('weather', 'WEATHER', () => openSheet('WEATHER', [], {borrow: [weatherEl]}));
chips.get('weather').replaceChildren(Object.assign(document.createElement('i'), {className: 'ti ti-cloud-rain', ariaHidden: 'true'}), Object.assign(document.createElement('span'), {className: 'chip-name', textContent: 'WEATHER'}));
chips.get('weather').setAttribute('aria-label', 'Weather');
// Layer chips: a quick tap switches the layer on or off; holding the chip opens its popup.
function bindLayerChip(b, id) {
  let timer = null;
  let held = false;
  const cancel = () => clearTimeout(timer);
  b.addEventListener('pointerdown', () => {
    held = false;
    timer = setTimeout(() => { held = true; openLayerList(id); }, 500);
  });
  b.addEventListener('pointerup', () => {
    cancel();
    if (!held) toggleLayer(id);
  });
  b.addEventListener('pointerleave', cancel);
  b.addEventListener('pointercancel', cancel);
  b.addEventListener('contextmenu', (e) => e.preventDefault());
}
for (const id of Object.keys(SHORT)) {
  if (byId.has(id)) {
    addChip(id, SHORT[id], null);
    bindLayerChip(chips.get(id), id);
  }
}

// Stop chips: LEADS and NOT INT. show or hide that zone; STOPS loads the list (asks for the password the first time).
const STOP_CHIPS = [['stops-lead', 'LEADS', 'lead'], ['stops-no', 'NOT INT.', 'no'], ['stops-load', 'STOPS', null], ['stops-path', 'PATH', 'path']];
for (const [id, text, zone] of STOP_CHIPS) {
  addChip(id, text, async () => {
    if (!zone) {
      // Saved key: load straight away, no password. No key yet: ask once, then save it.
      if (await hasSavedKey()) {
        await refreshStops(undefined, {announce: true});
        return;
      }
      const pw = window.prompt('Lead Tracker password (saved on this phone after this)');
      if (pw) await refreshStops(pw, {announce: true});
      return;
    }
    if (zone === 'path') {
      pathOn = !pathOn;
      try { localStorage.setItem('lg_stop_path', pathOn ? '1' : '0'); } catch { /* blocked: the choice lasts until reload */ }
      chips.get(id).style.opacity = pathOn ? '' : '0.4';
      drawAll();
      return;
    }
    stopZones[zone] = !stopZones[zone];
    chips.get(id).style.opacity = stopZones[zone] ? '' : '0.4';
    drawAll();
  });
}
// Outline icon for each chip (Tabler webfont).
const CHIP_ICON = {planes: 'ti-plane', quakes: 'ti-wave-sine', alerts: 'ti-alert-triangle', iss: 'ti-satellite', outages: 'ti-wifi-off', weather: 'ti-cloud-rain'};

function updateChips() {
  for (const [id, chip] of chips) {
    if (id === 'weather' || id.startsWith('stops-')) continue;
    const n = results.get(id)?.points.length;
    const running = runs.has(id);
    const text = n !== undefined ? String(n) : running ? '…' : 'off';
    const icon = document.createElement('i');
    icon.className = `ti ${CHIP_ICON[id] ?? 'ti-circle-dot'}`;
    icon.setAttribute('aria-hidden', 'true');
    const name = Object.assign(document.createElement('span'), {className: 'chip-name', textContent: SHORT[id]});
    const val = Object.assign(document.createElement('span'), {className: 'chip-val', textContent: text});
    chip.replaceChildren(icon, name, val);
    chip.classList.toggle('is-off', text === 'off');
    chip.setAttribute('aria-label', `${SHORT[id]} ${text}`);
  }
}


// ---- Merging results ----
let lastPoints = [];
let lastPolygons = [];
let lastOthers = []; // non-plane points, always shown
let lastPlanes = []; // every plane in the latest scan
let shownPlanes = []; // what is drawn now, for the current zoom band
let zoomBand = 'far'; // far, high, mid or low: set by how close the globe is
const LOCATE_ZOOM = 10; // zoom-view level for the LOCATE button: street scale
let userPoint = null; // your spot after LOCATE: drawn as a marker, never sent anywhere

// Zoom bands: far = top 10; high = planes above 30,000 ft; mid and low = planes in that height zone that fly over Kentucky.
function bandOf(altitude) {
  if (altitude >= 0.8) return 'far';
  if (altitude >= 0.5) return 'high';
  if (altitude >= 0.25) return 'mid';
  return 'low';
}

const ZONE_OF_BAND = {high: 'high', mid: 'mid', low: 'low'};
// Line of sight: a plane counts only if it is within the radio horizon from your position.
// Horizon in km is about 3.57 times the square root of the plane's height in metres.
function kmBetween(a, b) {
  const R = 6371;
  const toRad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toRad;
  const dLng = (b.lng - a.lng) * toRad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toRad) * Math.cos(b.lat * toRad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
function inSight(p) {
  if (!userPoint) return true; // no position yet: nothing to check against
  const feet = p.info?.altitudeFt ?? 0;
  const horizonKm = 3.57 * Math.sqrt(feet * 0.3048);
  return kmBetween(userPoint, p) <= horizonKm;
}
function filterBand(band) {
  const sighted = lastPlanes.filter(inSight);
  if (band === 'far') return pickInteresting(sighted, 10);
  return sighted.filter((p) => {
    const feet = p.info?.altitudeFt ?? 0;
    if (feet <= 0 || zoneOf(feet) !== ZONE_OF_BAND[band]) return false;
    return band === 'high' || crossesKentucky(p, knownRoute(p.info.callsign));
  });
}
let moveTimer = null;

// Draws the merged layers. Planes are moved along their track between polls.
// Saves the latest scan on this phone only: the top planes, with no position of yours.
function saveScan(planePts) {
  try {
    const top = pickInteresting(planePts, 10).map((p) => ({...p.info}));
    localStorage.setItem('lg_last_scan', JSON.stringify({at: new Date().toISOString(), count: planePts.length, top}));
  } catch (err) {
    console.warn('saveScan failed', err); // nothing else depends on the save, so the map carries on
  }
}

// ---- Lead Tracker stops: zone chips (LEADS, NOT INT.) toggle them; STOPS loads them. See src/stops-layer.js ----
const stopZones = {lead: true, no: true};
// PATH chip: a line through the shown stops in visit order. Off until turned on; the choice is saved on this phone.
let pathOn = false;
try { pathOn = localStorage.getItem('lg_stop_path') === '1'; } catch { /* blocked: stays off */ }
if (chips.get('stops-path')) chips.get('stops-path').style.opacity = pathOn ? '' : '0.4';
let lastPathKey = '';
function drawPath() {
  const pts = pathOn ? stopPath(stopPlaced.filter((s) => stopZones[s.zone] ?? true)) : [];
  const key = pts.join(';'); // drawAll runs every second while planes move: redraw the line only when it changes
  if (key === lastPathKey) return;
  lastPathKey = key;
  globe?.setPath(pts);
  flat?.setPath(pts);
}
let stopPlaced = [];
// Shows the result in a sheet (not the error box, which hides repeats). announce: show the sheet.
async function refreshStops(password, {announce = false} = {}) {
  const chip = chips.get('stops-load');
  const show = (text) => { if (chip) chip.textContent = text; };
  show('STOPS…');
  try {
    const sorted = await loadStops(password || undefined);
    if (!sorted) { show('STOPS'); return false; } // no saved key yet
    show(`STOPS ${sorted.mapped.length}`);
    stopPlaced = await placeStops(sorted.mapped, () => drawAll());
    saveLastStops(stopPlaced);
    show(`STOPS ${stopPlaced.length}`);
    drawAll();
    if (announce) {
      openSheet('STOPS', [note(`${sorted.mapped.length} stops with an address (${stopPlaced.length} placed so far). ${sorted.noAddress.length} have no address and stay off the map.`)]);
    }
    return true;
  } catch (err) {
    show('STOPS !');
    if (announce) openSheet('STOPS', [note(`Could not load stops: ${err.message}`)]);
    else problem(`stops: ${err.message}`);
    return false;
  }
}

function drawAll(now = Date.now()) {
  const stopPts = stopPoints(stopPlaced, {...stopZones, unsorted: true});
  const points = [...lastOthers, ...stopPts, ...warPoints(), ...shownPlanes]
    .map((p) => (p.kind === 'plane' ? projectPlane(p, now) : p))
    // A point with no real position would make the map throw and stop everything drawing, so it is skipped.
    .filter((p) => {
      const ok = Number.isFinite(p.lat) && Number.isFinite(p.lng);
      if (!ok) console.warn('point skipped, no position:', p.kind, p.label ?? '');
      return ok;
    });
  globe?.setData(points, lastPolygons);
  flat?.setData(points, lastPolygons);
  drawPath();
}
// Show the last stops straight away (no waiting), then update quietly in the background, and about every hour.
stopPlaced = loadLastStops();
drawAll();
refreshStops();
setInterval(() => refreshStops(), 60 * 60 * 1000);

function publish() {
  const points = [];
  const polygons = [];
  for (const result of results.values()) {
    points.push(...result.points);
    polygons.push(...result.polygons);
  }
  lastPoints = points;
  lastPolygons = polygons;
  lastOthers = points.filter((p) => p.kind !== 'plane');
  if (userPoint) lastOthers.push(userPoint);
  lastPlanes = points.filter((p) => p.kind === 'plane');
  shownPlanes = filterBand(zoomBand);
  drawAll();
  const hasPlanes = points.some((p) => p.kind === 'plane');
  if (hasPlanes && !moveTimer) moveTimer = setInterval(() => drawAll(), 1000);
  if (!hasPlanes && moveTimer) { clearInterval(moveTimer); moveTimer = null; }
  const planePts = results.get('planes')?.points ?? [];
  const arcs = [...routeArcs(planePts), ...planePts.map((p) => trackVector(p)).filter(Boolean)];
  globe?.setArcs(arcs);
  flat?.setArcs(arcs);
  updateChips();
}

function setStatus(id, text, bad = false) {
  statusText.set(id, text);
  panel.setStatus(id, text, bad);
}

// ---- Running layers ----
function start(id) {
  stop(id);
  const layer = byId.get(id);
  let key = '';
  if (layer.needsKey) {
    key = getKey(layer.needsKey);
    if (!key) {
      results.delete(id);
      publish();
      setStatus(id, 'add API key in MENU', true);
      return;
    }
  }

  const run = {controller: new AbortController(), timer: null, busy: false};
  runs.set(id, run);

  const tick = async () => {
    if (run.busy) return; // never stack requests for one layer
    if (run.cooldownUntil && Date.now() < run.cooldownUntil) return; // rate-limited: wait
    run.busy = true;
    try {
      let data;
      if (id === 'planes') {
        data = await loadCountryPlanes(run.controller.signal);
      } else if (id === 'satellites') {
        data = await loadLayerData(run.controller.signal);
      } else {
        const json = await fetchJSON(layer.url(panel.values(id)), {
          signal: run.controller.signal,
          headers: layer.headers ? layer.headers(key) : {},
        });
        data = layer.parse(json);
      }
      if (run.controller.signal.aborted) return;
      results.set(id, data);
      const n = data.points.length + data.polygons.length;
      const count = data.summary ?? `${n} ${n === 1 ? 'item' : 'items'}`;
      setStatus(id, `ok ${new Date().toLocaleTimeString()} · ${count}`);
      publish();
      if (id === 'planes') {
        resolveRoutes(data.points);
        saveScan(data.points);
      }
    } catch (err) {
      if (run.controller.signal.aborted) return;
      if (err.message === 'HTTP 429') {
        // The feed is rate-limiting us: pause this layer for a minute.
        run.cooldownUntil = Date.now() + 60_000;
        setStatus(id, 'rate limited by the feed, retrying in 60 s');
        return;
      }
      setStatus(id, `error: ${err.message}`, true);
    } finally {
      run.busy = false;
    }
  };

  if (!layer.once || id === 'planes') run.timer = setInterval(tick, id === 'planes' ? 300_000 : layer.every);
  tick();
}

function stop(id) {
  const run = runs.get(id);
  if (!run) return;
  run.controller.abort();
  clearInterval(run.timer);
  runs.delete(id);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    for (const id of [...runs.keys()]) {
      resumeOnShow.add(id);
      stop(id);
    }
  } else {
    for (const id of resumeOnShow) {
      if (panel.isOn(id)) start(id);
    }
    resumeOnShow.clear();
  }
});

// UTC clock in the top bar.
setInterval(() => {
  document.getElementById('utc').textContent = new Date().toISOString().slice(0, 19).replace('T', ' ') + 'Z';
}, 1000);

window.addEventListener('resize', () => globe?.resize());
globe?.resize();
updateChips();
for (const layer of layers) {
  if (panel.isOn(layer.id)) start(layer.id);
  else setStatus(layer.id, 'off');
}
