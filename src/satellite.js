// Satellite page: NASA GIBS true-colour tiles on a flat map. Only the tiles in
// view are requested. Leaflet is loaded by a script tag in satellite.html.

// GIBS needs a real date for this daily imagery; three days back is safely published.
const GIBS_DATE = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
const GIBS_TILES =
  'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/' +
  `MODIS_Terra_CorrectedReflectance_TrueColor/default/${GIBS_DATE}/` +
  'GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg';

const LeafletLib = window.L;
if (!LeafletLib) {
  throw new Error('Leaflet did not load');
}

const map = LeafletLib.map('map', {minZoom: 1, maxZoom: 9, worldCopyJump: true}).setView([30, 0], 2);

LeafletLib.tileLayer(GIBS_TILES, {
  maxZoom: 9,
  attribution: 'Imagery: NASA Worldview, GIBS (MODIS Terra)',
}).addTo(map);
