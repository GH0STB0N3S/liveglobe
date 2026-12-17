// Cloudflare Worker (cron only): every 5 minutes, starts the aircraft-states workflow on GitHub.
// It sends no location: the request only names the repo and workflow. GITHUB_TOKEN is a Cloudflare
// secret (fine-grained token, Actions write on this repo only). No public endpoint.

const REPO = 'GH0STB0N3S/liveglobe';
const WORKFLOW = 'aircraft-states.yml';

export async function dispatch(env, fetchImpl = fetch) {
  const url = `https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW}/dispatches`;
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'liveglobe-refresh',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ ref: 'main' }),
  });
  if (res.status !== 204) throw new Error(`aircraft-states dispatch failed: HTTP ${res.status}`);
  return res.status;
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(dispatch(env));
  },
  async fetch() {
    return new Response('not found', { status: 404 });
  },
};
