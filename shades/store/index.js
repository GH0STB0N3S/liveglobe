// What Cloudflare runs: the store and its sound codec. The codec comes in here, because Node, which runs the tests,
// cannot import a .wasm file.
import codec from './codec/codec.wasm';
import {ShadesStore as Store} from './worker.js';
import {speech} from './sound.js';

export {default} from './worker.js';
export class ShadesStore extends Store {
  constructor(ctx, env) { super(ctx, env, {speech: (file, plain) => speech(file, codec, plain)}); }
}
