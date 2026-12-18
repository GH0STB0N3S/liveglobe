// Weather panel for the middle of the view, from Open-Meteo (no API key).
// More rows appear as you zoom in (detail 1).
import {fetchJSON} from './feed.js?v=87';

const FORECAST = 'https://api.open-meteo.com/v1/forecast';

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

function condition(code) {
  if (code === 0) return 'clear';
  if (code <= 3) return 'cloud';
  if (code === 45 || code === 48) return 'fog';
  if (code >= 51 && code <= 67) return 'rain';
  if (code >= 71 && code <= 77) return 'snow';
  if (code >= 80 && code <= 82) return 'showers';
  if (code >= 95) return 'storm';
  return 'mixed';
}

export function createRegion(container) {
  let timer = null;
  let lastKey = '';
  let token = 0;
  let lastCurrent = null;
  let lastPlace = '';
  let lastShown = '';
  let hiddenNow = false;

  function render(detail) {
    if (!lastCurrent) return;
    const c = lastCurrent;
    const rows = [
      `LAT ${c.lat.toFixed(2)}  LON ${c.lng.toFixed(2)}`,
      `TEMP ${Math.round(c.temperature_2m)}°F`,
      `PRECIP ${c.precipitation} in`,
      `WIND ${Math.round(c.wind_speed_10m)} mph ${COMPASS[Math.round(c.wind_direction_10m / 45) % 8]}`,
    ];
    if (detail >= 1) {
      rows.push(`HUMIDITY ${c.relative_humidity_2m}%`, `CONDITION ${condition(c.weather_code).toUpperCase()}`);
    }
    container.replaceChildren(...rows.map((text) => {
      const line = document.createElement('div');
      line.textContent = text;
      return line;
    }));
  }

  async function load(lat, lng, myToken) {
    const url = `${FORECAST}?latitude=${lat.toFixed(2)}&longitude=${lng.toFixed(2)}` +
      '&current=temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m,wind_direction_10m,weather_code' +
      '&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch';
    try {
      const json = await fetchJSON(url);
      if (myToken !== token) return;
      lastCurrent = {...json.current, lat, lng};
      render(lastDetail);
    } catch (err) {
      if (myToken === token) {
        container.textContent = `forecast: ${err.message}`;
      }
    }
  }

  let lastDetail = 0;

  return {
    // detail 0 = basic rows, 1 = all rows (used when zoomed in).
    update(lat, lng, detail = 0) {
      // Zoom and pan send many events a second: only touch the DOM when the shown position or detail changes.
      const shown = `${lat.toFixed(2)},${lng.toFixed(2)},${detail}`;
      if (shown === lastShown) return;
      lastShown = shown;
      hiddenNow = false;
      lastDetail = detail;
      if (lastCurrent) render(detail);
      clearTimeout(timer);
      timer = setTimeout(() => {
        const key = `${lat.toFixed(1)},${lng.toFixed(1)}`;
        if (key === lastKey) return;
        lastKey = key;
        token += 1;
        load(lat, lng, token);
      }, 1200);
    },
    hide() {
      if (hiddenNow) return; // called on every zoom event while zoomed out: write once
      hiddenNow = true;
      lastShown = '';
      container.textContent = 'zoom in to load weather';
    },
  };
}
