// A throwaway test (see .github/workflows/sat-try.yml): which satellite sources answer a Cloudflare Worker. One ask each.
// The first test (75938c0) had the whole job in here: CelesTrak's full list answered 522, no connection.
const FROM = {
  spacetrack: 'https://www.space-track.org/auth/login',
  satnogs: 'https://db.satnogs.org/api/tle/?format=json',
  satchecker: 'https://satchecker.cps.iau.org/tools/tles-at-epoch/?per_page=5',
  celestrak: 'https://celestrak.org/NORAD/elements/gp.php?GROUP=stations&FORMAT=csv',
};
const json = (o) => new Response(JSON.stringify(o), {headers: {'Content-Type': 'application/json'}});

export default {
  async fetch(request) {
    const p = new URL(request.url).pathname.slice(1);
    if (p === 'ready') return json({ready: true});
    if (!Object.hasOwn(FROM, p)) return new Response('no', {status: 404});
    try {
      const r = await fetch(FROM[p], {headers: {'User-Agent': 'liveglobe-watch-tiles'}, signal: AbortSignal.timeout(40000)});
      const text = await r.text();
      let sats = null, starlink = null;
      if (p === 'satnogs' && r.ok) { const a = JSON.parse(text); sats = a.length; starlink = a.filter((x) => /STARLINK/i.test(x.tle0)).length; }
      const total = /"total_results":\s*(\d+)/.exec(text)?.[1];
      return json({from: request.cf?.colo, status: r.status, bytes: text.length, sats, starlink, total, starts: text.replace(/\s+/g, ' ').slice(0, 160)});
    } catch (e) {
      return json({from: request.cf?.colo, failed: String(e).slice(0, 120)});
    }
  },
};
