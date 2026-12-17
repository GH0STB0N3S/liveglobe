// The default screen: weather for where you are.
// Order: conditions strip, precipitation map, wind panel, temperature map.
// Each tile shows the live hour; tapping a map or wind tile opens it full screen with a 12-hour scrubber.
// Data is fetched as soon as the app opens: Open-Meteo (no key) for the numbers on a grid around you,
// RainViewer (no key) for the radar frames. Your position is used only for these requests and is not saved.
import {fetchJSON} from './feed.js?v=34';

const FORECAST = 'https://api.open-meteo.com/v1/forecast';
const RADAR_INDEX = 'https://api.rainviewer.com/public/weather-maps.json';
const EOX_TILES = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/{z}/{y}/{x}.jpg';
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const GRID_STEP = 0.75; // degrees between grid points
const GRID_HALF = 2; // 5 x 5 grid, about 230 miles across
const CENTER = (2 * GRID_HALF + 1) * GRID_HALF + GRID_HALF; // index of the grid point at your position
const HOURS = 12;
const COND_HOURS = 5; // Now plus the next four hours

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Colour for a temperature in °F: blue when cold, red when hot.
function tempColour(f) {
  const t = Math.max(0, Math.min(1, (f + 10) / 110));
  return `hsl(${Math.round(240 - t * 240)}, 85%, 55%)`;
}

