// How often the deployed proxy's watch route answers: asks it for 5 squares every 30 s for N minutes, as 5
// watches would, and reports answers on the first try, answers after retries, and failures with their reason.
// Run by proxy-deploy.yml (workflow_dispatch, measure_minutes); the address comes in PROXY_URL and is never printed.
import {appendFile} from 'node:fs/promises';

const base = process.env.PROXY_URL;
const minutes = Number(process.argv[2] ?? 10);
const SQUARES = [['New York', 40, -74], ['Chicago', 41, -88], ['Nashville', 36, -87], ['Denver', 39, -105], ['Los Angeles', 33, -119]];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const per = new Map(SQUARES.map(([name]) => [name, {first: 0, retried: 0, failed: 0, ms: []}]));
const reasons = new Map();
const end = Date.now() + minutes * 60_000;
let rounds = 0;
while (Date.now() < end) {
  const started = Date.now();
  rounds += 1;
  await Promise.all(SQUARES.map(async ([name, lat, lon]) => {
    const s = per.get(name);
    const t0 = Date.now();
    try {
      const r = await fetch(`${base}/watch/t${lat}_${lon}.json`);
      const tries = Number(r.headers.get('X-Feed-Tries') ?? 1);
      const text = await r.text();
      s.ms.push(Date.now() - t0);
      if (r.status === 200) { if (tries > 1) s.retried += 1; else s.first += 1; return; }
      s.failed += 1;
      const why = `${r.status} ${text.slice(0, 40)}`;
      reasons.set(why, (reasons.get(why) ?? 0) + 1);
    } catch (e) {
      s.failed += 1;
      reasons.set(`no answer: ${e.message}`, (reasons.get(`no answer: ${e.message}`) ?? 0) + 1);
    }
  }));
  await sleep(Math.max(0, 30_000 - (Date.now() - started)));
}
const pct = (x, n) => (n ? ((100 * x) / n).toFixed(0) : '-') + '%';
const all = {first: 0, retried: 0, failed: 0, ms: []};
const rows = [];
for (const [name, s] of per) {
  const n = s.first + s.retried + s.failed;
  all.first += s.first; all.retried += s.retried; all.failed += s.failed; all.ms.push(...s.ms);
  rows.push(`| ${name} | ${n} | ${pct(s.first, n)} | ${pct(s.retried, n)} | ${pct(s.failed, n)} |`);
}
const n = all.first + all.retried + all.failed;
const ms = all.ms.sort((a, b) => a - b);
const out = [
  `Proxy watch route (adsb.lol), ${SQUARES.length} squares every 30 s for ${minutes} min (${rounds} rounds)`,
  '',
  '| square | asks | answered first try | answered after retry | failed |',
  '| --- | --- | --- | --- | --- |',
  ...rows,
  `| all | ${n} | ${pct(all.first, n)} | ${pct(all.retried, n)} | ${pct(all.failed, n)} |`,
  '',
  `Answer time: median ${ms.length ? ms[Math.floor(ms.length / 2)] : '-'} ms, slowest ${ms.length ? ms[ms.length - 1] : '-'} ms.`,
  `Failures: ${reasons.size ? [...reasons].map(([k, v]) => `${v} x ${k}`).join('; ') : 'none'}`,
].join('\n');
console.log(out);
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, out + '\n');
