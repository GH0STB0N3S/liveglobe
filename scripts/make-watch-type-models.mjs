// One-off: builds scripts/data/watch-type-models.json (ICAO type code -> index into MODELS) from the
// type list tar1090 ships (github.com/wiedehopf/tar1090-db, db/icao_aircraft_types2.js, gzip JSON of
// code -> [name, desc, wtc]; desc like L2J = landplane, 2 engines, jet; wtc L/M/H/J).
// Run: node scripts/make-watch-type-models.mjs path/to/icao_aircraft_types2.js
import {readFileSync, writeFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {modelForType, MODELS} from './watch-models.mjs';

const types = JSON.parse(gunzipSync(readFileSync(process.argv[2])).toString());
const out = {};
const count = {};
for (const [code, [name, desc, wtc]] of Object.entries(types)) {
  const m = modelForType(name, desc, wtc);
  if (m < 0) continue;
  out[code] = m;
  count[MODELS[m]] = (count[MODELS[m]] ?? 0) + 1;
}
writeFileSync(new URL('./data/watch-type-models.json', import.meta.url), JSON.stringify(out));
console.log(Object.keys(out).length, 'types', count);
