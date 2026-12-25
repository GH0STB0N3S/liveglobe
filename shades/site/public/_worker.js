// The public door: passes the four known paths to the store, answers everything else itself.
const KNOWN = /^\/(watch|status|photo|i\/[0-9a-f]{32}\.png)$/;
export default {
  async fetch(request, env) {
    if (!KNOWN.test(new URL(request.url).pathname)) return new Response('not found', {status: 404});
    return env.STORE.get(env.STORE.idFromName('shades')).fetch(request);
  },
};
