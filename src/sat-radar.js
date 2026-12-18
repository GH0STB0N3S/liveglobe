// Satellite radar box on the weather page: satellites whose ground position is within 100 miles of the user.
// Positions come from the same orbit sets as the globe layer, worked out on the phone, so your position is never sent.
// Tap a dot for details and a link to its Wikipedia page. When there is no picture, a category icon shows instead.
import {radarPoint} from './radar-math.js?v=88';
import {withinKm, wikiTitle, satCategory} from './sat-math.js?v=89';
import {loadRecords, positionsAt} from './layers/satellites.js?v=89';

const RANGE_MI = 100;
const RANGE_KM = RANGE_MI * 1.609344;
const RECOMPUTE_MS = 30_000;
const HIT_PX = 10;

export function createSatRadar(host) {
  let centre = null;
  let inRange = [];
  let timer = null;
  let selected = null;
  const photoCache = new Map();

  const head = document.createElement('div');
  head.className = 'wx-planes-head';
  const title = document.createElement('div');
  title.className = 'wx-tile-title';
  title.textContent = `Satellites within ${RANGE_MI} miles`;
  const refresh = document.createElement('button');
  refresh.type = 'button';
  refresh.className = 'wx-refresh';
  refresh.setAttribute('aria-label', 'Refresh satellites');
  const icon = document.createElement('i');
  icon.className = 'ti ti-refresh';
  icon.setAttribute('aria-hidden', 'true');
  refresh.append(icon);
  head.append(title, refresh);

  const canvas = document.createElement('canvas');
  canvas.className = 'wx-radar';
  const status = document.createElement('div');
  status.className = 'wx-caption';
  status.textContent = 'satellites load when your location is allowed';

  const info = document.createElement('div');
  info.className = 'wx-plane-info';
  info.hidden = true;
  const photo = document.createElement('div');
  photo.className = 'wx-plane-photo';
  const infoBody = document.createElement('div');
  const infoClose = document.createElement('button');
  infoClose.type = 'button';
  infoClose.className = 'wx-plane-close';
  infoClose.setAttribute('aria-label', 'Close satellite details');
  infoClose.textContent = '×';
  info.append(photo, infoBody, infoClose);

  const stage = document.createElement('div');
  stage.className = 'wx-radar-stage';
  stage.append(canvas, info);
  host.append(head, stage, status);

  function draw() {
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w === 0 || h === 0) return; // hidden: nothing to draw
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const cx = w / 2;
    const cy = h / 2;
    const r = Math.min(w, h) / 2 - 6;
    if (r <= 0) return;
    ctx.strokeStyle = 'rgba(238, 230, 214, 0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - r, cy); ctx.lineTo(cx + r, cy);
    ctx.moveTo(cx, cy - r); ctx.lineTo(cx, cy + r);
    ctx.stroke();
    ctx.fillStyle = '#9fd6ff';
    for (const s of inRange) {
      const rp = radarPoint(s.lat, s.lng, centre, RANGE_KM);
      s.dot = rp ? {x: cx + rp.x * r, y: cy + rp.y * r} : null;
      if (!s.dot) continue;
      ctx.fillRect(s.dot.x - 1.5, s.dot.y - 1.5, 3, 3);
      if (selected && s.norad === selected.norad) {
        ctx.strokeStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(s.dot.x, s.dot.y, 6, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.strokeStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(cx - 8, cy); ctx.lineTo(cx + 8, cy);
    ctx.moveTo(cx, cy - 8); ctx.lineTo(cx, cy + 8);
    ctx.stroke();
  }

  // Picture: the Wikipedia thumbnail when there is one, otherwise a category icon. Each is credited or labelled.
  function wikiSummary(name, norad) {
    const title = wikiTitle(norad, name);
    return fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (j && j.content_urls ? {
        src: j.thumbnail ? j.thumbnail.source : null,
        page: j.content_urls.desktop.page,
      } : null))
      .catch(() => null);
  }

  function paintPhoto(name, norad, entry) {
    photo.replaceChildren();
    photo.classList.remove('wx-plane-photo-img');
    const cat = satCategory(name);
    if (entry && entry.src) {
      const img = document.createElement('img');
      img.src = entry.src;
      img.alt = `${name} picture`;
      img.addEventListener('error', () => paintPhoto(name, norad, {src: null, page: entry.page}));
      const link = document.createElement('a');
      link.href = entry.page;
      link.target = '_blank';
      link.rel = 'noopener';
      link.append(img);
      const credit = document.createElement('div');
      credit.className = 'wx-plane-credit';
      credit.textContent = 'Image: Wikipedia';
      photo.classList.add('wx-plane-photo-img');
      photo.append(link, credit);
      return;
    }
    // Backup: a category icon, since most satellites have no picture on Wikipedia.
    const ic = document.createElement('i');
    ic.className = `ti ${cat.icon} wx-sat-icon`;
    ic.setAttribute('aria-hidden', 'true');
    const label = document.createElement('div');
    label.className = 'wx-plane-credit';
    label.textContent = `${cat.label} · no picture`;
    photo.append(ic, label);
  }

  function showInfo() {
    if (!selected) { info.hidden = true; return; }
    const s = selected;
    const key = s.norad;
    const cached = photoCache.get(key);
    paintPhoto(s.name, s.norad, cached || null);
    if (!cached) {
      wikiSummary(s.name, s.norad).then((entry) => {
        photoCache.set(key, entry);
        if (selected && selected.norad === key) {
          paintPhoto(s.name, s.norad, entry);
          showLinks(s, entry);
        }
      });
    }
    showLinks(s, cached || null);
    info.hidden = false;
  }

  function showLinks(s, entry) {
    const page = entry && entry.page
      ? entry.page
      : `https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(wikiTitle(s.norad, s.name))}`;
    const lines = [
      s.name,
      `NORAD ${s.norad} · ${Math.round(s.altKm)} km high`,
      satCategory(s.name).label,
    ];
    infoBody.replaceChildren(...lines.map((text, n) => {
      const d = document.createElement('div');
      if (n === 0) d.className = 'wx-plane-first';
      d.textContent = text;
      return d;
    }));
    const wiki = document.createElement('a');
    wiki.href = page;
    wiki.target = '_blank';
    wiki.rel = 'noopener';
    wiki.textContent = entry && entry.page ? 'Wikipedia page' : 'Search Wikipedia';
    const n2yo = document.createElement('a');
    n2yo.href = `https://www.n2yo.com/satellite/?s=${s.norad}`;
    n2yo.target = '_blank';
    n2yo.rel = 'noopener';
    n2yo.textContent = 'Live details (N2YO)';
    infoBody.append(wiki, document.createElement('br'), n2yo);
  }

  canvas.addEventListener('click', (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    let best = null;
    let bestD = HIT_PX;
    for (const s of inRange) {
      if (!s.dot) continue;
      const d = Math.hypot(s.dot.x - x, s.dot.y - y);
      if (d < bestD) { best = s; bestD = d; }
    }
    selected = best;
    if (best) showInfo(); else info.hidden = true;
    draw();
  });
  infoClose.addEventListener('click', () => {
    selected = null;
    info.hidden = true;
    draw();
  });

  async function load() {
    if (!centre) return;
    refresh.disabled = true;
    status.textContent = 'loading satellites…';
    try {
      const recs = await loadRecords();
      const all = await positionsAt(recs, new Date());
      inRange = all.filter((s) => withinKm(s.lat, s.lng, centre, RANGE_KM));
      status.textContent = `${inRange.length} satellites within ${RANGE_MI} miles · ${new Date().toLocaleTimeString([], {hour: '2-digit', minute: '2-digit', second: '2-digit'})}`;
      draw();
      if (!timer) timer = setInterval(load, RECOMPUTE_MS);
      if (selected) showInfo();
    } catch (err) {
      status.textContent = `satellites: ${err.message}`;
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
