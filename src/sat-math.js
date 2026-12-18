// Plain maths and text parsing for satellites. No imports, so it can be tested on its own.

// Turns CelesTrak's three-line TLE text into records: name, catalogue number and the two orbit lines.
export function parseTle(text) {
  const lines = String(text).split(/\r?\n/).map((l) => l.trimEnd());
  const out = [];
  for (let i = 0; i + 2 < lines.length; i += 3) {
    const name = lines[i].trim();
    const line1 = lines[i + 1];
    const line2 = lines[i + 2];
    if (!name || !line1.startsWith('1 ') || !line2.startsWith('2 ')) continue;
    const norad = Number(line2.slice(2, 7));
    if (!Number.isFinite(norad)) continue;
    out.push({name, norad, line1, line2});
  }
  return out;
}

// Wikipedia article titles for a few satellites whose TLE name does not match their article.
const WIKI_TITLE = {
  25544: 'International Space Station',
  20580: 'Hubble Space Telescope',
  48274: 'Tiangong space station',
};

// Individual satellites in a constellation have no article of their own, so they link to the constellation's article.
const CONSTELLATION = [
  [/^STARLINK/, 'Starlink'],
  [/^ONEWEB/, 'OneWeb'],
  [/^IRIDIUM/, 'Iridium satellite constellation'],
  [/^GLOBALSTAR/, 'Globalstar'],
  [/^ORBCOMM/, 'Orbcomm'],
  [/^(GPS|NAVSTAR)/, 'Global Positioning System'],
  [/^GLONASS/, 'GLONASS'],
  [/^GALILEO/, 'Galileo (satellite navigation)'],
  [/^BEIDOU/, 'BeiDou'],
];

export function wikiTitle(norad, name) {
  if (WIKI_TITLE[norad]) return WIKI_TITLE[norad];
  const up = name.toUpperCase();
  for (const [re, title] of CONSTELLATION) {
    if (re.test(up)) return title;
  }
  return name.replace(/\s+/g, ' ').trim();
}

// A rough category from the name, used for the backup icon when no picture loads.
export function satCategory(name) {
  const n = name.toUpperCase();
  if (/STARLINK|ONEWEB|IRIDIUM|GLOBALSTAR|ORBCOMM/.test(n)) return {label: 'Communications', icon: 'ti-antenna'};
  if (/GPS|NAVSTAR|GLONASS|GALILEO|BEIDOU/.test(n)) return {label: 'Navigation', icon: 'ti-map-pin'};
  if (/NOAA|GOES|METEOR|SUOMI|TERRA|AQUA|LANDSAT|SENTINEL|WORLDVIEW/.test(n)) return {label: 'Earth observation', icon: 'ti-world'};
  if (/ISS|ZARYA|TIANGONG|CSS|HUBBLE/.test(n)) return {label: 'Space station or telescope', icon: 'ti-planet'};
  if (/DEB|R\/B|ROCKET|FREGAT|CZ-|FALCON/.test(n)) return {label: 'Rocket body or debris', icon: 'ti-alert-triangle'};
  return {label: 'Satellite', icon: 'ti-satellite'};
}

// Ground distance check for the radar box: true when the point is within radiusKm of centre.
export function withinKm(lat, lng, centre, radiusKm) {
  const KM_PER_DEG = 111.32;
  const dy = (lat - centre.lat) * KM_PER_DEG;
  const dx = (lng - centre.lng) * KM_PER_DEG * Math.cos((centre.lat * Math.PI) / 180);
  return Math.hypot(dx, dy) <= radiusKm;
}
