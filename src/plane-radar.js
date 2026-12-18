// Plane radar box on the weather page: aircraft within about 25 miles of the user.
// Reads the per-state aircraft files saved every 5 minutes (data branch), only for the states whose
// coverage reaches the user. Planes within 25 miles are kept on the phone, so your position is never sent.
// Between saves each dot moves along its last track and speed, redrawn once a second. Tap a dot for details.
import {fetchJSON} from './feed.js?v=87';
import {radarPoint, hitPlane, infoLines, statesNear, REFRESH_MIN_S} from './radar-math.js?v=87';
import {projectPlane} from './layers/planes.js?v=87';
import {logDownload} from './download-log.js?v=88';

const RANGE_NM = 25;
const RANGE_KM = RANGE_NM * 1.852;
const RAW = 'https://raw.githubusercontent.com/GH0STB0N3S/liveglobe/data';
// Live feed, asked for the fixed coverage circles of the states near you (never your own position).
// If it fails, the saved snapshots are used instead.
const LIVE = 'https://opendata.adsb.fi/api/v2';

async function liveFiles(states) {
  const reqs = states.flatMap((st) => st.circles.map((c) =>
    fetch(`${LIVE}/lat/${c.lat}/lon/${c.lon}/dist/${c.nm}`, {headers: {Accept: 'application/json'}})
      .then((r) => {
        if (!r.ok) {
          const err = new Error(`HTTP ${r.status}`);
          err.status = r.status;
          throw err;
        }
        return r.json();
      })));
  const answers = await Promise.all(reqs);
  const aircraft = answers.flatMap((j) => j.aircraft ?? []);
  logDownload({source: 'adsb.fi live', ok: true, detail: `${aircraft.length} aircraft from ${reqs.length} points`});
  return [{now: Math.floor(Date.now() / 1000), aircraft}];
}
const TICK_MS = 1000;

