// Wraps globe.gl. Only this module touches the library's global.
import {escapeHtml} from './util.js?v=8';

// A small arrow that points along the aircraft's heading. Built with DOM calls only.
function planeIcon(d, onPlaneClick) {
  const NS = 'http://www.w3.org/2000/svg';
  const wrap = document.createElement('div');
  wrap.style.cssText = 'pointer-events:auto;cursor:pointer;padding:6px;margin:-6px;';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.style.transform = `rotate(${d.track}deg)`;
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', 'M12 2 L18 21 L12 17 L6 21 Z');
  path.setAttribute('fill', '#ffffff');
  svg.append(path);
  wrap.append(svg);
  wrap.addEventListener('click', (e) => {
    e.stopPropagation();
    onPlaneClick(d);
  });
  return wrap;
}

export function createGlobe(container, {onPlaneClick = () => {}} = {}) {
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
    .htmlElement((d) => planeIcon(d, onPlaneClick));

  const controls = world.controls();
  controls.autoRotate = false;

  return {
    zoomTo(lat, lng, altitude = 0.6, ms = 1200) {
      world.pointOfView({lat, lng, altitude}, ms);
    },
    onChange(cb) {
      controls.addEventListener('change', () => cb(world.pointOfView()));
    },
    setData(points, polygons) {
      const planes = points.filter((p) => p.kind === 'plane').slice(0, 300);
      world.pointsData(points.filter((p) => p.kind !== 'plane'));
      world.htmlElementsData(planes);
      world.polygonsData(polygons);
    },
    resize() {
      world.width(window.innerWidth).height(window.innerHeight);
    },
  };
}
