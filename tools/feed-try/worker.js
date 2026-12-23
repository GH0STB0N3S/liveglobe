// A throwaway Cloudflare Worker: asks one plane feed, named in the path, for a fixed spot (New York, 30 nm)
// and says what came back. Deployed, used and deleted by .github/workflows/feed-try.yml; never kept running.
// Only the feeds below, only that spot: not an open proxy.
export const FEEDS = {
  adsbone: 'https://api.adsb.one/v2/point/40.5/-73.5/30',
  opensky: 'https://opensky-network.org/api/states/all?lamin=40&lamax=41&lomin=-74&lomax=-73',
  flyitaly: 'https://api.flyitalyadsb.com/v2/lat/40.5/lon/-73.5/dist/55',   // no key: shows whether Cloudflare is blocked
  adsbfi: 'https://opendata.adsb.fi/api/v2/lat/40.5/lon/-73.5/dist/30',
  airplaneslive: 'https://api.airplanes.live/v2/point/40.5/-73.5/30',
  adsblol: 'https://api.adsb.lol/v2/point/40.5/-73.5/30',
};

export async function tryFeed(name, fetchImpl = fetch) {
  const url = FEEDS[name];
  if (!url) return {status: 'unknown feed'};
  const t0 = Date.now();
  try {
    const r = await fetchImpl(url, {headers: {'User-Agent': 'liveglobe-feed-try', Accept: 'application/json'}});
    const text = await r.text();
    let planes = null;
    try { const j = JSON.parse(text); planes = (j.ac ?? j.aircraft ?? j.states ?? []).length; } catch {}
    return {status: r.status, ms: Date.now() - t0, bytes: text.length, planes, head: r.ok ? '' : text.slice(0, 80).replace(/\s+/g, ' ')};
  } catch (e) {
    return {status: 'no answer', ms: Date.now() - t0, head: String(e.message).slice(0, 80)};
  }
}

export default {
  async fetch(request) {
    const m = new URL(request.url).pathname.match(/^\/try\/([a-z]+)$/);
    if (!m || !FEEDS[m[1]] || request.method !== 'GET') return new Response('not found', {status: 404});
    return Response.json(await tryFeed(m[1]));
  },
};
