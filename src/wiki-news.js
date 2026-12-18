// World news from Wikipedia's "Current events" portal, loaded the same way as a Wikipedia article.
// Text is from Wikipedia, licensed CC BY-SA; the app shows it with that credit.

// The portal has one page per day, e.g. "Portal:Current events/2026 December 18" (UTC date).
export function currentEventsUrl(date = new Date()) {
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const page = `Portal:Current events/${date.getUTCFullYear()} ${months[date.getUTCMonth()]} ${date.getUTCDate()}`;
  return `https://en.wikipedia.org/w/api.php?action=parse&page=${encodeURIComponent(page)}&prop=text&format=json&formatversion=2&origin=*`;
}

// Pulls each list item out of the page HTML: its text, and its first outside link.
export function parseCurrentEvents(html) {
  const items = [];
  const re = /<li[^>]*>([\s\S]*?)<\/li>/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    const body = m[1];
    const link = /href="(https?:\/\/(?!en\.wikipedia\.org)[^"]+)"/.exec(body);
    const text = body
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
      .replace(/\s+/g, ' ')
      .trim();
    if (text.length < 40) continue; // skip headings and empty items
    items.push({text, url: link ? link[1] : ''});
  }
  return items;
}
