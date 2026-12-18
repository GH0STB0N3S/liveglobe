// The default screen: a Weather / News switch at the top.
// Weather order: conditions strip, precipitation map, wind panel, temperature map, then local news.
// Each tile shows the live hour; tapping a map or wind tile opens it full screen with a 12-hour scrubber.
// Data is fetched when the app opens: Open-Meteo (no key) for the numbers on a grid around you,
// RainViewer (no key) for the radar frames. Local news is fetched when you press its button.
// Your position is used only for these requests and is not saved.
import {fetchJSON} from './feed.js?v=87';
import {savedNewsKey, saveNewsKey, newsdataUrl, newsdataStories} from './newsdata-news.js?v=104';
import {clusterStories, localQuery, gdeltUrl, NATIONAL, placeFromAddress, nominatimUrl} from './news.js?v=87';
import {createPlaneRadar} from './plane-radar.js?v=90';
import {createSatRadar} from './sat-radar.js?v=91';
import {startLavaLamp} from './lava-lamp.js?v=88';
import {minutesOf, clockLabel, sunFraction, skyState, skyPhrase} from './sun-math.js?v=87';

const FORECAST = 'https://api.open-meteo.com/v1/forecast';
const RADAR_INDEX = 'https://api.rainviewer.com/public/weather-maps.json';
const EOX_TILES = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/g/{z}/{y}/{x}.jpg';
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const US_BOUNDS = [[24, -125], [50, -66]]; // the rain tile fits the whole lower 48
const GRID_STEP = 0.75; // degrees between grid points
const GRID_HALF = 2; // 5 x 5 grid, about 230 miles across
const CENTER = (2 * GRID_HALF + 1) * GRID_HALF + GRID_HALF; // index of the grid point at your position
const HOURS = 12;
const COND_HOURS = 5; // Now plus the next four hours
const NATIONAL_MAX_AGE = 15 * 60 * 1000; // national news is reused for 15 minutes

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

// Newspaper: one scrolling page. Each picture links to its article; stories without a picture use the headline as the link.
function renderNewspaper(host, stories, emptyText) {
  host.replaceChildren();
  if (!stories.length) {
    host.append(el('div', 'wx-story-meta', emptyText));
    return;
  }
  host.append(el('div', 'wx-news-mast', 'Top news'), el('div', 'wx-news-rule'));
  const first = stories[0].seen;
  if (first) host.append(el('div', 'wx-news-dateline', `${first.slice(0, 4)}-${first.slice(4, 6)}-${first.slice(6, 8)}`));
  for (const s of stories) {
    const item = el('article', 'wx-paper-item');
    const link = el('a', 'wx-paper-link');
    link.href = s.url || '#';
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    if (s.image) {
      const pic = el('img', 'wx-news-pic');
      pic.src = s.image;
      pic.alt = '';
      pic.loading = 'lazy';
      pic.referrerPolicy = 'no-referrer';
      pic.addEventListener('error', () => pic.remove());
      link.append(pic);
      item.append(link, el('div', 'wx-news-head', s.title));
    } else {
      link.append(el('div', 'wx-news-head', s.title));
      item.append(link);
    }
    item.append(el('div', 'wx-story-meta', `${s.outlets} outlet${s.outlets === 1 ? '' : 's'} · ${s.domains[0] || ''}`));
    if (s.text) item.append(el('div', 'wx-story-text', s.text));
    host.append(item);
  }
}

// Story boxes: one box per story, the headline as its one-sentence summary. Tapping one calls onOpen.
function renderStories(host, stories, emptyText, onOpen) {
  host.replaceChildren();
  if (!stories.length) {
    host.append(el('div', 'wx-story-meta', emptyText));
    return;
  }
  for (const s of stories) {
    const box = el('button', 'wx-story');
    box.type = 'button';
    box.append(el('div', 'wx-story-title', s.title), el('div', 'wx-story-meta', `${s.outlets} outlet${s.outlets === 1 ? '' : 's'} · tap for more`));
    box.addEventListener('click', () => onOpen(s));
    host.append(box);
  }
}

