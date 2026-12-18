// Wraps globe.gl. Only this module touches the library's global.
import {escapeHtml} from './util.js?v=82';

// Outline icon per data kind (Tabler webfont, loaded in index.html).
const KIND_ICON = {plane: 'ti-plane', quake: 'ti-wave-sine', alert: 'ti-alert-triangle', iss: 'ti-satellite', me: 'ti-current-location'};

// One outline icon per map point. Aircraft are rotated to their heading; tapping opens the popup.
function markerIcon(d, onPlaneClick, onPointClick) {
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
export function setLabelsForAltitude(container, altitude) {
  const on = altitude < 0.8;
  if (on === labelsOn) return;
  labelsOn = on;
  container.classList.toggle('labels-on', on);
}

const DEFAULT_ALTITUDE = 2.5;

export function createGlobe(container, {onPlaneClick = () => {}, onPointClick = () => {}} = {}) {
  // globe.gl is loaded by a script tag in index.html and exposes one global.
  const GlobeFactory = window.Globe;
  if (typeof GlobeFactory !== 'function') {
    throw new Error('globe.gl did not load');
  }

  const world = GlobeFactory()(container)
    .backgroundColor('rgba(0,0,0,0)')
    // NASA Blue Marble texture, served from jsDelivr (CORS enabled), the same host as globe.gl.
    .globeImageUrl('https://cdn.jsdelivr.net/npm/three-globe/example/img/earth-blue-marble.jpg')
    .atmosphereColor('#9a9a9a')
    .showAtmosphere(true)
    .pointLat('lat')
    .pointLng('lng')
    .pointAltitude('alt')
    .pointRadius('r')
    .pointColor('color')
    .pointLabel((d) => escapeHtml(d.label))
    .polygonAltitude(0.005)
    .polygonCapColor(() => 'rgba(255,255,255,0.10)')
    .polygonSideColor(() => 'rgba(255,255,255,0.04)')
    .polygonStrokeColor(() => '#d0d0d0');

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

  const controls = world.controls();
  controls.autoRotate = false;
  // Start with the whole globe in view (the size the user wants), not zoomed in.
  world.pointOfView({lat: 20, lng: 0, altitude: DEFAULT_ALTITUDE}, 0);

  return {
    zoomTo(lat, lng, altitude = 0.6, ms = 1200) {
      world.pointOfView({lat, lng, altitude}, ms);
    },
    onChange(cb) {
      controls.addEventListener('change', () => cb(world.pointOfView()));
    },
    setArcs(arcs) {
      world.arcsData(arcs);
    },
    setData(points, polygons) {
      const planes = points.filter((p) => p.kind === 'plane').slice(0, 300);
      const others = points.filter((p) => p.kind !== 'plane').slice(0, 200);
      world.pointsData([]);
      world.htmlElementsData([...planes, ...others]);
      world.polygonsData(polygons);
    },
    resize() {
      // Size to the globe's own box (see #globe in styles.css), not the whole screen.
      world.width(container.clientWidth).height(container.clientHeight);
    },
  };
}
