// Flat satellite imagery (EOX Sentinel-2 cloudless, via Leaflet) shown when the globe is zoomed in.
// Layer points and alert shapes are drawn on it too. Leaflet is loaded by a
// script tag in index.html.

const EOX_TILES =
  'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/{z}/{y}/{x}.jpg';
const EOX_ATTRIBUTION =
  'Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2024)';

const MIN_ZOOM = 2;

export function createFlat(container, {onExit, onProblem = () => {}}) {
  const L = window.L;
  if (!L) throw new Error('Leaflet did not load');

  const map = L.map(container, {
    zoomControl: false,
    attributionControl: false,
    minZoom: MIN_ZOOM,
    maxZoom: 12,
    worldCopyJump: true,
  });
  const tiles = L.tileLayer(EOX_TILES, {maxZoom: 12, attribution: EOX_ATTRIBUTION}).addTo(map);
  L.control.attribution({prefix: false, position: 'bottomleft'}).addTo(map);
  let reported = false;
  tiles.on('tileerror', (e) => {
    if (!reported) {
      reported = true;
      onProblem(`Satellite tile failed: ${e.coords ? e.coords.z : '?'}/${e.coords ? e.coords.x : '?'} ${e.tile?.src ?? ''}`);
    }
  });
  const pointLayer = L.layerGroup().addTo(map);
  const shapeLayer = L.layerGroup().addTo(map);

  let active = false;
  map.on('zoomend', () => {
    if (active && map.getZoom() <= MIN_ZOOM) onExit();
  });

  return {
    show(lat, lng, zoom) {
      active = true;
      container.style.display = 'block';
      map.setView([lat, lng], zoom, {animate: false});
      requestAnimationFrame(() => map.invalidateSize());
    },
    hide() {
      active = false;
      container.style.display = 'none';
    },
    center() {
      const c = map.getCenter();
      return {lat: c.lat, lng: c.lng};
    },
    setData(points, polygons) {
      pointLayer.clearLayers();
      for (const p of points) {
        L.circleMarker([p.lat, p.lng], {
          radius: 4,
          color: '#ffffff',
          weight: 1,
          fillColor: '#ffffff',
          fillOpacity: 0.85,
        }).addTo(pointLayer);
      }
      shapeLayer.clearLayers();
      for (const f of polygons) {
        L.geoJSON(f, {
          style: {color: '#d0d0d0', weight: 1, fillColor: '#ffffff', fillOpacity: 0.08},
        }).addTo(shapeLayer);
      }
    },
  };
}
