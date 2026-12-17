// Recent internet outages from Cloudflare Radar. Needs a free API token,
// entered once in the key box. Radar data is CC BY-NC 4.0: personal use only.

export const outages = {
  id: 'outages',
  label: 'Internet outages (Cloudflare Radar)',
  every: 300_000,
  inputs: [],
  needsKey: 'cloudflare',
  url: () => 'https://api.cloudflare.com/client/v4/radar/annotations/outages?limit=10&dateRange=1d&format=json',
  headers: (key) => ({Authorization: `Bearer ${key}`}),

  parse(json) {
    const list = json.result?.annotations ?? [];
    const first = list[0];
    const detail = first?.description ? `: ${first.description}` : '';
    return {
      points: [],
      polygons: [],
      summary: `${list.length} outage${list.length === 1 ? '' : 's'} in 24h${detail}`,
    };
  },
};
