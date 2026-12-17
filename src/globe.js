// Wraps globe.gl. Only this module touches the library's global.
import {escapeHtml} from './util.js';

export function createGlobe(container) {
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
    .polygonStrokeColor(() => '#d0d0d0')
    .polygonLabel((d) => escapeHtml(d.label));

  const controls = world.controls();
  controls.autoRotate = true;
  controls.autoRotateSpeed = 0.4;

  return {
    zoomTo(lat, lng) {
      controls.autoRotate = false;
      world.pointOfView({lat, lng, altitude: 0.6}, 1200);
    },
    setData(points, polygons) {
      world.pointsData(points);
      world.polygonsData(polygons);
    },
    resize() {
      world.width(window.innerWidth).height(window.innerHeight);
    },
  };
}
