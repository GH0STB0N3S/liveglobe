// Prototype, not used by the site: two spoken tricks for the watch.
//   drawWish   "I wish for a red rocket"  ->  a small picture the watch can paint
//   translate  "where is the station"     ->  the same in Spanish, as text and speech
// Both take {ai, bytes, budget}: ai is Cloudflare's AI binding, bytes the recording (Ogg/Opus or WAV), and budget is
// {now, limit, get, put}: the time in ms, the most neurons a UTC day may cost, and where the day's use is kept
// (get() gives {day, used} or nothing, put({day, used}) saves it). Nothing else is stored and nothing is logged.
import {filterPhoto} from '../store/filter.js';
import {clean} from '../store/text.js';

const EARS = '@cf/openai/whisper-large-v3-turbo';
const BRUSH = '@cf/black-forest-labs/flux-1-schnell';
const WORDS = '@cf/meta/m2m100-1.2b';
const MOUTH = '@cf/deepgram/aura-2-es';

export const MAX_AUDIO = 200 * 1024;
export const MAX_WISH = 200, MAX_SENTENCE = 140;    // letters
export const WAIT_MS = 20000;                       // a model slower than this has failed

// neurons for each call, estimated on the high side
export const cost = {
  hear: seconds => 47 * Math.max(0.25, seconds / 60),
  draw: () => 58,
  translate: text => 31 * 2 * Math.ceil(text.length / 3) / 1000,    // the words in and about as many out
  speak: text => 2727 * text.length / 1000,
};

// something the watch shows as it is, in at most 16 of its own letters
class Sorry extends Error {}

export async function drawWish({ai, bytes, budget, wait = WAIT_MS}) {
  return answer(async () => {
    const wish = subject(await hear(ai, bytes, budget, wait));
    if (wish.length > MAX_WISH) throw new Sorry('TOO LONG');
    if (!isFamilyFriendly(wish)) throw new Sorry('NOT THAT ONE');
    await reserve(budget, cost.draw());
    let r;
    try { r = await within(wait, ai.run(BRUSH, {prompt: wrap(wish), steps: 4})); } catch (e) {
      throw new Sorry(/nsfw|safety|flagged|moderat/i.test(e?.message) ? 'NOT THAT ONE' : 'NO PICTURE');
    }
    if (typeof r?.image !== 'string') throw new Sorry('NO PICTURE');
    let rows;
    try { rows = await filterPhoto(Uint8Array.from(atob(r.image), c => c.charCodeAt(0))); } catch { throw new Sorry('NO PICTURE'); }
    return {t: title(wish), l: 'AS YOU WISH', r: rows};
  });
}

// {e: what was heard, in the watch's capitals, s: the Spanish with its accents, ogg: the speech or null}
export async function translate({ai, bytes, budget, wait = WAIT_MS}) {
  return answer(async () => {
    const heard = await hear(ai, bytes, budget, wait);
    if (heard.length > MAX_SENTENCE) throw new Sorry('TOO LONG');
    await reserve(budget, cost.translate(heard));
    let s;
    try {
      const r = await within(wait, ai.run(WORDS, {text: heard, source_lang: 'en', target_lang: 'es'}));
      s = String(r?.translated_text ?? '').replace(/\s+/g, ' ').trim();
    } catch { s = ''; }
    // a translator that runs away repeats itself; the speech is paid by the letter, so that is not read out
    if (!s || s.length > MAX_SENTENCE * 2) throw new Sorry('NO WORDS');
    return {e: clean(heard, MAX_SENTENCE), s, ogg: await speak(ai, s, budget, wait)};
  });
}

async function answer(work) {
  try { return await work(); } catch (e) { return {x: e instanceof Sorry ? e.message : 'NO ANSWER'}; }
}

async function hear(ai, bytes, budget, wait) {
  const kind = String.fromCharCode(...bytes.subarray(0, 4));
  if (bytes.length < 200 || bytes.length > MAX_AUDIO || (kind !== 'OggS' && kind !== 'RIFF')) throw new Sorry('BAD RECORDING');
  // Counted by size, not by what the file says of itself: 1500 bytes a second is thinner than the watch records.
  await reserve(budget, cost.hear(bytes.length / 1500));
  let audio = '';
  for (let i = 0; i < bytes.length; i += 8192) audio += String.fromCharCode(...bytes.subarray(i, i + 8192));
  const r = await within(wait, ai.run(EARS, {audio: btoa(audio), language: 'en', vad_filter: true}));
  const text = String(r?.text ?? '').replace(/\s+/g, ' ').trim();
  if (!/[a-z0-9]/i.test(text)) throw new Sorry("DIDN'T HEAR YOU");
  return text;
}