export function createPlaneRadar(host) {
  let centre = null;
  let table = null;
  let planes = [];
  let timer = null;
  let reloadTimer = null; // fetches a fresh snapshot every 5 minutes while the radar is open
  const RELOAD_MS = 30_000; // live refresh; the saved snapshots change only every 5 minutes
  let selectedKey = null;
  let size = {w: 0, h: 0, dpr: 0};

  const head = document.createElement('div');
  head.className = 'wx-planes-head';
  const title = document.createElement('div');
  title.className = 'wx-tile-title';
  title.textContent = 'Aircraft within 25 miles';
  const refresh = document.createElement('button');
  refresh.type = 'button';
  refresh.className = 'wx-refresh';
  refresh.setAttribute('aria-label', 'Refresh aircraft');
  const icon = document.createElement('i');
  icon.className = 'ti ti-refresh';
  icon.setAttribute('aria-hidden', 'true');
  refresh.append(icon);
  head.append(title, refresh);
  const canvas = document.createElement('canvas');
  canvas.className = 'wx-radar';
  const status = document.createElement('div');
  status.className = 'wx-caption';
  status.textContent = 'aircraft load when your location is allowed';
  const info = document.createElement('div');
  info.className = 'wx-plane-info';
  info.hidden = true;
  const infoBody = document.createElement('div');
  const infoClose = document.createElement('button');
  infoClose.type = 'button';
  infoClose.className = 'wx-plane-close';
  infoClose.setAttribute('aria-label', 'Close aircraft details');
  infoClose.textContent = '×';
  const photo = document.createElement('div');
  photo.className = 'wx-plane-photo';
  info.append(photo, infoBody, infoClose);
  const stage = document.createElement('div');
  stage.className = 'wx-radar-stage';
  stage.append(canvas, info);
  host.append(head, stage, status);

  const keyOf = (p) => p.info.hex || p.info.callsign;

  function draw() {
    const now = Date.now();
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w === 0 || h === 0) return; // hidden (globe view): nothing to draw, and a zero radius would throw
    if (w !== size.w || h !== size.h || dpr !== size.dpr) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      size = {w, h, dpr};
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const cx = w / 2;
    const cy = h / 2;
    const r = Math.min(w, h) / 2 - 6;
    if (r <= 0) return; // too small to draw the rings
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
    for (const p of planes) {
      const pos = projectPlane(p, now);
      const rp = radarPoint(pos.lat, pos.lng, centre, RANGE_KM);
      p.dot = rp ? {x: cx + rp.x * r, y: cy + rp.y * r} : null;
      if (!p.dot) continue;
      ctx.fillRect(p.dot.x - 1.5, p.dot.y - 1.5, 3, 3);
      if (selectedKey && keyOf(p) === selectedKey) {
        ctx.strokeStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(p.dot.x, p.dot.y, 6, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.strokeStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(cx - 8, cy); ctx.lineTo(cx + 8, cy);
    ctx.moveTo(cx, cy - 8); ctx.lineTo(cx, cy + 8);
    ctx.stroke();
  }

  // Plane photo from Planespotters.net, looked up by the plane's hex code only (no location sent).
  // The photo is loaded from its own URL and credited with a link to its page; it is not downloaded.
  const photoCache = new Map();
  let photoHex = null;
  // Last choice when no photo loads: the silhouette for the type code (VRSOperatorFlags, GPL-3.0; credited in Settings).
  function showSilhouette(type) {
    photo.replaceChildren();
    if (!/^[A-Z0-9]{2,5}$/.test(type || '')) { photo.textContent = `photo: ${type}`; return; }
    const img = document.createElement('img');
    img.src = `assets/silhouettes/${type}.png`;
    img.alt = `${type} silhouette`;
    img.className = 'wx-plane-silhouette';
    img.addEventListener('error', () => { photo.replaceChildren(); photo.textContent = `photo: ${type}`; });
    photo.append(img);
  }
  function paintPhoto(type, entry) {
    photo.classList.remove('wx-plane-photo-img');
    if (!entry) { showSilhouette(type); return; }
    const img = document.createElement('img');
    img.src = entry.src;
    img.alt = `${type} photo`;
    // A Wikipedia picture that will not load falls back to the Planespotters photo for this plane.
    img.addEventListener('error', () => {
      if (entry.by === 'Wikipedia' && entry.hex) {
        planespottersPhoto(entry.hex)
          .catch(() => null)
          .then((alt) => { if (photoHex && photoHex.endsWith(`|${entry.hex}`)) paintPhoto(type, alt); });
      } else {
        paintPhoto(type, null);
      }
    });
    const link = document.createElement('a');
    link.href = entry.link;
    link.target = '_blank';
    link.rel = 'noopener';
    link.append(img);
    const credit = document.createElement('div');
    credit.className = 'wx-plane-credit';
    credit.textContent = entry.by === "Wikipedia" ? "Image: Wikipedia" : `Photo: ${entry.by} · Planespotters.net`;
    photo.classList.add('wx-plane-photo-img');
    photo.replaceChildren(link, credit);
  }
  // First choice: the aircraft type's picture from its Wikipedia article (the same page the popup links to).
  // Fallback: a Planespotters.net photo of this airframe. Both are loaded from their own URLs, not downloaded.
  function wikiPhoto(code) {
    return fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(code)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (j && j.thumbnail ? {
        src: j.thumbnail.source,
        link: j.content_urls.desktop.page,
        by: 'Wikipedia',
      } : null));
  }
  function planespottersPhoto(hex) {
    return fetch(`https://api.planespotters.net/pub/photos/hex/${encodeURIComponent(hex)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        const first = j && j.photos && j.photos[0];
        return first ? {
          src: (first.thumbnail_large || first.thumbnail).src,
          link: first.link,
          by: first.photographer,
        } : null;
      });
  }
  function showPhoto(hex, type) {
    if (!hex) { paintPhoto(type, null); return; }
    const key = `${type}|${hex}`;
    if (key === photoHex) return;
    photoHex = key;
    if (photoCache.has(key)) { paintPhoto(type, photoCache.get(key)); return; }
    paintPhoto(type, null);
    wikiPhoto(type)
      .catch(() => null)
      .then((e) => e || planespottersPhoto(hex).catch(() => null))
      .then((entry) => {
        if (entry && entry.by === 'Wikipedia') entry.hex = hex;
        photoCache.set(key, entry);
        if (photoHex === key) paintPhoto(type, entry);
      });
  }

  function showInfo() {
    const p = planes.find((x) => keyOf(x) === selectedKey);
    if (!p) { selectedKey = null; info.hidden = true; return; }
    const lines = infoLines(p, Date.now(), REFRESH_MIN_S);
    const type = p.info.type || 'unknown type';
    showPhoto(p.info.hex, type);
    infoBody.replaceChildren(...lines.map((text, n) => {
      const d = document.createElement('div');
      if (n === 0) d.className = 'wx-plane-first';
      d.textContent = text;
      return d;
    }));
    info.hidden = false;
  }

  function tick() {
    draw();
    if (selectedKey) showInfo();
  }

  function ensureTimer() {
    if (!timer && planes.length) timer = setInterval(tick, TICK_MS);
    if (!reloadTimer && planes.length) reloadTimer = setInterval(() => load(), RELOAD_MS);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      clearInterval(timer);
      clearInterval(reloadTimer);
      timer = null;
      reloadTimer = null;
    } else if (planes.length) {
      load(); // a snapshot may have gone stale while the app was away
      tick();
      ensureTimer();
    }
  });

  canvas.addEventListener('click', (e) => {
    const rect = canvas.getBoundingClientRect();
    const hit = hitPlane(planes, e.clientX - rect.left, e.clientY - rect.top);
    selectedKey = hit ? keyOf(hit) : null;
    if (hit) showInfo(); else info.hidden = true;
    draw();
  });
  infoClose.addEventListener('click', () => {
    selectedKey = null;
    info.hidden = true;
    draw();
  });

  async function load() {
    if (!centre) return;
    refresh.disabled = true;
    status.textContent = 'loading aircraft…';
    try {
      if (!table) table = await fetchJSON('states.json');
      const abbrs = statesNear(table.states, centre, RANGE_NM);
      // A changing query stops the browser from reusing the copy GitHub lets it keep for 5 minutes.
      let files;
      let source = 'live';
      try {
        files = await liveFiles(table.states.filter((st) => abbrs.includes(st.abbr)));
      } catch (err) {
        logDownload({source: 'adsb.fi live', ok: false, status: err.status ?? null, detail: err.message});
        source = 'snapshot';
        const stamp = `?t=${Math.floor(Date.now() / 300_000)}`;
        files = await Promise.all(abbrs.map((a) => fetchJSON(`${RAW}/${a}.json${stamp}`).catch(() => null)));
        const got = files.filter(Boolean).length;
        logDownload({source: 'GitHub snapshot', ok: got > 0, detail: `${got} of ${abbrs.length} state files`});
      }
      const byHex = new Map();
      let newest = 0;
      for (const f of files) {
        if (!f) continue;
        const at = (Number(f.now) || 0) * 1000;
        newest = Math.max(newest, at);
        for (const a of f.aircraft ?? []) {
          if (!byHex.has(a.hex)) byHex.set(a.hex, {...a, fixAt: at});
        }
      }
      if (!newest) throw new Error('no aircraft files yet');
      planes = [...byHex.values()].map((a) => ({
        lat: a.lat,
        lng: a.lon,
        track: typeof a.track === 'number' ? a.track : null,
        fixAt: a.fixAt,
        dot: null,
        info: {
          hex: a.hex,
          callsign: (a.flight || '').trim(),
          type: a.t || '',
          altitudeFt: typeof a.alt_baro === 'number' ? a.alt_baro : null,
          speedKt: typeof a.gs === 'number' ? Math.round(a.gs) : null,
          track: typeof a.track === 'number' ? Math.round(a.track) : null,
        },
      }));
      const inside = planes.filter((p) => radarPoint(p.lat, p.lng, centre, RANGE_KM)).length;
      status.textContent = `${inside} aircraft in range · ${source} ${new Date(newest).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit', second: '2-digit'})}`;
      draw();
      ensureTimer();
      if (selectedKey) showInfo();
    } catch (err) {
      status.textContent = `aircraft: ${err.message}`;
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
