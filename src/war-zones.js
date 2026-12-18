// Active conflict areas, drawn in red. Positions are approximate centres of each area, not borders.
// Named in the sources (ACLED's 2026 tracker and the Alert 2026! report): Ukraine, Sudan, Myanmar,
// Haiti, the Sahel (Mali, Burkina Faso, Niger) and north-east Nigeria. Other areas are not listed.
export const WAR_ZONES = [
  {name: 'Ukraine (eastern front)', lat: 48.0, lng: 37.8},
  {name: 'Sudan (Khartoum)', lat: 15.6, lng: 32.5},
  {name: 'Sudan (Darfur)', lat: 13.0, lng: 24.5},
  {name: 'Myanmar', lat: 21.9, lng: 96.0},
  {name: 'Haiti', lat: 18.6, lng: -72.3},
  {name: 'Mali', lat: 16.5, lng: -3.0},
  {name: 'Burkina Faso', lat: 12.3, lng: -1.5},
  {name: 'Niger', lat: 14.0, lng: 2.0},
  {name: 'North-east Nigeria', lat: 11.5, lng: 13.2},
];

// One red point per area, in the same shape the map draws stops.
export function warPoints() {
  return WAR_ZONES.map((z) => ({
    kind: 'war',
    lat: z.lat,
    lng: z.lng,
    alt: 0.01,
    r: 0.14,
    color: '#ff2a2a',
    icon: 'ti-alert-triangle',
    label: `War zone: ${z.name}`,
    info: {name: z.name, zone: 'war'},
  }));
}