// null when there is no speech: the watch then only shows the words
async function speak(ai, text, budget, wait) {
  try {
    await reserve(budget, cost.speak(text));
    const r = await within(wait, ai.run(MOUTH, {text, speaker: 'nestor', encoding: 'opus', container: 'ogg', bit_rate: 16000}));
    const ogg = typeof r?.audio === 'string' ? Uint8Array.from(atob(r.audio), c => c.charCodeAt(0))
      : new Uint8Array(await within(wait, (r instanceof Response ? r : new Response(r)).arrayBuffer()));
    return ogg[0] === 0x4F && ogg[1] === 0x67 ? ogg : null;    // "Og": anything else is an error message
  } catch { return null; }
}

// Counted before the call, so a failed one can never push the day over the limit.
export async function reserve(budget, neurons) {
  const day = new Date(budget.now()).toISOString().slice(0, 10);
  const spent = await budget.get();
  const used = (spent?.day === day ? spent.used : 0) + Math.ceil(neurons * 1.1);
  if (used > budget.limit) throw new Sorry('DAILY LIMIT');
  await budget.put({day, used});
}

async function within(ms, promise) {
  let id;
  const late = new Promise((_, no) => { id = setTimeout(() => no(new Error('too slow')), ms); });
  try { return await Promise.race([promise, late]); } finally { clearTimeout(id); }
}

// "Shades, I wish for a red rocket." -> "a red rocket"
export function subject(said) {
  const s = said.replace(/^(?:\s*(?:ok(?:ay)?|hey|please|shades|um|uh)\b[\s,.!]*)+/i, '')
    .replace(/^(?:(?:i\s+wish\s+(?:(?:i\s+had|for|to\s+see)\s+)?|i\s+(?:want|would\s+like)\s+(?:to\s+see\s+)?|i'd\s+like\s+(?:to\s+see\s+)?|(?:can\s+you\s+)?(?:draw|show|paint|make|give)\s+(?:me\s+)?))/i, '')
    .replace(/^(?:a\s+)?(?:picture|drawing|painting)\s+of\s+/i, '').replace(/[\s.!?]+$/, '').trim();
  return s || said;
}

// at most 12 letters, whole words where possible
export function title(wish) {
  const s = clean(wish, 80).replace(/^(A|AN|THE|SOME|MY) /, '').replace(/[.,!?]/g, '');
  if (s.length <= 12) return s;
  const cut = s.slice(0, 13).lastIndexOf(' ');
  const words = cut > 2 ? s.slice(0, cut) : s.slice(0, 12);
  return words.replace(/( (A|AN|THE|IN|ON|AT|OF|WITH|AND|TO|BY))+$/, '');
}

// A plain list of words, with their usual endings. It is blunt on purpose: a wrong "no" costs another try, a wrong
// "yes" a bad picture. The picture model has a check of its own after this one.
const NO = new RegExp('\\b(?:' + ['nudes?', 'nudity', 'naked', 'topless', 'undress\\w*', 'lingerie', 'sex\\w*', 'porn\\w*', 'erotic\\w*',
  'nsfw', 'fetish\\w*', 'boobs?', 'breasts?', 'penis\\w*', 'vagina\\w*', 'genital\\w*', 'orgy', 'strippers?', 'fuck\\w*', 'shit\\w*', 'bitch\\w*',
  'gore', 'gory', 'blood\\w*', 'bleeding', 'behead\\w*', 'decapitat\\w*', 'dismember\\w*', 'mutilat\\w*', 'corpses?', 'murder\\w*',
  'kill(?:s|ed|ing|ers?)?', 'tortur\\w*', 'massacre\\w*', 'suicid\\w*', 'self[- ]?harm\\w*', 'hang(?:ed|ing) (?:him|her|my)self',
  'rap(?:e|es|ed|ing|ists?)', 'molest\\w*', 'abus(?:e|es|ed|ing)', 'nazis?', 'swastikas?', 'hitler', 'terroris\\w*', 'cocaine', 'heroin',
  'meth', 'guns?', 'shoot(?:s|ing|ings)? (?:a |the |some)?(?:people|person|man|woman|child|kids?|school)'].join('|') + ')\\b', 'i');
export const isFamilyFriendly = text => !NO.test(text.normalize('NFKD').replace(/[\u0300-\u036f]/g, ''));

// The watch shows 96 x 66 dots in ten colours, so the picture has to be one big plain shape. Yellow, orange and red
// are the only colours that survive; everything else turns grey.
export const wrap = wish => `${wish}. One single big subject filling the frame, centred, simple bold shapes, thick clear outline, `
  + 'plain solid black background, strong bright light from the side, high contrast, white, silver, orange and yellow colours, '
  + 'flat vintage poster style, friendly, suitable for children, no text, no letters, no frame, no small details.';
