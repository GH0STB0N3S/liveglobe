// how nova-3 writes the watch's commands down, and which of its options are taken
import fs from 'node:fs';
const url = process.env.TRY_URL, word = process.env.WORD;
const files = fs.readdirSync(new URL('.', import.meta.url)).filter(f => f.endsWith('.ogg')).sort();
const ask = async (f, more) => {
  const r = await fetch(`${url}/try/nova`, {method: 'POST', headers: {'X-Word': word, 'X-More': JSON.stringify(more)}, body: fs.readFileSync(new URL(f, import.meta.url))});
  const a = r.ok ? await r.json() : {error: r.status};
  console.log(String(a.ms).padStart(6), 'ms', f.slice(0, -4).padEnd(40), JSON.stringify(more).padEnd(70), '|', a.text ?? a.error);
  await new Promise(y => setTimeout(y, 1000));
};
for (const f of files) await ask(f, {smart_format: true});
await ask(files[0], {numerals: true, punctuate: true, mip_opt_out: true});
await ask(files[2], {smart_format: true, mip_opt_out: true, keyterm: 'stopwatch'});
