// Country alliances, colour-coded on the globe. Off by default (turn it on in the layers panel).
// Borders: Natural Earth 110m countries (public domain, via world-atlas), kept in assets/.
// Membership is a hand-written list: check it against each alliance's own site before relying on it.
// A country in more than one alliance takes the first colour in this order: NATO, EU, BRICS.

const NATO = ['Albania', 'Belgium', 'Bulgaria', 'Canada', 'Croatia', 'Czechia', 'Denmark', 'Estonia', 'Finland', 'France',
  'Germany', 'Greece', 'Hungary', 'Iceland', 'Italy', 'Latvia', 'Lithuania', 'Luxembourg', 'Montenegro', 'Netherlands',
  'Macedonia', 'Norway', 'Poland', 'Portugal', 'Romania', 'Slovakia', 'Slovenia', 'Spain', 'Sweden', 'Turkey',
  'United Kingdom', 'United States of America'];
const EU = ['Austria', 'Belgium', 'Bulgaria', 'Croatia', 'Cyprus', 'Czechia', 'Denmark', 'Estonia', 'Finland', 'France',
  'Germany', 'Greece', 'Hungary', 'Ireland', 'Italy', 'Latvia', 'Lithuania', 'Luxembourg', 'Netherlands', 'Poland',
  'Portugal', 'Romania', 'Slovakia', 'Slovenia', 'Spain', 'Sweden'];
const BRICS = ['Brazil', 'Russia', 'India', 'China', 'South Africa', 'Egypt', 'Ethiopia', 'Iran', 'United Arab Emirates', 'Indonesia'];

export const ALLIANCES = [
  {key: 'nato', label: 'NATO', members: NATO, colour: 'rgba(77, 163, 255, 0.45)'},
  {key: 'eu', label: 'EU', members: EU, colour: 'rgba(94, 194, 122, 0.45)'},
  {key: 'brics', label: 'BRICS', members: BRICS, colour: 'rgba(232, 163, 61, 0.45)'},
];

// Which alliance colours a country, or null. Used by parse() and the tests.
export function allianceOf(name) {
  return ALLIANCES.find((a) => a.members.includes(name)) ?? null;
}

export const alliances = {
  id: 'alliances',
  startsOff: true,
  label: 'Country alliances (NATO, EU, BRICS)',
  every: 86_400_000, // the borders do not change between visits
  inputs: [],
  url: () => './assets/countries-110m.geojson',

  parse(json) {
    const polygons = [];
    const counts = {nato: 0, eu: 0, brics: 0};
    for (const f of json.features ?? []) {
      const a = allianceOf(f.properties?.name);
      if (!a) continue;
      counts[a.key] += 1;
      polygons.push({type: 'Feature', geometry: f.geometry, capColor: a.colour});
    }
    return {
      points: [],
      polygons,
      summary: `${counts.nato} NATO, ${counts.eu} EU, ${counts.brics} BRICS shaded`,
    };
  },
};
