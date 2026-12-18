// Opens the Lead Tracker page on this phone. The page is a password gate: its HTML is encrypted
// with AES-GCM 256, and the key comes from the password through PBKDF2 (SHA-256, 250,000 rounds).
// Everything here runs in the browser; the password and the decrypted page never leave the phone.

const ITERATIONS = 250000;

function bytes(b64) {
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

// Reads the three values the page keeps at the top of its script: salt (S), IV (I) and the encrypted page (D).
export function readPageBlobs(pageText) {
  const m = /const\s+S\s*=\s*"([^"]+)"\s*,\s*I\s*=\s*"([^"]+)"\s*,\s*D\s*=\s*"([^"]+)"/.exec(pageText);
  if (!m) throw new Error('tracker page format not recognised');
  return {S: m[1], I: m[2], D: m[3]};
}

// Derives the key from the password and decrypts the page. Throws if the password is wrong.
// Returns the key too, so the phone can keep the key (not the password) for later refreshes.
export async function openTracker(password, blobs) {
  const subtle = globalThis.crypto.subtle;
  const base = await subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  const key = await subtle.deriveKey(
    {name: 'PBKDF2', salt: bytes(blobs.S), iterations: ITERATIONS, hash: 'SHA-256'},
    base,
    {name: 'AES-GCM', length: 256},
    false,
    ['decrypt'],
  );
  const plain = await subtle.decrypt({name: 'AES-GCM', iv: bytes(blobs.I)}, key, bytes(blobs.D));
  return {html: new TextDecoder().decode(plain), key};
}

// Opens the page with a key saved earlier (no password needed).
export async function openWithKey(key, blobs) {
  const plain = await globalThis.crypto.subtle.decrypt({name: 'AES-GCM', iv: bytes(blobs.I)}, key, bytes(blobs.D));
  return new TextDecoder().decode(plain);
}
