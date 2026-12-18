// World news from The Guardian's Open Platform (developer key, non-commercial).
// Shows each story's headline, short summary and link. It does not copy article text.
const KEY_STORAGE = 'lg_guardian_key';

export function savedGuardianKey() {
  try { return localStorage.getItem(KEY_STORAGE) || ''; } catch { return ''; }
}
export function saveGuardianKey(key) {
  try { localStorage.setItem(KEY_STORAGE, key.trim()); } catch { /* blocked: key is asked again next time */ }
}

export function guardianUrl(key) {
  const q = new URLSearchParams({
    'api-key': key,
    section: 'world',
    'order-by': 'newest',
    'page-size': '12',
    'show-fields': 'trailText',
  });
  return `https://content.guardianapis.com/search?${q.toString()}`;
}

// Turns the Guardian's reply into stories in the same shape the news page already shows.
export function guardianStories(json) {
  const results = json?.response?.results || [];
  return results.map((r) => ({
    title: r.webTitle || 'Story',
    outlets: 1,
    domains: ['theguardian.com'],
    url: r.webUrl || '',
    seen: r.webPublicationDate ? r.webPublicationDate.slice(0, 10).replace(/-/g, '') : null,
    text: (r.fields?.trailText || '').replace(/<[^>]+>/g, '').trim(),
  }));
}
