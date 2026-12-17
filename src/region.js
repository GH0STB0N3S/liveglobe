// Forecast for the middle of the view, from Open-Meteo (no API key).
import {fetchJSON} from './feed.js?v=7';

const FORECAST = 'https://api.open-meteo.com/v1/forecast';

export function createRegion(container) {
  let timer = null;
  let lastKey = '';
  let token = 0;

  function show(text) {
    container.hidden = false;
    container.textContent = text;
  }

  async function load(lat, lng, myToken) {
    const url = `${FORECAST}?latitude=${lat.toFixed(2)}&longitude=${lng.toFixed(2)}` +
      '&current=temperature_2m,precipitation,wind_speed_10m,weather_code' +
      '&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch';
    try {
      const json = await fetchJSON(url);
      if (myToken !== token) return;
      const c = json.current;
      show(`${lat.toFixed(1)}, ${lng.toFixed(1)}  ·  ${Math.round(c.temperature_2m)}°F  ·  wind ${Math.round(c.wind_speed_10m)} mph  ·  precip ${c.precipitation} in`);
    } catch (err) {
      if (myToken === token) show(`forecast: ${err.message}`);
    }
  }

  return {
    // Called as the view moves; waits for the view to settle before asking.
    update(lat, lng) {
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
      container.hidden = true;
    },
  };
}
