// Wraps globe.gl. Only this module touches the library's global.
import {escapeHtml} from './util.js?v=87';

// Outline icon per data kind (Tabler webfont, loaded in index.html).
const KIND_ICON = {plane: 'ti-plane', quake: 'ti-wave-sine', alert: 'ti-alert-triangle', iss: 'ti-satellite', me: 'ti-current-location'};

// The same icon name for a point on the globe and on the flat map (shared so the two views match).
export function iconFor(d) {
  return d.icon ?? KIND_ICON[d.kind] ?? 'ti-circle-dot';
}

// One outline icon per map point. Aircraft are rotated to their heading; tapping opens the popup.
function markerIcon(d, onPlaneClick, onPointClick) {
  if (d.kind === 'me') {
    // Your spot: a crosshair (ring, two cross lines and a centre dot), drawn in CSS (.me-cross).
    const c = document.createElement('div');
    c.className = 'me-cross';
    c.setAttribute('aria-hidden', 'true');
    c.innerHTML = '<span class="me-ring"></span><span class="me-h"></span><span class="me-v"></span><span class="me-dot"></span>';
    c.addEventListener('click', (e) => { e.stopPropagation(); onPointClick(d); });
    return c;
  }
  if (d.kind !== 'plane') {
    const i = document.createElement('i');
    i.className = `ti ${d.icon ?? KIND_ICON[d.kind] ?? 'ti-circle-dot'} marker-icon`;
    i.style.color = '#f3e9d2';
    i.setAttribute('aria-hidden', 'true');
    i.addEventListener('click', (e) => { e.stopPropagation(); onPointClick(d); });
    const w = document.createElement('div');
    w.style.cssText = 'pointer-events:auto;cursor:pointer;padding:6px;margin:-6px;';
    w.append(i);
    return w;
  }
  return planeIcon(d, onPlaneClick);
}

// Aircraft marker: outline plane icon rotated to the heading. Built with DOM calls only.
function planeIcon(d, onPlaneClick) {
  const wrap = document.createElement('div');
  wrap.style.cssText = 'pointer-events:auto;cursor:pointer;padding:6px;margin:-6px;display:flex;align-items:center;';
  const i = document.createElement('i');
  i.className = 'ti ti-plane marker-icon';
  i.style.transform = `rotate(${d.track}deg)`;
  wrap.append(i);
  // Callout: callsign and flight level. Shown only when the globe is zoomed in (see setLabelsForAltitude).
  const tag = document.createElement('span');
  tag.className = 'plane-tag';
  const ft = Number(d.info?.altitudeFt);
  const fl = Number.isFinite(ft) ? ` FL${Math.round(ft / 100)}` : '';
  tag.textContent = `${d.info?.callsign || d.info?.hex || '?'}${fl}`;
  wrap.append(tag);
  wrap.addEventListener('click', (e) => {
    e.stopPropagation();
    onPlaneClick(d);
  });
  return wrap;
}

let labelsOn = false;
// Turns plane callouts on or off only when the state changes (no per-frame DOM writes).
// Country shading: full strength below POLY_FADE_FROM + POLY_FADE_SPAN altitude, gone when zoomed in past POLY_FADE_FROM.
const POLY_FADE_FROM = 0.8;
const POLY_FADE_SPAN = 0.4;
let polyFade = 1;
let lastStopSig = '';
let lastPolygonList = null;

// Scales the alpha of an rgba() colour by k (0 to 1).
function fadeColour(c, k) {
  return c.replace(/,\s*([\d.]+)\)$/, (m, a) => `,${(parseFloat(a) * k).toFixed(3)})`);
}

export function setLabelsForAltitude(container, altitude) {
  const on = altitude < 0.8;
  if (on === labelsOn) return;
  labelsOn = on;
  container.classList.toggle('labels-on', on);
}

// The zoom the globe opens at (matches the approved size: the whole globe inside the frame).
export const GLOBE_ALTITUDE = 5;
const DEFAULT_ALTITUDE = GLOBE_ALTITUDE;

