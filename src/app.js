// Entry point. Starts each enabled layer on its own timer, merges the results
// onto the globe, and pauses everything while the page is hidden.
import {layers} from './layers/index.js';
import {createGlobe} from './globe.js';
import {renderKeys, renderPanel} from './ui.js';
import {fetchJSON} from './feed.js';
import {KEY_DEFS, getKey, setKey} from './keys.js';

const byId = new Map(layers.map((layer) => [layer.id, layer]));
const results = new Map(); // layer id -> {points, polygons, summary?}
const runs = new Map(); // layer id -> {controller, timer, busy}
const resumeOnShow = new Set();

const globe = createGlobe(document.getElementById('globe'));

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
      globe.zoomTo(lat, lng);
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

function publish() {
  const points = [];
  const polygons = [];
  for (const result of results.values()) {
    points.push(...result.points);
    polygons.push(...result.polygons);
  }
  globe.setData(points, polygons);
}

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

window.addEventListener('resize', () => globe.resize());
globe.resize();

for (const layer of layers) {
  if (panel.isOn(layer.id)) start(layer.id);
  else panel.setStatus(layer.id, 'off');
}
