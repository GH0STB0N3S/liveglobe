// Entry point. Starts each enabled layer on its own timer, merges the results
// onto the globe, and pauses everything while the page is hidden.
import {layers} from './layers/index.js';
import {createGlobe} from './globe.js';
import {renderPanel} from './ui.js';
import {fetchJSON} from './feed.js';

const byId = new Map(layers.map((layer) => [layer.id, layer]));
const results = new Map(); // layer id -> {points, polygons}
const runs = new Map(); // layer id -> {controller, timer, busy}
const resumeOnShow = new Set();

const globe = createGlobe(document.getElementById('globe'));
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
  const run = {controller: new AbortController(), timer: null, busy: false};
  runs.set(id, run);

  const tick = async () => {
    if (run.busy) return; // never stack requests for one layer
    run.busy = true;
    try {
      const json = await fetchJSON(layer.url(panel.values(id)), {signal: run.controller.signal});
      if (run.controller.signal.aborted) return;
      const data = layer.parse(json);
      results.set(id, data);
      const count = data.points.length + data.polygons.length;
      panel.setStatus(id, `ok ${new Date().toLocaleTimeString()} · ${count}`);
      publish();
    } catch (err) {
      if (run.controller.signal.aborted) return;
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
