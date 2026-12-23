// Tries each feed in turn, 10 times 15 s apart, from the throwaway Cloudflare Worker (TRY_URL) and from this
// machine (a GitHub runner) at the same moment, and prints a table. The worker's address is never printed.
import {appendFile} from 'node:fs/promises';
import {FEEDS, tryFeed} from './worker.js';

const base = process.env.TRY_URL;
const ASKS = Number(process.argv[2] ?? 10);
const GAP_MS = 15_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rows = [];
for (const name of Object.keys(FEEDS)) {
  const cf = []; const gh = [];
  for (let i = 0; i < ASKS; i++) {
    const t = Date.now();
    const [a, b] = await Promise.all([
      fetch(`${base}/try/${name}`).then((r) => r.json()).catch((e) => ({status: 'worker failed', head: e.message})),
      tryFeed(name),
    ]);
    cf.push(a); gh.push(b);
    console.log(`${name} ${i + 1}: cloudflare ${a.status} ${a.planes ?? ''} ${a.head ?? ''} | github ${b.status} ${b.planes ?? ''}`);
    if (i < ASKS - 1) await sleep(Math.max(0, GAP_MS - (Date.now() - t)));
  }
  const ok = (xs) => xs.filter((x) => x.status === 200).length;
  const codes = (xs) => [...new Set(xs.map((x) => x.status))].join(', ');
  const med = (xs, k) => { const v = xs.filter((x) => x.status === 200).map((x) => x[k]).sort((p, q) => p - q); return v.length ? v[Math.floor(v.length / 2)] : '-'; };
  const why = cf.find((x) => x.status !== 200)?.head ?? '';
  rows.push(`| ${name} | ${ok(cf)}/${ASKS} (${codes(cf)}) | ${ok(gh)}/${ASKS} (${codes(gh)}) | ${med(cf, 'planes')} / ${med(gh, 'planes')} | ${med(cf, 'ms')} ms | ${why.replace(/\|/g, '/')} |`);
}
const out = [
  `Plane feeds asked for New York (30 nm), ${ASKS} times each, 15 s apart, from Cloudflare and from GitHub at once`,
  '',
  '| feed | answered from Cloudflare | answered from GitHub | planes (Cloudflare / GitHub) | Cloudflare answer time | first Cloudflare failure |',
  '| --- | --- | --- | --- | --- | --- |',
  ...rows,
].join('\n');
console.log('\n' + out);
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, out + '\n');
