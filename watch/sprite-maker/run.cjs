const {chromium} = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const root = __dirname;
const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, {'Content-Type': f.endsWith('.js') ? 'text/javascript' : 'text/html'}); r.end(b); }); }).listen(8791);
(async () => {
  const b = await chromium.launch({args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader']}); const p = await b.newPage();
  p.on('pageerror', e => console.log('ERR', e.message)); p.on('console', m => console.log('LOG', m.text()));
  await p.goto('http://localhost:8791/build.html'); await p.waitForFunction('window.ready', null, {timeout: 20000});
  const out = await p.evaluate(() => window.renderAll());
  fs.mkdirSync(path.join(root, 'out'), {recursive: true});
  for (const [k, v] of Object.entries(out)) fs.writeFileSync(path.join(root, 'out', k + '.png'), Buffer.from(v.split(',')[1], 'base64'));
  console.log(Object.keys(out).length, 'sheets'); await b.close(); srv.close();
})();
