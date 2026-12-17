// Flat NASA imagery (GIBS, via Leaflet) shown when the globe is zoomed in.
// Layer points and alert shapes are drawn on it too. Leaflet is loaded by a
// script tag in index.html.

// GIBS needs a real date for this daily imagery; three days back is safely published.
const GIBS_DATE = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
const GIBS_TILES =
  'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/' +
  `MODIS_Terra_CorrectedReflectance_TrueColor/default/${GIBS_DATE}/` +
  'GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg';

const MIN_ZOOM = 2;

export function createFlat(container, {onExit, onProblem = () => {}}) {
  const L = window.L;
  if (!L) throw new Error('Leaflet did not load');

  const map = L.map(container, {
    zoomControl: false,
    attributionControl: false,
    minZoom: MIN_ZOOM,
    maxZoom: 9,
    worldCopyJump: true,
  });
  const tiles = L.tileLayer(GIBS_TILES, {maxZoom: 9}).addTo(map);
  let reported = false;
  tiles.on('tileerror', (e) => {
    if (!reported) {
      reported = true;
      onProblem(`NASA tile failed: ${e.coords ? e.coords.z : '?'}/${e.coords ? e.coords.x : '?'} ${e.tile?.src ?? ''}`);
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
