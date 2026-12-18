import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readPageBlobs, openTracker, openWithKey} from '../src/stops-crypto.js';

// Makes a page exactly the way the tracker does: PBKDF2 SHA-256 250,000 rounds, AES-GCM 256.
async function makePage(password, html) {
  const {subtle} = globalThis.crypto;
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const base = await subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  const key = await subtle.deriveKey({name: 'PBKDF2', salt, iterations: 250000, hash: 'SHA-256'}, base, {name: 'AES-GCM', length: 256}, false, ['encrypt']);
  const data = await subtle.encrypt({name: 'AES-GCM', iv}, key, new TextEncoder().encode(html));
  const b64 = (u8) => Buffer.from(u8).toString('base64');
  return `<script>(()=>{const S="${b64(salt)}",I="${b64(iv)}",D="${b64(new Uint8Array(data))}";})();</script>`;
}

test('reads the salt, IV and encrypted page from the page text', async () => {
  const page = await makePage('pw', '<p>x</p>');
  const blobs = readPageBlobs(page);
  assert.ok(blobs.S && blobs.I && blobs.D);
});

test('the right password opens the page', async () => {
  const page = await makePage('correct horse', '<main>stops here</main>');
  const {html} = await openTracker('correct horse', readPageBlobs(page));
  assert.equal(html, '<main>stops here</main>');
});

test('a wrong password is rejected', async () => {
  const page = await makePage('right', '<main>secret</main>');
  await assert.rejects(openTracker('wrong', readPageBlobs(page)));
});

test('a saved key opens the page again without the password', async () => {
  const page = await makePage('again', '<main>later</main>');
  const blobs = readPageBlobs(page);
  const {key} = await openTracker('again', blobs);
  assert.equal(await openWithKey(key, blobs), '<main>later</main>');
});

test('a page that is not a tracker page is refused', () => {
  assert.throws(() => readPageBlobs('<html>plain</html>'), /not recognised/);
});
