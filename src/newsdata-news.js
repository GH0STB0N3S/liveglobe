// World news from NewsData.io (free key; free results are delayed about 12 hours).
// Shows each story's headline, short description and link. It does not copy article text.
const KEY_STORAGE = 'lg_newsdata_key';

export function savedNewsKey() {
  try { return localStorage.getItem(KEY_STORAGE) || ''; } catch { return ''; }
}
export function saveNewsKey(key) {
  try { localStorage.setItem(KEY_STORAGE, key.trim()); } catch { /* blocked: key is asked again next time */ }
}

export function newsdataUrl(key) {
  const q = new URLSearchParams({apikey: key, category: 'top', language: 'en'});
  return `https://newsdata.io/api/1/latest?${q.toString()}`;
}

// Scripts other than Latin (Odia, Devanagari, Cyrillic, Arabic, CJK and so on). A story with any of them is skipped.
const NON_LATIN = /[\u0370-\u03FF\u0400-\u04FF\u0530-\u06FF\u0900-\u0DFF\u0E00-\u0E7F\u1100-\u11FF\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]/;

function keyOf(title) {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

// Turns the reply into stories in the shape the news page already shows.
// The same story from several outlets becomes one story with the outlet count added up.
export function newsdataStories(json) {
  const results = Array.isArray(json?.results) ? json.results : [];
  const byTitle = new Map();
  for (const r of results) {
    const title = (r.title || '').trim();
    const text = (r.description || '').replace(/<[^>]+>/g, '').trim();
    if (!title) continue;
    if (NON_LATIN.test(title) || NON_LATIN.test(text)) continue;
    if (r.language && String(r.language).toLowerCase() !== 'english') continue;
    let host = r.source_id || 'newsdata';
    try { if (r.link) host = new URL(r.link).hostname.replace(/^www\./, ''); } catch { /* keep source id */ }
    const key = keyOf(title);
    const seen = r.pubDate ? r.pubDate.slice(0, 10).replace(/-/g, '') : null;
    const have = byTitle.get(key);
    if (have) {
      if (!have.domains.includes(host)) { have.domains.push(host); have.outlets += 1; }
      if (!have.image && /^https:\/\//.test(r.image_url || '')) have.image = r.image_url;
      continue;
    }
    const image = /^https:\/\//.test(r.image_url || '') ? r.image_url : '';
    byTitle.set(key, {
      title,
      outlets: 1,
      domains: [host],
      url: r.link || '',
      seen,
      text,
      image,
    });
  }
  return [...byTitle.values()];
}
