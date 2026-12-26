// A throwaway Cloudflare Worker: how long the speech models take to write a short command down. Deployed, used and
// deleted by .github/workflows/ears-try.yml; never kept running. Takes only recordings under 20 KB, and only with the
// word of the run, so it is of no use to anybody else.
const base64 = bytes => { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s); };
const EARS = {
  whisper: (ai, bytes) => ai.run('@cf/openai/whisper-large-v3-turbo', {audio: base64(bytes), language: 'en', vad_filter: true}).then(r => r.text),
  nova: (ai, bytes) => ai.run('@cf/deepgram/nova-3', {audio: {body: new Response(bytes).body, contentType: 'audio/ogg'}, language: 'en', smart_format: true})
    .then(r => r.results?.channels?.[0]?.alternatives?.[0]?.transcript ?? JSON.stringify(r).slice(0, 200)),
  tiny: (ai, bytes) => ai.run('@cf/openai/whisper-tiny-en', {audio: [...bytes]}).then(r => r.text),
};
export default {
  async fetch(request, env) {
    const m = new URL(request.url).pathname.match(/^\/try\/([a-z]+)$/);
    if (!m || !EARS[m[1]] || request.method !== 'POST' || request.headers.get('X-Word') !== env.WORD) return new Response('not found', {status: 404});
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.length > 20000) return new Response('too long', {status: 413});
    const t0 = Date.now();
    try { const text = await EARS[m[1]](env.AI, bytes); return Response.json({ms: Date.now() - t0, text}); }
    catch (e) { return Response.json({ms: Date.now() - t0, error: String(e.message).slice(0, 160)}); }
  },
};
