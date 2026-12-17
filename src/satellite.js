// Satellite page: NASA GIBS true-colour tiles on a flat map. Only the tiles in
// view are requested. Leaflet is loaded by a script tag in satellite.html.

const GIBS_TILES =
  'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/' +
  'MODIS_Terra_CorrectedReflectance_TrueColor/default/default/' +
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
