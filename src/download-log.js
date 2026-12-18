// A log of each download attempt on this phone (time, source, result, status code), kept in local storage.
// It shows in Settings, so a failure can be traced to a time and a status code.
const KEY = 'lg_download_log';
const MAX = 40;

export function appendEntry(list, entry, max = MAX) {
  const next = [entry, ...list];
  return next.length > max ? next.slice(0, max) : next;
}

function storage() {
  try {
    return window.localStorage;
  } catch (e) {
    return null;
  }
}

export function readLog() {
  try {
    return JSON.parse(storage()?.getItem(KEY) || '[]');
  } catch (e) {
    return [];
  }
}

export function logDownload(entry) {
  const full = {at: Date.now(), ...entry};
  try {
    storage()?.setItem(KEY, JSON.stringify(appendEntry(readLog(), full)));
  } catch (e) {
    // Storage full or blocked: the log is best effort, so the download itself carries on.
  }
  return full;
}

// Fills the Settings box: last success per source, then the most recent attempts.
export function renderLog(host) {
  const entries = readLog();
  const lines = ['Downloads on this phone'];
  const sources = [...new Set(entries.map((e) => e.source))];
  for (const src of sources) {
    const last = entries.find((e) => e.source === src && e.ok);
    lines.push(`${src}: last success ${last ? new Date(last.at).toLocaleString() : 'never'}`);
  }
  if (!entries.length) lines.push('No downloads yet.');
  else lines.push('Recent attempts, newest first:');
  for (const e of entries.slice(0, 15)) {
    const status = e.status ? ` ${e.status}` : '';
    const detail = e.detail ? ` · ${e.detail}` : '';
    lines.push(`${new Date(e.at).toLocaleString()} · ${e.source} · ${e.ok ? 'ok' : 'failed'}${status}${detail}`);
  }
  host.replaceChildren(...lines.map((text) => {
    const d = document.createElement('div');
    d.className = 'row';
    d.textContent = text;
    return d;
  }));
}
