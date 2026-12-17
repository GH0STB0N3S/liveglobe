// Plane radar box on the weather page: aircraft within about 25 miles of the user.
// One lookup when location is allowed; the small refresh icon asks again. Nothing else is polled.
import {fetchJSON} from './feed.js?v=47';
import {radarPoint} from './radar-math.js?v=47';

const RADIUS_NM = 22; // about 25 miles
const RADIUS_KM = RADIUS_NM * 1.852;
const API = 'https://api.adsb.lol/v2';

export function createPlaneRadar(host) {
  let centre = null;
  const head = document.createElement('div');
  head.className = 'wx-planes-head';
  const title = document.createElement('div');
  title.className = 'wx-tile-title';
  title.textContent = 'Planes within 25 miles';
  const refresh = document.createElement('button');
  refresh.type = 'button';
  refresh.className = 'wx-refresh';
  refresh.setAttribute('aria-label', 'Refresh planes');
  const icon = document.createElement('i');
  icon.className = 'ti ti-refresh';
  icon.setAttribute('aria-hidden', 'true');
  refresh.append(icon);
  head.append(title, refresh);
  const canvas = document.createElement('canvas');
  canvas.className = 'wx-radar';
  const status = document.createElement('div');
  status.className = 'wx-caption';
  status.textContent = 'planes load when your location is allowed';
  host.append(head, canvas, status);

  function draw(list) {
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const cx = w / 2;
    const cy = h / 2;
    const r = Math.min(w, h) / 2 - 6;
    ctx.strokeStyle = 'rgba(238, 230, 214, 0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - r, cy); ctx.lineTo(cx + r, cy);
    ctx.moveTo(cx, cy - r); ctx.lineTo(cx, cy + r);
    ctx.stroke();
    ctx.fillStyle = '#eee6d6';
    for (const a of list) {
      const p = radarPoint(a.lat, a.lng, centre, RADIUS_KM);
      if (!p) continue;
      ctx.fillRect(cx + p.x * r - 1.5, cy + p.y * r - 1.5, 3, 3);
    }
    // Crosshair on the user's position, at the centre of the box.
    ctx.strokeStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(cx - 8, cy); ctx.lineTo(cx + 8, cy);
    ctx.moveTo(cx, cy - 8); ctx.lineTo(cx, cy + 8);
    ctx.stroke();
  }

  async function load() {
    if (!centre) return;
    refresh.disabled = true;
    status.textContent = 'loading planes…';
    try {
      // Rounded to about 100 m, same as the place lookup. The position is sent for this request only.
      const url = `${API}/lat/${centre.lat.toFixed(3)}/lon/${centre.lng.toFixed(3)}/dist/${RADIUS_NM}`;
      const json = await fetchJSON(url);
      const list = (json.aircraft ?? json.ac ?? [])
        .filter((a) => Number.isFinite(a.lat) && Number.isFinite(a.lon))
        .map((a) => ({lat: a.lat, lng: a.lon}));
      draw(list);
      const inside = list.filter((a) => radarPoint(a.lat, a.lng, centre, RADIUS_KM)).length;
      status.textContent = `${inside} aircraft in range · updated ${new Date().toLocaleTimeString([], {hour: '2-digit', minute: '2-digit', second: '2-digit'})}`;
    } catch (err) {
      status.textContent = `planes: ${err.message}`;
    } finally {
      refresh.disabled = false;
    }
  }

  refresh.addEventListener('click', load);
  return {
    setCentre(c) { centre = c; },
    load,
  };
}
