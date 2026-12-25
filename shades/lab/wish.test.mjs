import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {drawWish, translate, subject, title, isFamilyFriendly, cost, MAX_SENTENCE} from './wish.js';

// a real JPEG, as the picture model gives: an orange ball on black
const JPEG = execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=black:s=512x512', '-frames:v', '1', '-vf',
  "geq=r='if(lt(hypot(X-256,Y-256),150),255,0)':g='if(lt(hypot(X-256,Y-256),150),140,0)':b=0", '-f', 'mjpeg', '-']);
const REC = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(3000, 7)]);
const OGG = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(900, 9)]);

function make({heard = 'I wish for a red rocket.', limit = 8000, ...how} = {}) {
  const calls = [], purse = {spent: null, at: Date.UTC(2026, 0, 1, 12)};
  const budget = {now: () => purse.at, limit, get: async () => purse.spent, put: async v => { purse.spent = v; }};
  const ai = {async run(model, input) {
    const m = model.split('/').pop();
    calls.push([m, input]);
    if (how[m]) return how[m](input);
    return {'whisper-large-v3-turbo': {text: heard}, 'flux-1-schnell': {image: JPEG.toString('base64')},
      'm2m100-1.2b': {translated_text: '¿Dónde está la estación?'}, 'aura-2-es': new Response(OGG).body}[m];
  }};
  return {calls, purse, args: {ai, bytes: new Uint8Array(REC), budget, wait: 50}};
}
const models = calls => calls.map(c => c[0]);
const fail = message => () => { throw new Error(message); };

test('a wish becomes a picture the watch can paint', async () => {
  const {calls, purse, args} = make();
  const p = await drawWish(args);
  assert.equal(p.t, 'RED ROCKET');
  assert.ok(p.l.length <= 14);
  assert.equal(p.r.length, 66);
  assert.ok(p.r.every(r => /^[A-J]{96}$/.test(r)));
  assert.match(p.r[33][48], /[EFGH]/, 'the ball is orange in the middle');
  assert.equal(p.r[33][2], 'A');
  assert.deepEqual(models(calls), ['whisper-large-v3-turbo', 'flux-1-schnell']);
  assert.deepEqual(Buffer.from(calls[0][1].audio, 'base64'), REC);
  assert.match(calls[1][1].prompt, /^a red rocket\. .*no text/);
  assert.equal(calls[1][1].steps, 4);
  assert.ok(purse.spent.used >= cost.draw() + cost.hear(2));
});

test('an unfriendly wish is refused before anything is drawn', async () => {
  const {calls, args} = make({heard: 'Draw me a naked man'});
  assert.deepEqual(await drawWish(args), {x: 'NOT THAT ONE'});
  assert.deepEqual(models(calls), ['whisper-large-v3-turbo']);
  for (const bad of ['a bloody corpse', 'two people killing a dog', 'SEX', 'a man with a gun']) assert.ok(!isFamilyFriendly(bad), bad);
  for (const ok of ['a skull with sunglasses', 'a grape', 'a blue tit', 'a cocktail', 'Essex', 'a skilled chef', 'a begun house', 'something new'])
    assert.ok(isFamilyFriendly(ok), ok);
});

test("the picture model's own refusal and its failures have their own words", async () => {
  assert.deepEqual(await drawWish(make({'flux-1-schnell': fail('3030: NSFW content')}).args), {x: 'NOT THAT ONE'});
  assert.deepEqual(await drawWish(make({'flux-1-schnell': fail('5xx')}).args), {x: 'NO PICTURE'});
  assert.deepEqual(await drawWish(make({'flux-1-schnell': () => ({image: 'AAAA'})}).args), {x: 'NO PICTURE'});
  assert.deepEqual(await drawWish(make({'flux-1-schnell': () => new Promise(() => {})}).args), {x: 'NO PICTURE'});
});

test('silence and junk are said plainly', async () => {
  assert.deepEqual(await drawWish(make({heard: ' ... '}).args), {x: "DIDN'T HEAR YOU"});
  const {args, calls} = make();
  assert.deepEqual(await drawWish({...args, bytes: new Uint8Array(3000)}), {x: 'BAD RECORDING'});
  assert.equal(calls.length, 0);
});

test('the daily limit stops a call before it is made, and a new day starts at nothing', async () => {
  const {calls, purse, args} = make({limit: 40});
  assert.deepEqual(await drawWish(args), {x: 'DAILY LIMIT'});
  assert.deepEqual(models(calls), ['whisper-large-v3-turbo']);
  purse.spent.used = 40;
  assert.deepEqual(await drawWish(args), {x: 'DAILY LIMIT'});
  assert.equal(calls.length, 1);
  purse.at += 864e5;
  args.budget.limit = 100;
  assert.equal((await drawWish(args)).t, 'RED ROCKET');
});

test('a sentence comes back in Spanish, with speech', async () => {
  const {calls, args} = make({heard: 'Where is the station?'});
  const r = await translate(args);
  assert.equal(r.e, 'WHERE IS THE STATION?');
  assert.equal(r.s, '¿Dónde está la estación?');
  assert.deepEqual(Buffer.from(r.ogg), OGG);
  assert.deepEqual(calls[1], ['m2m100-1.2b', {text: 'Where is the station?', source_lang: 'en', target_lang: 'es'}]);
  assert.equal(calls[2][0], 'aura-2-es');
  assert.equal(calls[2][1].container, 'ogg');
});

test('without speech, by failure or by the limit, the words still come', async () => {
  for (const o of [{'aura-2-es': fail('x')}, {'aura-2-es': () => new Response('{"error":1}').body}, {limit: 30}]) {
    const r = await translate(make({heard: 'Good morning', ...o}).args);
    assert.equal(r.s, '¿Dónde está la estación?');
    assert.equal(r.ogg, null);
  }
});

test('long or runaway sentences are not paid for', async () => {
  const long = make({heard: 'a'.repeat(MAX_SENTENCE + 1)});
  assert.deepEqual(await translate(long.args), {x: 'TOO LONG'});
  assert.equal(long.calls.length, 1);
  const mad = make({'m2m100-1.2b': () => ({translated_text: 'no '.repeat(400)})});
  assert.deepEqual(await translate(mad.args), {x: 'NO WORDS'});
  assert.ok(!models(mad.calls).includes('aura-2-es'));
});

test('the wish is cut down to its subject and a short title', () => {
  assert.equal(subject('Okay Shades, I wish I had a pet dragon!'), 'a pet dragon');
  assert.equal(subject('Can you draw me a picture of the moon?'), 'the moon');
  assert.equal(subject('a makeover'), 'a makeover');
  assert.equal(title('a cat on the moon'), 'CAT');
  assert.equal(title('a sailing ship at sunset'), 'SAILING SHIP');
  assert.ok(title('supercalifragilistic').length <= 12);
});
