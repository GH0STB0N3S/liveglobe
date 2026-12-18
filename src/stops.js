// Reads the Lead Tracker's stop list from the decrypted page and sorts it into zones.
// Fields per stop: tab, company, full, address, city, state, zip, phone, cid, first, last, title,
// email, cphone, interest (Y, N or ""), date, note, incw, heat (hot, warm, cold, ni; some stops only),
// photos (list of {id, cap, date}; some stops only).
// Phone, contact and email fields are never kept.

// The stop list the page keeps: a JSON array of stop objects, named DATA or STOPS in the page script.
export function readStopList(pageHtml) {
  const m = /(?:const|let|var)\s+(?:DATA|STOPS|stops)\s*=\s*(\[[\s\S]*?\])\s*;/.exec(pageHtml);
  if (!m) throw new Error('stop list not found in the tracker page');
  const list = JSON.parse(m[1]);
  if (!Array.isArray(list)) throw new Error('stop list is not a list');
  return list;
}

// Zones: Leads (interest Y), Not interested (N), and Unsorted (blank, until fixed in the tracker).
export function zoneOf(stop) {
  const v = String(stop.interest ?? '').trim().toUpperCase();
  if (v === 'Y') return 'lead';
  if (v === 'N') return 'no';
  return 'unsorted';
}

// One address line for geocoding. Empty when the stop has no usable address.
export function addressOf(stop) {
  const a = String(stop.address ?? '').trim();
  if (!a || a.toUpperCase() === 'NO ADDRESS') return '';
  return [a, stop.city, stop.state, stop.zip].map((x) => String(x ?? '').trim()).filter(Boolean).join(', ');
}

// Turns the page's stops into map-ready records. Stops without an address are returned separately.
// Only the fields the map needs are kept: no phone, contact or email.
export function sortStops(list) {
  const mapped = [];
  const noAddress = [];
  for (const s of list) {
    const rec = {
      id: `${s.tab ?? ''}:${s.cid ?? s.full ?? s.company ?? ''}`,
      name: s.company || s.full || 'Stop',
      zone: zoneOf(s),
      heat: s.heat || null,
      date: s.date || null,
      note: s.note || '',
      address: addressOf(s),
      // Coordinates from the tracker, when it has them (decimal degrees).
      lat: Number.isFinite(Number(s.lat)) && s.lat !== null && s.lat !== '' ? Number(s.lat) : undefined,
      lng: Number.isFinite(Number(s.lng)) && s.lng !== null && s.lng !== '' ? Number(s.lng) : undefined,
    };
    if (rec.address || rec.lat !== undefined) mapped.push(rec); else noAddress.push(rec);
  }
  return {mapped, noAddress};
}
