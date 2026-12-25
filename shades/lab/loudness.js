// Turns a voice recording into a jaw track: 16-bit mono PCM in, one digit every 50 ms out, 0 shut to 4 wide.
// A prototype: nothing uses it yet. The watch project's make_track.py does the same steps and gives the same answer.

const BLOCK_MS = 20;      // loudness is measured over this much sound
const STEP_MS = 50;       // one digit for this much time; the watch cannot tick faster
const OPEN = 0.10;        // the mouth opens above this share of the loud parts ...
const SHUT = 0.06;        // ... and shuts below this one, so breath and hiss do not move it
const RELEASE_MS = 90;    // how slowly it closes; it opens at once
const POWER = 0.6;        // lifts the quieter sounds, or only the loudest vowels would show
const STICK = 0.6;        // a level is left only when the loudness is this far away from it (0.5 = no holding on)
const FLOOR = 0.005;      // softer than this is silence, even when the whole recording is that soft

export function jawTrack(pcm, rate) {
  const n = Math.floor(rate * BLOCK_MS / 1000 + 0.5);
  const count = Math.ceil(pcm.length / n);
  if (count === 0) return '';
  const loud = new Float64Array(count);
  for (let i = 0; i < pcm.length; i++) {
    const v = pcm[i] / 32768;
    loud[Math.floor(i / n)] += v * v;
  }
  for (let i = 0; i < count; i++) loud[i] = Math.sqrt(loud[i] / n);
  const top = Math.max(loud.slice().sort()[Math.ceil(0.95 * count) - 1], FLOOR);

  const fall = Math.exp(-BLOCK_MS / RELEASE_MS);
  const height = new Float64Array(count);
  let open = false, env = 0;
  for (let i = 0; i < count; i++) {
    const v = Math.min(loud[i] / top, 1);
    open = v > (open ? SHUT : OPEN);
    env = Math.max(open ? v : 0, env * fall);
    height[i] = env > SHUT ? 4 * env ** POWER : 0;
  }

  const steps = Math.ceil(count * BLOCK_MS / STEP_MS);
  const out = [];
  let now = 0;
  for (let k = 0; k < steps; k++) {
    let h = 0;                                                  // the blocks that begin inside this step
    for (let i = Math.ceil(k * STEP_MS / BLOCK_MS); i < count && i * BLOCK_MS < (k + 1) * STEP_MS; i++) h = Math.max(h, height[i]);
    if (h === 0) now = 0;
    else if (Math.abs(h - now) > STICK) now = Math.floor(h + 0.5);
    out.push(now);
  }
  out.push(0);                                                  // it always ends shut

  // a jaw that jumps for one step only looks like a fault: such a step takes the nearer neighbour's height
  for (let i = 1; i < out.length - 1; i++) {
    const a = out[i - 1], b = out[i], c = out[i + 1];
    if ((b > a && b > c) || (b < a && b < c)) out[i] = Math.abs(b - a) <= Math.abs(b - c) ? a : c;
  }
  return out.join('');
}