// The hourly index that matches the current local hour.
function currentIndex(times) {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`;
  const i = times.indexOf(key);
  return i >= 0 ? i : Math.max(0, times.findIndex((t) => t >= key));
}

function hourLabel(time, offset) {
  if (offset === 0) return 'Now';
  const h = Number(time.slice(11, 13));
  const suffix = h >= 12 ? 'PM' : 'AM';
  return `${((h + 11) % 12) + 1} ${suffix}`;
}

// Icon for one hour: rain beats cloud, cloud beats clear; moon at night.
function condIcon(hourly, k, time) {
  if (hourly.precipitation[k] > 0) return 'ti-droplet';
  if (hourly.cloud_cover[k] > 60) return 'ti-cloud';
  const h = Number(time.slice(11, 13));
  return h < 6 || h >= 19 ? 'ti-moon' : 'ti-sun';
}

export function createWeatherScreen(root, {onGlobe}) {
  root.replaceChildren();
  const status = el('div', 'wx-status', 'waiting for your location');
  const now = el('div', 'wx-now');
  const feels = el('div', 'wx-feels');
  const hilo = el('div', 'wx-hilo');
  const share = el('button', 'wx-share', 'Share location');
  share.type = 'button';
  share.hidden = true;
  const head = el('div', 'wx-head');
  head.append(status, now, feels, hilo, share);

  // Conditions strip (static, live hour and the next four hours at your position)
  const condTile = el('div', 'wx-tile wx-cond');
  const condRow = el('div', 'wx-cond-row');
  condTile.append(el('div', 'wx-tile-title', 'Conditions'), el('div', 'wx-cond-sub', 'Temperature (°F)'), condRow);

  // Tiles
  const tiles = {};
  function makeTile(kind, title, cls) {
    const t = el('div', `wx-tile ${cls}`);
    t.setAttribute('role', 'button');
    t.tabIndex = 0;
    const map = el('div', 'wx-map');
    const caption = el('div', 'wx-caption', 'Live, this hour · tap for 12 hours');
    t.append(el('div', 'wx-tile-title', title), map, caption);
    t.addEventListener('click', () => openFull(kind));
    t.addEventListener('keydown', (e) => { if (e.key === 'Enter') openFull(kind); });
    tiles[kind] = {el: t, map, caption};
    return t;
  }
  const grid = el('div', 'wx-grid');
  grid.append(
    condTile,
    makeTile('rain', 'Precipitation', 'wx-rain'),
    makeTile('wind', 'Wind', 'wx-wind'),
    makeTile('temp', 'Temperature', 'wx-temp'),
  );
  const reports = el('div', 'wx-reports', 'Weather reports: coming in the next step.');
  root.append(head, grid, reports);

  // Data kept after it loads.
  let grid12 = null; // array of grid points: {lat, lng, hourly}
  let times = [];
  let startIdx = 0;
  let radarHost = '';
  let radarPast = [];
  let center = null;

  function gridPoints(lat, lng) {
    const pts = [];
    for (let i = -GRID_HALF; i <= GRID_HALF; i++) {
      for (let j = -GRID_HALF; j <= GRID_HALF; j++) pts.push({lat: lat + i * GRID_STEP, lng: lng + j * GRID_STEP});
    }
    return pts;
  }

  function makeMap(container, interactive) {
    if (!window.L) return null;
    const m = window.L.map(container, {
      attributionControl: false, zoomControl: interactive, dragging: interactive, scrollWheelZoom: interactive,
      doubleClickZoom: false, boxZoom: false, keyboard: false, touchZoom: interactive,
    });
    window.L.tileLayer(EOX_TILES, {maxZoom: 12}).addTo(m);
    return m;
  }

  // Wind panel: blue, flowing streaks in the direction the wind blows, with a pin at your position.
  function windPanel(host, i) {
    host.replaceChildren();
    if (!grid12) return;
    const h = grid12[CENTER].hourly;
    const k = startIdx + i;
    const s = h.wind_speed_10m[k];
    const d = h.wind_direction_10m[k];
    host.style.setProperty('--flow', `${Math.round(d + 180)}deg`);
    const streaks = el('div', 'wx-streaks');
    const pin = el('div', 'wx-pin');
    pin.append(el('div', 'wx-pin-dir', COMPASS[Math.round(d / 45) % 8]), el('div', 'wx-pin-speed', String(Math.round(s))), el('div', 'wx-pin-unit', 'MPH'));
    host.append(streaks, pin, el('div', 'wx-wind-legend', `Wind (mph), from ${COMPASS[Math.round(d / 45) % 8]}`));
  }

  // Conditions strip: the live hour and the next four, at your position.
  function paintConditions() {
    condRow.replaceChildren();
    if (!grid12) return;
    const h = grid12[CENTER].hourly;
    for (let i = 0; i < COND_HOURS; i++) {
      const k = startIdx + i;
      const col = el('div', 'wx-cond-col');
      const icon = el('i', `ti ${condIcon(h, k, times[k])} wx-cond-icon`);
      col.append(el('div', 'wx-cond-time', hourLabel(times[k], i)), icon, el('div', 'wx-cond-temp', `${Math.round(h.temperature_2m[k])}°`));
      condRow.append(col);
    }
  }

  // Draws one hour of the grid on a map layer group: temperature or precipitation dots.
  function paint(group, kind, i) {
    group.clearLayers();
    if (!grid12) return;
    for (const p of grid12) {
      const h = p.hourly;
      const k = startIdx + i;
      if (kind === 'temp') {
        const t = h.temperature_2m[k];
        group.addLayer(window.L.circleMarker([p.lat, p.lng], {radius: 16, color: 'transparent', fillColor: tempColour(t), fillOpacity: 0.6, weight: 0})
          .bindTooltip(`${Math.round(t)}°`));
      } else if (kind === 'rain') {
        const r = h.precipitation[k];
        if (r > 0) {
          group.addLayer(window.L.circleMarker([p.lat, p.lng], {radius: Math.min(26, 8 + r * 60), color: 'transparent', fillColor: '#4da3ff', fillOpacity: Math.min(0.85, 0.3 + r * 4), weight: 0})
            .bindTooltip(`${r.toFixed(2)} in`));
        }
      }
    }
  }

  function fillTile(kind) {
    const t = tiles[kind];
    if (kind === 'wind') {
      windPanel(t.map, 0);
      return;
    }
    if (!t.mapObj) {
      t.mapObj = makeMap(t.map, false);
      if (!t.mapObj) return;
      t.group = window.L.layerGroup().addTo(t.mapObj);
    }
    t.mapObj.setView([center.lat, center.lng], kind === 'rain' ? 6 : 7, {animate: false});
    t.mapObj.invalidateSize();
    if (kind === 'rain') {
      drawRadarFrame(t);
    } else {
      paint(t.group, kind, 0);
    }
  }

  // Rain tile: the last hour of radar frames, looping.
  function drawRadarFrame(t) {
    if (!radarPast.length) return;
    t.radarLayers = t.radarLayers || [];
    for (const l of t.radarLayers) t.mapObj.removeLayer(l);
    t.radarLayers = radarPast.map((f) => window.L.tileLayer(`${radarHost}${f.path}/256/{z}/{x}/{y}/2/1_1.png`, {maxZoom: 12, maxNativeZoom: 7, opacity: 0}).addTo(t.mapObj));
    let frame = 0;
    clearInterval(t.loop);
    const show = () => {
      t.radarLayers.forEach((l, k) => l.setOpacity(k === frame ? 0.7 : 0));
      frame = (frame + 1) % t.radarLayers.length;
    };
    show();
    t.loop = setInterval(show, 800);
  }

  // Full-screen view: one kind of map (or the wind panel) with a 12-hour scrubber.
  let full = null;
  function openFull(kind) {
    if (!grid12 || !window.L) return;
    closeFull();
    const wrap = el('div', 'wx-full');
    const bar = el('div', 'wx-full-bar');
    const title = el('div', 'wx-full-title', {rain: 'Precipitation', wind: 'Wind', temp: 'Temperature'}[kind]);
    const close = el('button', 'wx-full-close', 'Close');
    close.type = 'button';
    close.addEventListener('click', closeFull);
    const mapEl = el('div', 'wx-full-map');
    const scrub = el('input', 'wx-scrub');
    scrub.type = 'range';
    scrub.min = '0';
    scrub.max = String(HOURS - 1);
    scrub.step = '1';
    scrub.value = '0';
    const label = el('div', 'wx-scrub-label', hourLabel(times[startIdx], 0));
    const cap = el('div', 'wx-full-cap', kind === 'rain' ? 'Precipitation forecast per grid point. Radar: RainViewer.com (personal and educational use)' : 'Model grid, Open-Meteo (no key)');
    bar.append(scrub, label);
    wrap.append(title, close, mapEl, bar, cap);
    document.body.append(wrap); // above the menu and the bottom bar

    if (kind === 'wind') {
      mapEl.classList.add('wx-full-wind');
      windPanel(mapEl, 0);
      scrub.addEventListener('input', () => {
        const i = Number(scrub.value);
        windPanel(mapEl, i);
        label.textContent = hourLabel(times[startIdx + i], i);
      });
      full = {wrap, map: null};
      return;
    }

    const m = makeMap(mapEl, true);
    const group = window.L.layerGroup().addTo(m);
    m.setView([center.lat, center.lng], 6, {animate: false});
    m.invalidateSize();
    paint(group, kind, 0);
    scrub.addEventListener('input', () => {
      const i = Number(scrub.value);
      paint(group, kind, i);
      label.textContent = hourLabel(times[startIdx + i], i);
    });
    full = {wrap, map: m};
  }
  function closeFull() {
    if (!full) return;
    if (full.map) full.map.remove();
    full.wrap.remove();
    full = null;
  }

  async function loadGrid(lat, lng) {
    const pts = gridPoints(lat, lng);
    const url = `${FORECAST}?latitude=${pts.map((p) => p.lat.toFixed(2)).join(',')}&longitude=${pts.map((p) => p.lng.toFixed(2)).join(',')}` +
      '&hourly=temperature_2m,wind_speed_10m,wind_direction_10m,precipitation,cloud_cover' +
      '&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch&timezone=auto&forecast_days=2';
    const json = await fetchJSON(url);
    const list = Array.isArray(json) ? json : [json];
    grid12 = list.map((item, k) => ({lat: pts[k].lat, lng: pts[k].lng, hourly: item.hourly}));
    times = list[0].hourly.time;
    startIdx = currentIndex(times);
  }

  async function loadCurrent(lat, lng) {
    const url = `${FORECAST}?latitude=${lat.toFixed(2)}&longitude=${lng.toFixed(2)}` +
      '&current=temperature_2m,apparent_temperature' +
      '&daily=temperature_2m_max,temperature_2m_min' +
      '&temperature_unit=fahrenheit&timezone=auto&forecast_days=1';
    const json = await fetchJSON(url);
    now.textContent = `${Math.round(json.current.temperature_2m)}°`;
    feels.textContent = `Feels like ${Math.round(json.current.apparent_temperature)}°`;
    hilo.textContent = `H:${Math.round(json.daily.temperature_2m_max[0])}°  L:${Math.round(json.daily.temperature_2m_min[0])}°`;
  }

  async function loadRadar() {
    const index = await fetchJSON(RADAR_INDEX);
    radarHost = index.host || '';
    radarPast = (index.radar?.past ?? []).slice(-6); // about the last hour, 10 minutes apart
  }

  // Fetches everything as soon as the app opens. Asks for the position once.
  function start() {
    if (!navigator.geolocation) {
      status.textContent = 'this browser cannot give a position';
      return;
    }
    status.textContent = 'finding you…';
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        share.hidden = true;
        center = {lat: pos.coords.latitude, lng: pos.coords.longitude};
        status.textContent = 'loading';
        try {
          await Promise.all([loadCurrent(center.lat, center.lng), loadGrid(center.lat, center.lng), loadRadar()]);
          status.textContent = 'your location';
          paintConditions();
          for (const kind of ['rain', 'wind', 'temp']) fillTile(kind);
        } catch (err) {
          status.textContent = `weather: ${err.message}`;
        }
      },
      () => {
        status.textContent = 'share your location to see the weather here';
        share.hidden = false;
      },
      {enableHighAccuracy: false, timeout: 15000, maximumAge: 600000},
    );
  }
  share.addEventListener('click', start);

  return {start, onGlobe};
}
