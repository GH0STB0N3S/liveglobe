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

// Turns the reply into stories in the shape the news page already shows.
export function newsdataStories(json) {
  const results = Array.isArray(json?.results) ? json.results : [];
  return results.map((r) => {
    let host = r.source_id || 'newsdata';
    try { if (r.link) host = new URL(r.link).hostname.replace(/^www\./, ''); } catch { /* keep source id */ }
    return {
      title: r.title || 'Story',
      outlets: 1,
      domains: [host],
      url: r.link || '',
      seen: r.pubDate ? r.pubDate.slice(0, 10).replace(/-/g, '') : null,
      text: (r.description || '').replace(/<[^>]+>/g, '').trim(),
    };
  });
}
