// API keys entered once in the browser. They are stored only in this browser's
// localStorage, never in the repo. Every keyed layer reads from here.

const PREFIX = 'liveglobe.key.';

export const KEY_DEFS = [
  {id: 'cloudflare', label: 'Cloudflare API token (Radar outages)'},
  {id: 'carto', label: 'CARTO basemap key (street map past zoom 12)'},
];

export function getKey(id) {
  try {
    return localStorage.getItem(PREFIX + id) ?? '';
  } catch (err) {
    // Storage can be blocked (private mode, disabled cookies). Treat as no key.
    return '';
  }
}

export function setKey(id, value) {
  try {
    if (value) localStorage.setItem(PREFIX + id, value);
    else localStorage.removeItem(PREFIX + id);
    return true;
  } catch (err) {
    return false;
  }
}
