// Entry point. Starts each enabled layer on its own timer, merges the results
// onto the globe, and pauses everything while the page is hidden.
import {layers} from './layers/index.js?v=8';
import {createGlobe} from './globe.js?v=8';
import {renderKeys, renderPanel} from './ui.js?v=8';
import {fetchJSON} from './feed.js?v=8';
import {createFlat} from './flat.js?v=8';
import {createRegion} from './region.js?v=8';
import {KEY_DEFS, getKey, setKey} from './keys.js?v=8';

const byId = new Map(layers.map((layer) => [layer.id, layer]));
const results = new Map(); // layer id -> {points, polygons, summary?}
const runs = new Map(); // layer id -> {controller, timer, busy}
const resumeOnShow = new Set();

// Each optional part starts on its own: if one fails, the rest still load.
function problem(msg) {
  const box = document.getElementById('errbox');
  if (box) {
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

const planeCard = document.getElementById('plane');
function showPlane(d) {
  const i = d.info;
  const rows = [
    i.callsign || '(no callsign)',
    i.type ? `type ${i.type}` : null,
    i.registration ? `reg ${i.registration}` : null,
    `altitude ${i.altitudeFt} ft`,
    i.speedKt !== null ? `speed ${i.speedKt} kt` : null,
    i.track !== null ? `heading ${i.track}°` : null,
    `icao ${i.hex}`,
  ].filter(Boolean);
  planeCard.replaceChildren(...rows.map((r) => {
    const line = document.createElement('div');
    line.textContent = r;
    return line;
  }));
  planeCard.hidden = false;
}

planeCard.addEventListener('click', () => {
  planeCard.hidden = true;
});

const globe = tryInit('globe', () => createGlobe(document.getElementById('globe'), {onPlaneClick: showPlane}));
const region = createRegion(document.getElementById('region'));

const keyBox = renderKeys(document.getElementById('keys'), KEY_DEFS, (keyId, value) => {
  const ok = setKey(keyId, value);
  keyBox.showSaved(keyId, getKey(keyId) !== '');
  for (const layer of layers) {
    if (layer.needsKey === keyId && panel.isOn(layer.id)) start(layer.id);
  }
  return ok;
});
for (const def of KEY_DEFS) keyBox.showSaved(def.id, getKey(def.id) !== '');

const locateBtn = document.getElementById('locate');
locateBtn.addEventListener('click', () => {
  if (!navigator.geolocation) {
    locateBtn.title = 'Location not available in this browser';
    return;
  }
  locateBtn.title = 'Finding you…';
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const lat = pos.coords.latitude;
      const lng = pos.coords.longitude;
      globe?.zoomTo(lat, lng);
      locateBtn.title = 'Zoomed to you';
      // Re-centre the aircraft query on the same spot and restart it.
      panel.setValues('planes', {lat: lat.toFixed(1), lon: lng.toFixed(1)});
      if (runs.has('planes')) start('planes');
    },
    () => {
      locateBtn.title = 'Location denied or unavailable';
    },
    {enableHighAccuracy: false, timeout: 15000, maximumAge: 600000},
  );
});

const panel = renderPanel(document.getElementById('panel'), layers, {
  onToggle(id, on) {
    if (on) {
      start(id);
    } else {
      stop(id);
      results.delete(id);
      publish();
      panel.setStatus(id, 'off');
    }
  },
  onInput(id) {
    if (runs.has(id)) start(id);
  },
});

const flatEl = document.getElementById('flat');
let flatMode = false;
const flat = tryInit('zoom view', () => createFlat(flatEl, {onExit: () => leaveFlat(), onProblem: problem, onMove: (lat, lng, zoom) => { region.update(lat, lng, zoom >= 6 ? 1 : 0); updateHud(); }}));

// Zoom from globe altitude to a Leaflet zoom level (about 3 to 9).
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

function leaveFlat() {
  if (!flatMode) return;
  flatMode = false;
  const c = flat?.center() ?? {lat: 0, lng: 0};
  flat?.hide();
  document.getElementById('globe').style.visibility = 'visible';
  globe?.zoomTo(c.lat, c.lng, 2.2, 0);
  glitch(document.getElementById('globe'));
}

globe?.onChange((pov) => {
  if (!flatMode && pov.altitude < 0.5) enterFlat(pov);
  if (!flatMode && pov.altitude < 2) region.update(pov.lat, pov.lng, pov.altitude < 0.2 ? 1 : 0);
  else region.hide();
  updateHud(pov);
});

function publish() {
  const points = [];
  const polygons = [];
  for (const result of results.values()) {
    points.push(...result.points);
    polygons.push(...result.polygons);
  }
  globe?.setData(points, polygons);
  flat?.setData(points, polygons);
  const planes = results.get('planes')?.points.length ?? 0;
  document.getElementById('planes-count').textContent = planes.toLocaleString('en-US');
  document.getElementById('planes-box').hidden = !runs.has('planes') && planes === 0;
}

// Bottom readout: lat/lon of the view centre and the UTC clock.
function updateHud(pov) {
  const view = flatMode ? flat?.center() : pov;
  if (!view) return;
  const lat = view.lat;
  const lng = view.lng;
  document.getElementById('hud-pos').textContent =
    'LAT ' + Math.abs(lat).toFixed(2) + (lat >= 0 ? 'N' : 'S') + '  LON ' + Math.abs(lng).toFixed(2) + (lng >= 0 ? 'E' : 'W');
}
setInterval(() => {
  document.getElementById('hud-utc').textContent = new Date().toISOString().slice(0, 19).replace('T', ' ') + 'Z';
}, 1000);

function start(id) {
  stop(id);
  const layer = byId.get(id);

  let key = '';
  if (layer.needsKey) {
    key = getKey(layer.needsKey);
    if (!key) {
      results.delete(id);
      publish();
      panel.setStatus(id, 'add API key above', true);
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
      const json = await fetchJSON(layer.url(panel.values(id)), {
        signal: run.controller.signal,
        headers: layer.headers ? layer.headers(key) : {},
      });
      if (run.controller.signal.aborted) return;
      const data = layer.parse(json);
      results.set(id, data);
      const n = data.points.length + data.polygons.length;
      const count = data.summary ?? `${n} ${n === 1 ? 'item' : 'items'}`;
      panel.setStatus(id, `ok ${new Date().toLocaleTimeString()} · ${count}`);
      publish();
    } catch (err) {
      if (run.controller.signal.aborted) return;
      if (err.message === 'HTTP 429') {
        // The feed is rate-limiting us: pause this layer for a minute.
        run.cooldownUntil = Date.now() + 60_000;
        panel.setStatus(id, 'busy, retrying in 60 s');
        return;
      }
      panel.setStatus(id, `error: ${err.message}`, true);
    } finally {
      run.busy = false;
    }
  };

  run.timer = setInterval(tick, layer.every);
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

window.addEventListener('resize', () => globe?.resize());
globe?.resize();

for (const layer of layers) {
  if (panel.isOn(layer.id)) start(layer.id);
  else panel.setStatus(layer.id, 'off');
}
