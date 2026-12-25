// Shades: what the assistant is doing right now, for one watch. Holds the latest status and the latest thing to
// show (a card or a filtered photo), nothing older, and forgets it after 15 minutes. Nothing is logged.
//   GET  /watch           (watch key)     the status and what to show
//   POST /status          (assistant key) {"state": "...", "card": {...}}
//   POST /photo?title=&note=  (assistant key) a JPEG; only the small filtered picture is kept
//   GET  /picture         (watch key)     the filtered picture, as rows of letters
// This file is public: it holds only SHA-256 fingerprints of the two random 256-bit keys.
import {filterPhoto} from './filter.js';

export const KEYS = {
  watch: 'cd77cde319c34b8834af450b6160b113be22315dce6e0da111ed8429c45e2201',
  assistant: '904af0e8d85668ed4ce1b9c2a4047f3fe9090716513df0e4fe7fbb46f6720399',
};
const STATES = ['idle', 'listening', 'thinking', 'talking'];
export const STALE_S = 30;         // a status older than this counts as idle
export const KEEP_S = 15 * 60;     // a card or photo is deleted after this
const MAX_JPEG = 3 * 1024 * 1024;

const json = (o, status = 200) => new Response(JSON.stringify(o), {
  status, headers: {'Content-Type': 'application/json', 'Cache-Control': 'no-store'},
});

export async function sha256(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// the watch's own letters only: capitals, digits, plain signs and the degree sign
export function clean(v, max) {
  if (v === undefined || v === null) return '';
  return String(v).normalize('NFKD').toUpperCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u2013\u2014]/g, '-')
    .replace(/[^\x20-\x5F\u00B0]/g, '').replace(/\s+/g, ' ').trim().slice(0, max).trim();
}

export function cleanCard(c) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) return null;
  const rows = (Array.isArray(c.rows) ? c.rows : []).slice(0, 3).filter(r => r && typeof r === 'object').map(r => {
    const p = typeof r.percent === 'number' && Number.isFinite(r.percent) ? r.percent : -1;
    return [clean(r.label, 9), clean(r.value, 9), p < 0 ? -1 : Math.min(100, Math.round(p))];
  }).filter(r => r[0] || r[1]);
  const card = {t: clean(c.title, 14), b: clean(c.big, 7), l: clean(c.label, 14), r: rows};
  return card.t || card.b || rows.length ? card : null;
}

export class ShadesStore {
  constructor(ctx, env, keys = KEYS, now = () => Date.now()) {
    this.db = ctx.storage;
    this.keys = keys;
    this.now = now;
  }

  async fetch(request) {
    const {pathname, searchParams} = new URL(request.url);
    const want = pathname === '/watch' || pathname === '/picture' ? ['GET', this.keys.watch] : ['POST', this.keys.assistant];
    const sent = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get('Authorization') || '');
    if (!sent || await sha256(sent[1]) !== want[1]) return json({error: 'wrong or missing key'}, 401);
    if (request.method !== want[0]) return json({error: want[0] + ' only'}, 405);
    if (pathname === '/watch') return this.watch();
    if (pathname === '/picture') return this.picture();
    if (pathname === '/status') return this.status(request);
    if (pathname === '/photo') return this.photo(request, searchParams);
    return json({error: 'not found'}, 404);
  }

  async watch() {
    const st = await this.db.get('state');
    const show = await this.db.get('show');
    const now = this.now();
    const fresh = st && now - st.at < STALE_S * 1000;
    const out = {s: fresh ? st.state : 'idle'};
    if (show && now - show.at < KEEP_S * 1000) {
      out.n = show.n;
      out.a = Math.round((now - show.at) / 1000);
      if (show.card) out.c = show.card;
      if (show.photo) out.p = show.photo;
    }
    return json(out);
  }

  async status(request) {
    const text = await request.text();
    if (text.length > 4000) return json({error: 'too long (4000 characters at most)'}, 413);
    let b;
    try { b = JSON.parse(text); } catch { return json({error: 'not JSON'}, 400); }
    if (!b || !STATES.includes(b.state)) return json({error: 'state must be one of: ' + STATES.join(', ')}, 400);
    if (b.card !== undefined) {
      const card = cleanCard(b.card);
      if (!card) return json({error: 'card needs a title, a big value or rows'}, 400);
      await this.show({card});
    }
    await this.db.put('state', {state: b.state, at: this.now()});
    return json({ok: true});
  }

  async photo(request, q) {
    if (Number(request.headers.get('Content-Length')) > MAX_JPEG) return json({error: 'over 3 MB'}, 413);
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.length > MAX_JPEG) return json({error: 'over 3 MB'}, 413);
    let rows;
    try { rows = await filterPhoto(bytes); } catch (e) { return json({error: 'photo refused: ' + e.message}, 400); }
    await this.db.put('picture', rows);
    await this.show({photo: {t: clean(q.get('title'), 12), l: clean(q.get('note'), 14)}});
    await this.db.put('state', {state: 'idle', at: this.now()});
    return json({ok: true});
  }

  // the newest thing to show replaces the last one; the alarm deletes it
  async show(what) {
    const n = ((await this.db.get('count')) || 0) + 1;
    await this.db.put('count', n);
    if (!what.photo) await this.db.delete('picture');
    await this.db.put('show', {...what, n, at: this.now()});
    await this.db.setAlarm(this.now() + KEEP_S * 1000);
  }

  async alarm() { await this.db.delete('show'); await this.db.delete('picture'); await this.db.delete('state'); }

  async picture() {
    const show = await this.db.get('show');
    const rows = await this.db.get('picture');
    if (!show?.photo || !rows || this.now() - show.at >= KEEP_S * 1000) return json({error: 'no picture'}, 404);
    return json({n: show.n, r: rows});
  }
}

export default {fetch: () => new Response('not found', {status: 404})};
