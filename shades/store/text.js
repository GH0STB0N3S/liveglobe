// Shared by worker.js and voice.js: the JSON answer, and text and cards cut to what the watch can draw.
export const json = (o, status = 200) => new Response(JSON.stringify(o), {
  status, headers: {'Content-Type': 'application/json', 'Cache-Control': 'no-store'},
});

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