export function createWeatherScreen(root, {onGlobe}) {
  root.replaceChildren();

  // Switch: Weather on the left, News on the right, a line between them.
  const tabs = el('div', 'wx-tabs');
  tabs.setAttribute('role', 'tablist');
  const tabWeather = el('button', 'wx-tab', 'Dashboard');
  const tabNews = el('button', 'wx-tab', 'News');
  for (const b of [tabWeather, tabNews]) {
    b.type = 'button';
    b.setAttribute('role', 'tab');
  }
  tabs.append(tabWeather, tabNews);

  const weatherPane = el('div', 'wx-pane');
  const newsPane = el('div', 'wx-pane');
  newsPane.hidden = true;

  // Top card: location and temperature on the left, feels-like and high/low on the right,
  // then the sunrise-to-sunset bar with the sun's place, sunrise and sunset times, and one sky sentence.
  const lava = el('canvas', 'wx-lava');
  lava.setAttribute('aria-hidden', 'true');
  const status = el('div', 'wx-status', 'waiting for your location');
  const now = el('div', 'wx-now');
  const feels = el('div', 'wx-feels');
  const hilo = el('div', 'wx-hilo');
  const headTop = el('div', 'wx-head-top');
  headTop.append(el('div', 'wx-head-left', undefined), el('div', 'wx-head-right', undefined));
  headTop.firstChild.append(status, now);
  headTop.lastChild.append(feels, hilo);
  const sunNow = el('div', 'wx-sun-now');
  const sunBar = el('div', 'wx-sun-bar');
  const sunDone = el('div', 'wx-sun-done');
  const sunDot = el('div', 'wx-sun-dot');
  sunBar.append(sunDone, sunDot);
  const sunTimes = el('div', 'wx-sun-times');
  const sunRise = el('span', 'wx-sun-rise');
  const sunSet = el('span', 'wx-sun-set');
  sunTimes.append(sunRise, sunSet);
  const sky = el('div', 'wx-sky');
  const share = el('button', 'wx-share', 'Share location');
  share.type = 'button';
  share.hidden = true;
  const head = el('div', 'wx-head');
  head.append(headTop, sunNow, sunBar, sunTimes, sky, share);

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

  // Local news box, at the bottom of the weather pane
  const localBox = el('div', 'wx-local');
  const localStatus = el('div', 'wx-local-status', 'local news loads when your location is allowed');
  const localList = el('div', 'wx-stories');
  localBox.append(el('div', 'wx-tile-title', 'Local news'), localStatus, localList);

  const planeBox = el('div', 'wx-tile wx-planes');
  const planeRadar = createPlaneRadar(planeBox);
  const satBox = el('div', 'wx-tile wx-planes wx-sats');
  const satRadar = createSatRadar(satBox);
  const grid = el('div', 'wx-grid');
  grid.append(
    condTile,
    planeBox,
    makeTile('rain', 'Precipitation', 'wx-rain'),
    makeTile('wind', 'Wind', 'wx-wind'),
    satBox,
  );
  weatherPane.append(head, grid);

  // National news pane
  const natStatus = el('div', 'wx-local-status', 'most covered stories, last 24 hours');
  const natList = el('div', 'wx-stories');
  // News key: typed once, saved on this phone only.
  const keyRow = el('div', 'wx-key-row');
  const keyInput = document.createElement('input');
  keyInput.type = 'password';
  keyInput.className = 'wx-key-input';
  keyInput.placeholder = 'NewsData key';
  keyInput.autocomplete = 'off';
  const keySave = el('button', 'wx-key-save', 'Save key');
  keySave.type = 'button';
  keySave.addEventListener('click', () => {
    if (!keyInput.value.trim()) return;
    saveNewsKey(keyInput.value);
    keyInput.value = '';
    keyRow.hidden = true;
    loadNational(true);
  });
  keyRow.append(keyInput, keySave);
  keyRow.hidden = true; // the key box is hidden; the saved key still feeds the news
  newsPane.append(keyRow, el('div', 'wx-tile-title', 'Top news, worldwide'), natStatus, natList);

  root.prepend(lava); // one lava lamp behind every tile, under the glass
  root.append(tabs, weatherPane, newsPane);
  startLavaLamp(lava);
  setInterval(paintSun, 60 * 1000); // keeps the "now" marker and time current

  // Data kept after it loads.
  let grid12 = null; // array of grid points: {lat, lng, hourly}
  let sun = null; // {rise, set}: minutes after midnight, at your position today
  let times = [];
  let startIdx = 0;
  let radarHost = '';
  let radarPast = [];
  let center = null;

  function selectTab(which) {
    const weather = which === 'weather';
    tabWeather.setAttribute('aria-selected', String(weather));
    tabNews.setAttribute('aria-selected', String(!weather));
    weatherPane.hidden = !weather;
    newsPane.hidden = weather;
    if (!weather) loadNational(false);
  }
  tabWeather.addEventListener('click', () => selectTab('weather'));
  tabNews.addEventListener('click', () => selectTab('news'));
  selectTab('weather');

  function gridPoints(lat, lng) {
    const pts = [];
    for (let i = -GRID_HALF; i <= GRID_HALF; i++) {
      for (let j = -GRID_HALF; j <= GRID_HALF; j++) pts.push({lat: lat + i * GRID_STEP, lng: lng + j * GRID_STEP});
    }
    return pts;
  }

  // Your spot on a Leaflet map: a marker at your coordinates, so it stays put on the map when the map is dragged.
  function addYouMarker(mapObj) {
    if (!window.L || !mapObj) return;
    const icon = window.L.divIcon({
      className: 'wx-you-wrap',
      html: '<div class="wx-cross" style="position:relative;left:0;top:0;margin:0"></div>',
      iconSize: [22, 22], iconAnchor: [11, 11],
    });
    window.L.marker([center.lat, center.lng], {icon, interactive: false, keyboard: false}).addTo(mapObj);
  }

  function makeMap(container, interactive) {
    if (!window.L) return null;
    const m = window.L.map(container, {
      attributionControl: false, zoomControl: interactive, dragging: interactive, scrollWheelZoom: interactive,
      doubleClickZoom: false, boxZoom: false, keyboard: false, touchZoom: interactive,
    });
    window.L.tileLayer(EOX_TILES, {maxZoom: 12, className: 'wx-base-tiles'}).addTo(m); // satellite base, shown in black and white
    return m;
  }

  // Wind panel: the map underneath, flowing streaks over it in the direction the wind blows, and a pin at your position.
  // The map is made once per panel; only the streaks and pin are redrawn when you scrub.
  function windPanel(host, i, interactive = false) {
    if (!host._wx) {
      host.replaceChildren();
      const mapDiv = el('div', 'wx-wind-map');
      const overlay = el('div', 'wx-wind-overlay');
      host.append(mapDiv, overlay);
      const mapObj = makeMap(mapDiv, interactive);
      if (mapObj) {
        mapObj.setView([center.lat, center.lng], 7, {animate: false});
        mapObj.invalidateSize();
      }
      host._wx = {overlay};
    }
    const overlay = host._wx.overlay;
    overlay.replaceChildren();
    if (!grid12) return;
    const h = grid12[CENTER].hourly;
    const k = startIdx + i;
    const s = h.wind_speed_10m[k];
    const d = h.wind_direction_10m[k];
    overlay.style.setProperty('--flow', `${Math.round(d + 180)}deg`);
    const streaks = el('div', 'wx-streaks');
    const pin = el('div', 'wx-pin');
    pin.append(el('div', 'wx-pin-dir', COMPASS[Math.round(d / 45) % 8]), el('div', 'wx-pin-speed', String(Math.round(s))), el('div', 'wx-pin-unit', 'MPH'));
    overlay.append(streaks, pin, el('div', 'wx-wind-legend', `Wind (mph), from ${COMPASS[Math.round(d / 45) % 8]}`));
  }

  // Temperature caption: the range across the grid right now (or at the scrubbed hour).
  function tempRange(i) {
    if (!grid12) return '';
    const k = startIdx + i;
    const vals = grid12.map((p) => p.hourly.temperature_2m[k]);
    return `${Math.round(Math.min(...vals))}° to ${Math.round(Math.max(...vals))}° across the grid`;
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
        // A labelled number at each grid point, so the value is readable without a tap or hover.
        const t = h.temperature_2m[k];
        const icon = window.L.divIcon({className: 'wx-tlabel-wrap', html: `<div class="wx-tlabel" style="background:${tempColour(t)}">${Math.round(t)}°</div>`, iconSize: [46, 22], iconAnchor: [23, 11]});
        group.addLayer(window.L.marker([p.lat, p.lng], {icon, interactive: false}));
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
      // Diagnostic: the caption reports the forecast grid size and the wind overlay's drawn size.
      const ov = t.map.querySelector('.wx-wind-overlay');
      const box = ov ? ov.getBoundingClientRect() : null;
      t.caption.textContent = `wind: ${grid12 ? grid12.length : 0} grid points, ${ov ? ov.childElementCount : 0} parts, box ${box ? Math.round(box.width) : 0}x${box ? Math.round(box.height) : 0}`;
      return;
    }
    if (!t.mapObj) {
      t.mapObj = makeMap(t.map, false);
      if (!t.mapObj) return;
      addYouMarker(t.mapObj); // marks your position on the map, so it moves with the map when you drag
      t.group = window.L.layerGroup().addTo(t.mapObj);
    }
    t.mapObj.invalidateSize();
    if (kind === 'rain') {
      t.mapObj.fitBounds(US_BOUNDS, {animate: false});
    } else {
      t.mapObj.setView([center.lat, center.lng], 7, {animate: false});
    }
    if (kind === 'rain') {
      drawRadarFrame(t);
    } else {
      paint(t.group, kind, 0);
      t.caption.textContent = `${tempRange(0)}. Each number is °F at one point. Tap for 12 hours.`;
    }
  }

  // Rain tile: the last hour of radar frames, looping.
  function drawRadarFrame(t) {
    // Diagnostic: the caption reports the frame count and how the newest frame's tiles load.
    if (!radarPast.length) {
      t.caption.textContent = 'radar: 0 frames from the index';
      return;
    }
    t.radarLayers = t.radarLayers || [];
    for (const l of t.radarLayers) t.mapObj.removeLayer(l);
    t.radarLayers = radarPast.map((f) => window.L.tileLayer(`${radarHost}${f.path}/256/{z}/{x}/{y}/2/1_1.png`, {maxZoom: 12, maxNativeZoom: 7, opacity: 0}).addTo(t.mapObj));
    let loaded = 0;
    let failed = 0;
    const report = () => {
      t.caption.textContent = `radar: ${radarPast.length} frames, tiles loaded ${loaded}, failed ${failed}`;
    };
    const newest = t.radarLayers[t.radarLayers.length - 1];
    newest.on('tileload', () => { loaded += 1; report(); });
    newest.on('tileerror', () => { failed += 1; report(); });
    report();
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
      windPanel(mapEl, 0, true);
      scrub.addEventListener('input', () => {
        const i = Number(scrub.value);
        windPanel(mapEl, i, true);
        label.textContent = hourLabel(times[startIdx + i], i);
      });
      full = {wrap, map: null};
      return;
    }

    const m = makeMap(mapEl, true);
    addYouMarker(m); // marks your position on the map, so it moves with the map when you drag
    const group = window.L.layerGroup().addTo(m);
    m.invalidateSize();
    if (kind === 'rain') m.fitBounds(US_BOUNDS, {animate: false}); // same framing as the dashboard tile
    else m.setView([center.lat, center.lng], 6, {animate: false});
    paint(group, kind, 0);
    // The rain view also runs the radar loop, the same layer the dashboard tile shows.
    const radar = kind === 'rain' ? {mapObj: m, caption: el('div')} : null;
    if (radar) drawRadarFrame(radar);
    if (kind === 'temp') cap.textContent = `${tempRange(0)}. Each number is °F at one point, about 230 miles across.`;
    scrub.addEventListener('input', () => {
      const i = Number(scrub.value);
      paint(group, kind, i);
      label.textContent = hourLabel(times[startIdx + i], i);
      if (kind === 'temp') cap.textContent = `${tempRange(i)}. Each number is °F at one point, about 230 miles across.`;
    });
    full = {wrap, map: m, radar};
  }
  function closeFull() {
    if (!full) return;
    if (full.radar) clearInterval(full.radar.loop);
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
      '&daily=temperature_2m_max,temperature_2m_min,sunrise,sunset' +
      '&temperature_unit=fahrenheit&timezone=auto&forecast_days=1';
    const json = await fetchJSON(url);
    now.textContent = `${Math.round(json.current.temperature_2m)}°`;
    feels.textContent = `Feels like ${Math.round(json.current.apparent_temperature)}°`;
    hilo.textContent = `H:${Math.round(json.daily.temperature_2m_max[0])}°  L:${Math.round(json.daily.temperature_2m_min[0])}°`;
    sun = {rise: minutesOf(json.daily.sunrise[0]), set: minutesOf(json.daily.sunset[0])};
    paintSun();
  }

  // Sun bar: where the sun is between sunrise and sunset right now, with both times.
  function paintSun() {
    if (!sun) return;
    const d = new Date();
    const nowMin = d.getHours() * 60 + d.getMinutes();
    const f = sunFraction(nowMin, sun.rise, sun.set);
    sunDone.style.width = `${f * 100}%`;
    sunDot.style.left = `${f * 100}%`;
    sunNow.style.left = `${f * 100}%`;
    // Near the ends the label slides inside the card instead of running past its edge.
    sunNow.style.transform = f < 0.2 ? 'none' : f > 0.8 ? 'translateX(-100%)' : 'translateX(-50%)';
    sunNow.textContent = `now ${clockLabel(nowMin)}`;
    sunRise.textContent = `sunrise ${clockLabel(sun.rise)}`;
    sunSet.textContent = `sunset ${clockLabel(sun.set)}`;
  }

  // Sky sentence for the next twelve hours, at your position.
  function paintSky() {
    if (!grid12) return;
    const h = grid12[CENTER].hourly;
    const states = [];
    for (let i = 0; i < HOURS && startIdx + i < times.length; i++) {
      const k = startIdx + i;
      states.push(skyState(h.precipitation[k], h.cloud_cover[k]));
    }
    sky.textContent = skyPhrase(states, (i) => hourLabel(times[startIdx + i], i));
  }

  async function loadRadar() {
    const index = await fetchJSON(RADAR_INDEX);
    radarHost = index.host || '';
    radarPast = (index.radar?.past ?? []).slice(-6); // about the last hour, 10 minutes apart
  }

  // Refresh timer: news is fetched at most once an hour. The timer lives in memory only (nothing is saved).
  // It is checked when the page loads and each time the weather screen is shown again.
  const NEWS_EVERY = 60 * 60 * 1000;
  let localAt = 0;
  let localBusy = false;

  function openStory(story) {
    closeFull();
    const wrap = el('div', 'wx-full');
    const close = el('button', 'wx-full-close wx-story-back', 'Back');
    close.type = 'button';
    close.addEventListener('click', closeFull);
    const body = el('div', 'wx-story-full wx-news');
    const when = story.seen ? `${story.seen.slice(0, 4)}-${story.seen.slice(4, 6)}-${story.seen.slice(6, 8)}` : '';
    body.append(
      el('div', 'wx-news-mast', 'Top news'),
      el('div', 'wx-news-rule'),
      el('div', 'wx-news-dateline', when || 'Recent'),
      el('div', 'wx-story-full-head wx-news-head', story.title),
      el('div', 'wx-story-meta', `${story.outlets} outlet${story.outlets === 1 ? '' : 's'}`),
      el('div', 'wx-story-meta', `Covered by: ${story.domains.join(', ')}`),
    );
    if (story.image) {
      const pic = el('img', 'wx-news-pic');
      pic.src = story.image;
      pic.alt = '';
      pic.loading = 'lazy';
      pic.referrerPolicy = 'no-referrer';
      pic.addEventListener('error', () => pic.remove());
      body.insertBefore(pic, body.children[4] || null); // after the headline (mast, rule, dateline, headline)
    }
    if (story.text) body.append(el('div', 'wx-story-text', story.text));
    const link = el('a', 'wx-story-link', `Read at ${story.domains[0] || 'the source'} ↗`);
    link.href = story.url || '#';
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    body.append(link, el('div', 'wx-full-cap', 'Photo, summary and link come from NewsData.io. Full articles open on the source site.'));
    wrap.append(body, close);
    document.body.append(wrap);
    full = {wrap, map: null};
  }

  // Local news: uses the position already found at start, so it does not ask again.
  async function refreshLocal(force = false) {
    return; // local news is off: only world news is shown
    if (!center || localBusy) return;
    if (!force && localAt && Date.now() - localAt < NEWS_EVERY) return;
    localBusy = true;
    localStatus.textContent = 'finding where you are…';
    try {
      const json = await fetchJSON(nominatimUrl(center.lat, center.lng));
      const place = placeFromAddress(json.address);
      const q = localQuery(place);
      if (!q) throw new Error('could not name your place');
      localStatus.textContent = `stories for ${place.label}, last 3 days`;
      const news = await fetchJSON(gdeltUrl(q, 3));
      renderStories(localList, clusterStories(news.articles, {limit: 3}), 'No matching stories in the last 3 days.', openStory);
      localAt = Date.now();
    } catch (err) {
      localStatus.textContent = `local news: ${err.message}`;
    } finally {
      localBusy = false;
    }
  }

  // National news: most covered stories in the last day, at most once an hour.
  let nationalAt = 0;
  // The news feed answers a too-fast request with plain text, not JSON. So: one request at a time,
  // and one retry after a pause if it says to slow down. Any other failure shows the real reply.
  let natBusy = false;
  async function gdeltJSON(url) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const res = await fetch(url, {headers: {Accept: 'application/json'}, signal: AbortSignal.timeout(20000)});
      const text = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      try {
        return JSON.parse(text);
      } catch {
        if (attempt === 0 && /limit|too many|once every|5 seconds/i.test(text)) {
          natStatus.textContent = 'news feed asked us to wait, retrying…';
          await new Promise((r) => setTimeout(r, 6000));
          continue;
        }
        throw new Error(`feed said: ${text.slice(0, 90).trim()}`);
      }
    }
    throw new Error('feed kept refusing');
  }
  async function loadNational(force = false) {
    if (natBusy) return;
    if (!force && nationalAt && Date.now() - nationalAt < NEWS_EVERY) return;
    natBusy = true;
    natStatus.textContent = 'loading…';
    try {
      const key = savedNewsKey();
      if (!key) {
        natStatus.textContent = 'paste your NewsData key above';
        return;
      }
      const json = await fetchJSON(newsdataUrl(key));
      renderNewspaper(natList, newsdataStories(json), 'No stories found.');
      natStatus.textContent = '';
      nationalAt = Date.now();
    } catch (err) {
      natStatus.textContent = `news: ${err.message}`;
    } finally {
      natBusy = false;
    }
  }

  // Coming back to the page checks the timer again.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && center) {
      refreshLocal(false);
      if (!newsPane.hidden) loadNational(false);
    }
  });

  // Fetches everything as soon as the app opens. Asks for the position once.
  function start() {
    loadNational(false); // world news needs no position, so it loads as the app opens and the News tab is ready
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
        planeRadar.setCentre(center);
        planeRadar.load(); // one lookup when location is allowed; the refresh icon asks again
        satRadar.setCentre(center);
        satRadar.load();
        try {
          await Promise.all([loadCurrent(center.lat, center.lng), loadGrid(center.lat, center.lng), loadRadar()]);
          status.textContent = 'your location';
          paintConditions();
          paintSky();
          for (const kind of ['rain', 'wind']) fillTile(kind);
          refreshLocal(false);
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
