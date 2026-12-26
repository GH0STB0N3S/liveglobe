// asks every model for every recording, a few rounds, one after the other
import fs from 'node:fs';
const url = process.env.TRY_URL, word = process.env.WORD, rounds = Number(process.argv[2] ?? 2);
const files = fs.readdirSync(new URL('.', import.meta.url)).filter(f => f.endsWith('.ogg'));
const all = {};
for (let k = 0; k < rounds; k++) for (const f of files) for (const m of ['nova', 'whisper', 'tiny']) {
  const t0 = Date.now();
  const r = await fetch(`${url}/try/${m}`, {method: 'POST', headers: {'X-Word': word}, body: fs.readFileSync(new URL(f, import.meta.url))});
  const a = r.ok ? await r.json() : {error: r.status};
  (all[m] ??= []).push(a.ms ?? -1);
  console.log(m.padEnd(8), String(a.ms).padStart(6), 'ms', String(Date.now() - t0).padStart(6), 'ms with the way', f.slice(0, -4), '|', a.text ?? a.error);
  await new Promise(y => setTimeout(y, 1500));
}
for (const [m, t] of Object.entries(all)) console.log(m.padEnd(8), 'ms, sorted:', t.sort((a, b) => a - b).join(' '));
