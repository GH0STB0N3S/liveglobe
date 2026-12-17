import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dispatch } from './worker.js';

const env = { GITHUB_TOKEN: 'test-token' };

test('dispatch starts aircraft-states on main with the token, and sends no location', async () => {
  let seen;
  const fake = async (url, init) => {
    seen = { url, init };
    return new Response(null, { status: 204 });
  };
  const status = await dispatch(env, fake);
  assert.equal(status, 204);
  assert.equal(seen.url, 'https://api.github.com/repos/GH0STB0N3S/liveglobe/actions/workflows/aircraft-states.yml/dispatches');
  assert.equal(seen.init.method, 'POST');
  assert.equal(seen.init.headers.Authorization, 'Bearer test-token');
  assert.deepEqual(JSON.parse(seen.init.body), { ref: 'main' });
  assert.ok(!/lat|lon|latitude|longitude/i.test(seen.url + seen.init.body), 'no position in the request');
});

test('dispatch throws when GitHub does not answer 204', async () => {
  const fake = async () => new Response('{"message":"Bad credentials"}', { status: 401 });
  await assert.rejects(dispatch(env, fake), /HTTP 401/);
});
