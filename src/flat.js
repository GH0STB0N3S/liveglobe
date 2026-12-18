// Flat map shown when the globe is zoomed in. Satellite imagery (EOX Sentinel-2 cloudless)
// with RainViewer radar on top. Layer points and alert shapes are drawn on it too.
// Leaflet is loaded by a script tag in index.html.
import {fetchJSON} from './feed.js?v=87';
import {greatCircle} from './route.js?v=87';
import {getKey} from './keys.js?v=87';
import {iconFor} from './globe.js?v=87';

const EOX_TILES = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/g/{z}/{y}/{x}.jpg';
const EOX_ATTRIBUTION = 'Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2024 & 2025)';
// Street map from zoom 13 up, when a CARTO key is saved in Settings. Without the key the map stops at zoom 12 as before.
const CARTO_TILES = 'https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png';
const CARTO_ATTRIBUTION = '© OpenStreetMap contributors, © CARTO';
const STREET_FROM_ZOOM = 13;
const RADAR_INDEX = 'https://api.rainviewer.com/public/weather-maps.json';
const RADAR_ATTRIBUTION = 'Radar: RainViewer.com (personal and educational use)';
const MIN_ZOOM = 2;
const RADAR_REFRESH = 5 * 60_000;

export function createFlat(container, {onExit, onProblem = () => {}, onMove = () => {}, onPointClick = () => {}, onMapClick = () => {}}) {
  const L = window.L;
  if (!L) throw new Error('Leaflet did not load');

  const cartoKey = getKey('carto');
  const map = L.map(container, {
    zoomControl: false,
    attributionControl: false,
    minZoom: MIN_ZOOM,
    maxZoom: cartoKey ? 20 : 12,
    worldCopyJump: true,
  });
  const tiles = L.tileLayer(EOX_TILES, {maxZoom: 12, attribution: EOX_ATTRIBUTION, className: 'flat-base'}).addTo(map);
  // Leaflet hides the satellite layer above zoom 12, so the street map shows there.
  if (cartoKey) {
    L.tileLayer(`${CARTO_TILES}?key=${encodeURIComponent(cartoKey)}`, {
      minZoom: STREET_FROM_ZOOM, maxZoom: 20, attribution: CARTO_ATTRIBUTION, className: 'flat-base',
    }).addTo(map);
  }

  let reported = false;
  tiles.on('tileerror', (e) => {
    if (!reported) {
      reported = true;
      onProblem(`Satellite tile failed: ${e.coords ? e.coords.z : '?'}/${e.coords ? e.coords.x : '?'} ${e.tile?.src ?? ''}`);
    }
  });

  // RainViewer radar: the newest past frame, refreshed every 5 minutes.
  let radar = null;
  async function loadRadar() {
    try {
      const json = await fetchJSON(RADAR_INDEX);
      const frame = json.radar?.past?.at(-1);
      if (!frame || !json.host) return;
      const url = `${json.host}${frame.path}/256/{z}/{x}/{y}/2/1_1.png`;
      if (radar) map.removeLayer(radar);
      // RainViewer's free tiles stop at zoom 7; Leaflet stretches them for closer zoom.
      radar = L.tileLayer(url, {maxZoom: 12, maxNativeZoom: 7, opacity: 0.6, attribution: RADAR_ATTRIBUTION}).addTo(map);
    } catch (err) {
      onProblem(`radar: ${err.message}`);
    }
  }
  loadRadar();
  setInterval(loadRadar, RADAR_REFRESH);

  const pointLayer = L.layerGroup().addTo(map);
  const shapeLayer = L.layerGroup().addTo(map);
  const arcLayer = L.layerGroup().addTo(map);
  const routeLayer = L.layerGroup().addTo(map);
  const pathLayer = L.layerGroup().addTo(map);
  map.on('click', (e) => onMapClick(e.latlng.lat, e.latlng.lng));

  let active = false;
  map.on('zoomend', () => {
    if (active && map.getZoom() <= MIN_ZOOM) onExit();
  });
  map.on('moveend', () => {
    if (!active) return;
    const c = map.getCenter();
    onMove(c.lat, c.lng, map.getZoom());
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
    // Route line: rainbow segments from navigate.js. Pass [] to clear.
    setRoute(segments) {
      routeLayer.clearLayers();
      for (const seg of segments) {
        L.polyline(seg.points, {color: seg.color, weight: 6, opacity: seg.opacity}).addTo(routeLayer);
      }
    },
    // Keeps the map on your position at a zoom the map allows (12 without a CARTO key, up to 20 with one).
    follow(lat, lng, zoom) {
      map.setView([lat, lng], Math.min(zoom, map.getMaxZoom()), {animate: true});
    },
    // PATH layer: [[lat, lng], ...] in visit order. Pass [] to clear.
    setPath(pts) {
      pathLayer.clearLayers();
      if (pts.length > 1) L.polyline(pts, {color: '#ffe066', weight: 2, opacity: 0.85}).addTo(pathLayer);
    },
    setArcs(arcs) {
      arcLayer.clearLayers();
      for (const a of arcs) {
        L.polyline(greatCircle({lat: a.startLat, lng: a.startLng}, {lat: a.endLat, lng: a.endLng}), {
          color: '#ffe066', weight: 1.5, opacity: 0.9, dashArray: '6 6',
        }).addTo(arcLayer);
      }
    },
    setData(points, polygons) {
      pointLayer.clearLayers();
      for (const p of points) {
        if (p.kind === 'sat') continue; // thousands of satellites are shown on the globe only
        const plane = p.kind === 'plane';
        if (p.kind === 'me') {
          // Your spot: a ring with a dot in the middle.
          L.circleMarker([p.lat, p.lng], {radius: 14, color: '#f3e9d2', weight: 2, fill: false})
            .on('click', () => onPointClick(p)).addTo(pointLayer);
          L.circleMarker([p.lat, p.lng], {radius: 3, color: '#f3e9d2', weight: 1, fillColor: '#f3e9d2', fillOpacity: 1})
            .on('click', () => onPointClick(p)).addTo(pointLayer);
          continue;
        }
        if (!plane) {
          // Disasters and other points: the same outline icon as on the globe, so they match in both views.
          const icon = L.divIcon({
            className: 'flat-icon-wrap',
            html: `<i class="ti ${iconFor(p)} flat-icon" aria-hidden="true"></i>`,
            iconSize: [22, 22],
            iconAnchor: [11, 11],
          });
          L.marker([p.lat, p.lng], {icon}).on('click', () => onPointClick(p)).addTo(pointLayer);
          continue;
        }
        const colour = plane ? '#ffe066' : '#ffffff';
        L.circleMarker([p.lat, p.lng], {
          radius: plane ? 5 : 4, color: colour, weight: 1, fillColor: colour, fillOpacity: 0.9,
        }).on('click', () => onPointClick(p)).addTo(pointLayer);
      }
      shapeLayer.clearLayers();
      for (const f of polygons) {
        L.geoJSON(f, {
          // A polygon with its own colour (the alliances layer) is filled with it; others stay faint white.
          style: f.capColor
            ? {color: '#d0d0d0', weight: 1, fillColor: f.capColor, fillOpacity: 1}
            : {color: '#d0d0d0', weight: 1, fillColor: '#ffffff', fillOpacity: 0.08},
        }).addTo(shapeLayer);
      }
    },
  };
}