export function createGlobe(container, {onPlaneClick = () => {}, onPointClick = () => {}} = {}) {
  // globe.gl is loaded by a script tag in index.html and exposes one global.
  const GlobeFactory = window.Globe;
  if (typeof GlobeFactory !== 'function') {
    throw new Error('globe.gl did not load');
  }

  const world = GlobeFactory()(container)
    .backgroundColor('rgba(0,0,0,0)')
    // NASA Blue Marble texture, served from jsDelivr (CORS enabled), the same host as globe.gl.
    .globeImageUrl('./assets/earth-grey.jpg') // black-and-white Earth (Blue Marble, greyed), so coloured overlays stay coloured
    .atmosphereColor('#9a9a9a')
    .showAtmosphere(true)
    .pointLat('lat')
    .pointLng('lng')
    .pointAltitude('alt')
    .pointRadius('r')
    .pointColor('color')
    .pointLabel((d) => escapeHtml(d.label))
    .polygonAltitude(0.005)
    .polygonCapColor((d) => fadeColour(d.capColor ?? 'rgba(255,255,255,0.10)', polyFade))
    .polygonSideColor(() => 'rgba(255,255,255,0.04)')
    .polygonStrokeColor(() => `rgba(208,208,208,${polyFade})`);

  world
    .htmlLat('lat')
    .htmlLng('lng')
    .htmlAltitude('alt')
    .htmlElement((d) => markerIcon(d, onPlaneClick, onPointClick))
    .onPointClick((p) => onPointClick(p));

  // Dashed flight arcs from origin to destination, in the mockup's yellow.
  world
    .arcStartLat('startLat')
    .arcStartLng('startLng')
    .arcEndLat('endLat')
    .arcEndLng('endLng')
    .arcColor(() => ['rgba(255,230,120,0.95)', 'rgba(243, 233, 210,0.85)'])
    .arcStroke(0.25)
    .arcAltitudeAutoScale(0.3)
    .arcDashLength(0.3)
    .arcDashGap(0.15)
    .arcDashAnimateTime(3000);

  // PATH layer: one thin line through the Lead Tracker stops, in visit order.
  world
    .pathPoints('pts')
    .pathPointLat((p) => p[0])
    .pathPointLng((p) => p[1])
    .pathPointAlt(0.004)
    .pathColor(() => 'rgba(255,224,102,0.9)')
    .pathStroke(1.2)
    .pathTransitionDuration(0);

  const controls = world.controls();
  controls.autoRotate = false;
  // Start with the whole globe in view (the size the user wants), not zoomed in.
  world.pointOfView({lat: 20, lng: 0, altitude: DEFAULT_ALTITUDE}, 0);

  return {
    // Country shading fades out when zoomed in past the level it was set for, and back in when zooming out.
    setPolygonFade(altitude) {
      const steps = Math.round(Math.min(1, Math.max(0, (altitude - POLY_FADE_FROM) / POLY_FADE_SPAN)) * 4) / 4;
      if (steps === polyFade) return;
      polyFade = steps;
      world.polygonCapColor((d) => fadeColour(d.capColor ?? 'rgba(255,255,255,0.10)', polyFade))
        .polygonStrokeColor(() => `rgba(208,208,208,${polyFade})`);
    },
    zoomTo(lat, lng, altitude = 0.6, ms = 1200) {
      world.pointOfView({lat, lng, altitude}, ms);
    },
    // Turns the slow spin on (Dashboard's small globe) or off (full globe).
    setSpin(on) {
      controls.autoRotate = on;
      controls.autoRotateSpeed = 1.2;
    },
    // Keeps the centre you are looking at, and returns the zoom to GLOBE_ALTITUDE.
    resetAltitude(ms = 0) {
      const p = world.pointOfView();
      world.pointOfView({lat: p.lat, lng: p.lng, altitude: GLOBE_ALTITUDE}, ms);
    },
    onChange(cb) {
      controls.addEventListener('change', () => cb(world.pointOfView()));
    },
    setArcs(arcs) {
      world.arcsData(arcs);
    },
    // pts: [[lat, lng], ...] in visit order. Pass [] to clear.
    setPath(pts) {
      world.pathsData(pts.length > 1 ? [{pts}] : []);
    },
    setData(points, polygons) {
      // Stops and satellites are drawn as WebGL points (cheap). Planes and other icons stay as HTML elements.
      const stops = points.filter((p) => p.kind === 'stop');
      const sats = points.filter((p) => p.kind === 'sat');
      const planes = points.filter((p) => p.kind === 'plane').slice(0, 300);
      const others = points.filter((p) => p.kind !== 'plane' && p.kind !== 'stop' && p.kind !== 'sat').slice(0, 200);
      // Only hand globe.gl new data when it changed: setting the same points again each second made them flicker.
      // Satellites are recomputed every 30 s, so their time stamp and count stand in for their content.
      const sig = stops.map((p) => `${p.lat},${p.lng},${p.alt},${p.r},${p.color}`).join('|') +
        `#${sats.length}:${sats.length ? sats[0].epoch : 0}`;
      if (sig !== lastStopSig) {
        lastStopSig = sig;
        world.pointsData([...stops, ...sats]);
      }
      world.htmlElementsData([...planes, ...others]);
      if (polygons !== lastPolygonList) {
        lastPolygonList = polygons;
        world.polygonsData(polygons);
      }
    },
    resize() {
      // Size to the globe's own box (see #globe in styles.css), not the whole screen.
      world.width(container.clientWidth).height(container.clientHeight);
    },
  };
}
