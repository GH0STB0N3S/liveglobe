// Satellite page: EOX Sentinel-2 cloudless imagery on a flat map. Only the tiles in
// view are requested. Leaflet is loaded by a script tag in satellite.html.

const EOX_TILES =
  'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/g/{z}/{y}/{x}.jpg';
const EOX_ATTRIBUTION =
  'Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2024 & 2025)';

const LeafletLib = window.L;
if (!LeafletLib) {
  throw new Error('Leaflet did not load');
}

const map = LeafletLib.map('map', {minZoom: 1, maxZoom: 9, worldCopyJump: true}).setView([30, 0], 2);

LeafletLib.tileLayer(EOX_TILES, {
  maxZoom: 9,
  attribution: EOX_ATTRIBUTION,
}).addTo(map);
