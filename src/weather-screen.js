// The default screen: weather for where you are. Current conditions, then square tiles:
// a 12-hour rain map (RainViewer radar over satellite imagery), wind, and the next 12 hours of temperature.
// Open-Meteo gives the numbers (no key). The position is asked for once, when the app opens, and used only for these requests.
import {fetchJSON} from './feed.js?v=29';

const FORECAST = 'https://api.open-meteo.com/v1/forecast';
const RADAR_INDEX = 'https://api.rainviewer.com/public/weather-maps.json';
const EOX_TILES = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/{z}/{y}/{x}.jpg';
const EOX_ATTRIBUTION = 'Sentinel-2 cloudless by EOX (CC BY 4.0)';
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function tile(title, big, sub) {
  const t = el('div', 'wx-tile');
  t.append(el('div', 'wx-tile-title', title));
  if (big) t.append(el('div', 'wx-tile-big', big));
  if (sub) t.append(el('div', 'wx-tile-sub', sub));
  return t;
}

export function createWeatherScreen(root, {onGlobe}) {
  root.replaceChildren();
  const head = el('div', 'wx-head');
  const status = el('div', 'wx-status', 'waiting for your location');
  const now = el('div', 'wx-now');
  const feels = el('div', 'wx-feels');
  const hilo = el('div', 'wx-hilo');
  const share = el('button', 'wx-share', 'Share location');
  share.type = 'button';
  share.hidden = true;
  head.append(status, now, feels, hilo, share);

  const grid = el('div', 'wx-grid');
  const rainTile = el('div', 'wx-tile wx-rain');
  const rainMap = el('div', 'wx-map');
  const rainCaption = el('div', 'wx-caption', 'Rain, last radar frame');
  rainTile.append(el('div', 'wx-tile-title', 'Precipitation'), rainMap, rainCaption);
  const windTile = tile('Wind', '', '');
  const tempTile = el('div', 'wx-tile wx-temps');
  tempTile.append(el('div', 'wx-tile-title', 'Temperature, next 12 hours'));
  grid.append(rainTile, windTile, tempTile);

  const reports = el('div', 'wx-reports', 'Weather reports: coming in the next step.');
  const globeBtn = el('button', 'wx-globe', 'Globe ▸');
  globeBtn.type = 'button';
  globeBtn.addEventListener('click', () => onGlobe());

  root.append(head, grid, reports, globeBtn);

  let map = null;
  let radarLayer = null;

  function ensureMap() {
    if (map || !window.L) return;
    map = window.L.map(rainMap, {attributionControl: false, zoomControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false, touchZoom: false});
    window.L.tileLayer(EOX_TILES, {maxZoom: 12, attribution: EOX_ATTRIBUTION}).addTo(map);
  }

  async function loadRadar(lat, lng) {
    ensureMap();
    if (!map) return;
    map.setView([lat, lng], 6, {animate: false});
    const index = await fetchJSON(RADAR_INDEX);
    const frame = index.radar?.past?.at(-1);
    if (!frame || !index.host) return;
    if (radarLayer) map.removeLayer(radarLayer);
    radarLayer = window.L.tileLayer(`${index.host}${frame.path}/256/{z}/{x}/{y}/2/1_1.png`, {maxZoom: 12, maxNativeZoom: 7, opacity: 0.7}).addTo(map);
    setTimeout(() => map?.invalidateSize(), 0);
  }

  async function loadForecast(lat, lng) {
    const url = `${FORECAST}?latitude=${lat.toFixed(2)}&longitude=${lng.toFixed(2)}` +
      '&current=temperature_2m,apparent_temperature,wind_speed_10m,wind_direction_10m' +
      '&hourly=temperature_2m' +
      '&daily=temperature_2m_max,temperature_2m_min' +
      '&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=auto&forecast_days=1';
    const json = await fetchJSON(url);
    const c = json.current;
    now.textContent = `${Math.round(c.temperature_2m)}°`;
    feels.textContent = `Feels like ${Math.round(c.apparent_temperature)}°`;
    const d = json.daily;
    hilo.textContent = `H:${Math.round(d.temperature_2m_max[0])}°  L:${Math.round(d.temperature_2m_min[0])}°`;
    const dir = COMPASS[Math.round(c.wind_direction_10m / 45) % 8];
    windTile.replaceChildren(
      el('div', 'wx-tile-title', 'Wind'),
      el('div', 'wx-tile-big', `${Math.round(c.wind_speed_10m)} mph`),
      el('div', 'wx-tile-sub', `from ${dir}`),
    );
    // Next 12 hours from now: the hourly list starts at midnight, so find the current hour.
    const hour = new Date(json.current.time ?? Date.now()).getHours();
    const temps = json.hourly.temperature_2m.slice(hour, hour + 12);
    const max = Math.max(...temps);
    const min = Math.min(...temps);
    const bars = el('div', 'wx-bars');
    for (const t of temps) {
      const bar = el('div', 'wx-bar');
      const span = max - min || 1;
      bar.style.height = `${12 + ((t - min) / span) * 60}px`;
      bar.title = `${Math.round(t)}°`;
      bars.append(bar);
    }
    tempTile.querySelectorAll('.wx-bars').forEach((n) => n.remove());
    tempTile.append(bars);
    status.textContent = 'your location';
  }

  // Asks for the position once; the screen shows a button to ask again if it was refused.
  function start() {
    if (!navigator.geolocation) {
      status.textContent = 'this browser cannot give a position';
      return;
    }
    status.textContent = 'finding you…';
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        share.hidden = true;
        const {latitude: lat, longitude: lng} = pos.coords;
        try {
          await loadForecast(lat, lng);
          await loadRadar(lat, lng);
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

  return {start};
}
