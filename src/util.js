// Small pure helpers shared by the feeds, the globe and the panel.

const HTML_ESCAPES = {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'};

// Escape text before it is placed in an HTML label.
export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);
}

// Number from any input, or the fallback when the input is not a finite number.
// Number(null) and Number('') are 0 in JavaScript, so those are rejected first.
export function toNumber(value, fallback) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') {
    return fallback;
  }
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function clamp(n, lo, hi) {
  return Math.min(hi, Math.max(lo, n));
}
