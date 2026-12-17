// News helpers, no browser or network calls here so the tests can run them.
// Source: GDELT DOC 2.0 (worldwide, no key). "Most important" is measured as how many different outlets
// covered the same story in the window. It is a spread measure, not an editor's judgement.

const GDELT = 'https://api.gdeltproject.org/api/v2/doc/doc';
const NOMINATIM = 'https://nominatim.openstreetmap.org/reverse';
const WEATHER_WORDS = '(weather OR storm OR flood OR snow OR ice OR rain OR tornado OR freeze OR wind)';
const NATIONAL_QUERY = 'sourcelang:english';
const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'that', 'this', 'after', 'over', 'into', 'says', 'say',
  'will', 'have', 'has', 'its', 'about', 'amid', 'their', 'they', 'were', 'been', 'are', 'was', 'what', 'when',
  'where', 'new', 'more', 'than', 'also', 'just', 'could', 'would', 'should']);

// Words of a headline that count for matching: lower case, 4+ letters, no stop words.
export function words(title) {
  return new Set(String(title || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/)
    .filter((w) => w.length >= 4 && !STOP.has(w)));
}

function overlap(a, b) {
  let inter = 0;
  for (const w of a) if (b.has(w)) inter++;
  const union = a.size + b.size - inter;
  return union ? inter / union : 0;
}

// Groups headlines about the same story and ranks the groups by how many outlets ran them.
export function clusterStories(articles, {threshold = 0.5, limit = 5} = {}) {
  const clusters = [];
  for (const a of articles || []) {
    if (!a || !a.title) continue;
    const w = words(a.title);
    if (w.size < 2) continue;
    let hit = clusters.find((c) => overlap(c.words, w) >= threshold);
    if (!hit) {
      hit = {words: w, lead: a, items: []};
      clusters.push(hit);
    }
    hit.items.push(a);
  }
  return clusters
    .map((c) => {
      const domains = [...new Set(c.items.map((i) => i.domain).filter(Boolean))];
      return {title: c.lead.title, url: c.lead.url, outlets: domains.length, domains: domains.slice(0, 4), seen: c.lead.seendate || ''};
    })
    .sort((x, y) => y.outlets - x.outlets || y.seen.localeCompare(x.seen))
    .slice(0, limit);
}

// The search for stories about a place. place: {city, county, state}.
export function localQuery(place) {
  let where = '';
  if (place.city && place.county) where = `("${place.city}" OR "${place.county}")`;
  else if (place.county) where = `"${place.county}"`;
  else if (place.state) where = `"${place.state}"`;
  if (!where) return '';
  return `${where} ${WEATHER_WORDS}`;
}

export function gdeltUrl(query, days, maxrecords = 25) {
  return `${GDELT}?query=${encodeURIComponent(query)}&mode=artlist&format=json&maxrecords=${maxrecords}&timespan=${days}d&sort=datedesc`;
}

export const NATIONAL = NATIONAL_QUERY;

// Turns a Nominatim reverse-lookup result into a place. Coordinates are rounded to about 100 m before sending.
export function placeFromAddress(address = {}) {
  const city = address.city || address.town || address.village || address.hamlet || '';
  const county = address.county || '';
  const state = address.state || '';
  const label = [city, state].filter(Boolean).join(', ') || county || state || 'your area';
  return {city, county, state, label};
}

export function nominatimUrl(lat, lng) {
  return `${NOMINATIM}?format=jsonv2&zoom=10&addressdetails=1&lat=${lat.toFixed(3)}&lon=${lng.toFixed(3)}`;
}
