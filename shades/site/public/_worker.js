// The public door: passes the known paths to the store, keeps the bell, and answers everything else itself.
const KNOWN = /^\/(watch|picture|status|photo|ask|voice|question|answer|box|lights|speed|sandbox|sandbox\/picture|look\/[0-9a-f]{32}\.png)$/;

// The bell: GET /bell/<code>?after=N answers {"summoned": true or false, "n": N}, as soon as the watch calls Shades, or
// after 25 seconds (&wait=S for 0 to 50) without a call. It is for the assistant's small script, which cannot keep a key.
// The code is only known to the owner and the assistant, and opens nothing else; here is its SHA-256 fingerprint. It is
// checked before anything else runs, so nobody else can listen, or use up the free allowance by trying.
const BELL = '13a8bf6f4e21a0a306402a0e5f8fb2eb1b919930a5aa67ddaf251ab77964c2e4';

export default {
  async fetch(request, env) {
    const url = new URL(request.url), store = () => env.STORE.get(env.STORE.idFromName('shades'));
    if (KNOWN.test(url.pathname)) return store().fetch(request);
    const code = /^\/bell\/([0-9a-f]{32})$/.exec(url.pathname)?.[1];
    if (request.method !== 'GET' || !code || await sha256(code) !== (env.BELL ?? BELL)) return new Response('not found', {status: 404});
    const number = (name, most, other) => /^\d{1,9}$/.test(url.searchParams.get(name) ?? '') ? Math.min(most, Number(url.searchParams.get(name))) : other;
    const after = number('after', 1e9, 0), say = (o, status) => new Response(JSON.stringify(o), {status, headers: {'Content-Type': 'application/json', 'Cache-Control': 'no-store'}});
    let n;
    // an error, never a quick "no": a script that asks again at once would use up the day's free requests in hours
    try { n = await listen(store(), after, 1000 * number('wait', 50, 25)); } catch { return say({error: 'the bell is out of order, try again in a few seconds'}, 503); }
    return say({summoned: n > 0, n: n || after});
  },
};

// The number of the call, or 0 when none came in time. Only this script stays awake to wait, which costs nothing: the
// store has the other end of the line and sleeps.
async function listen(store, after, ms) {
  const r = await store.fetch('https://store/bell?after=' + after, {headers: {Upgrade: 'websocket'}}), line = r.webSocket;
  if (!line) {
    if (!r.ok) throw new Error('store: ' + r.status);
    return (await r.json()).n;                   // it is already ringing
  }
  line.accept();
  let stop;
  const n = await new Promise(done => {
    stop = setTimeout(() => done(0), ms);
    line.addEventListener('message', e => done(Number(e.data)));
    line.addEventListener('close', () => done(0));
    line.addEventListener('error', () => done(0));
  });
  clearTimeout(stop);
  try { line.close(1000); } catch { /* the store closed it first */ }
  return n;
}

async function sha256(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}
