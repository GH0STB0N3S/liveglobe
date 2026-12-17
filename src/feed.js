// Fetches one JSON feed with a timeout and a cancel signal.
// Every failure becomes a FeedError with a message the panel can show.

export class FeedError extends Error {
  constructor(message) {
    super(message);
    this.name = 'FeedError';
  }
}

export async function fetchJSON(url, {signal, headers = {}, timeoutMs = 10_000, fetchImpl = fetch} = {}) {
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), timeoutMs);
  const onCancel = () => timeout.abort();
  signal?.addEventListener('abort', onCancel, {once: true});

  try {
    const res = await fetchImpl(url, {headers: {Accept: 'application/json', ...headers}, signal: timeout.signal});
    if (!res.ok) throw new FeedError(`HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    if (err instanceof FeedError) throw err;
    if (timeout.signal.aborted) {
      throw new FeedError(signal?.aborted ? 'cancelled' : `timed out after ${timeoutMs} ms`);
    }
    // A browser reports a blocked or CORS-refused request as a generic TypeError.
    throw new FeedError(`request failed (${err.message}); the site may not allow browser access`);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onCancel);
  }
}
