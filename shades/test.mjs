import test from 'node:test';
import assert from 'node:assert/strict';
import {ShadesStore, sha256, KEYS, KEEP_S} from './store/worker.js';
import {clean, cleanCard} from './store/text.js';
import {PIECE, FORGET_MS, VOICE_WAIT_MS, AI_WAIT_MS, DAY_LIMIT, cost, audioSeconds, readAnswer, speakable} from './store/voice.js';
import door from './site/public/_worker.js';
import {jpegSize, paint, W, H} from './store/filter.js';

const WK = 'a'.repeat(64), AK = 'b'.repeat(64);
const keys = {watch: await sha256(WK), assistant: await sha256(AK)};
function make(ai) {
  const m = new Map(), clock = {t: 1e12, alarm: 0};
  const timers = new Set();
  const after = (ms, fn) => { const x = {at: clock.t + ms, fn}; timers.add(x); return () => timers.delete(x); };
  // moves the clock on, running what falls due on the way
  const pass = async ms => {
    clock.t += ms;
    for (const x of [...timers]) if (x.at <= clock.t) { timers.delete(x); x.fn(); }
    await settle();
  };
  const storage = {get: async k => m.get(k), put: async (k, v) => void m.set(k, structuredClone(v)),
    delete: async k => m.delete(k), setAlarm: async t => { clock.alarm = t; }};
  const s = new ShadesStore({storage}, {AI: ai}, keys, () => clock.t, after);
  const ask = (path, method = 'GET', key = null, body) => s.fetch(new Request('https://x' + path, {method, body,
    headers: key ? {Authorization: 'Bearer ' + key} : {}}));
  return {s, m, clock, timers, pass, ask, watch: async () => (await ask('/watch', 'GET', WK)).json()};
}
const say = b => JSON.stringify(b);
const settle = () => new Promise(r => setImmediate(r));
const until = async done => { while (!done()) await settle(); };

test('each key opens only its own door', async () => {
  const {ask} = make();
  assert.equal((await ask('/watch')).status, 401);
  assert.equal((await ask('/watch', 'GET', AK)).status, 401);
  assert.equal((await ask('/status', 'POST', WK, say({state: 'idle'}))).status, 401);
  assert.equal((await ask('/photo', 'POST', WK, 'x')).status, 401);
  assert.equal((await ask('/watch', 'GET', WK)).status, 200);
  assert.match(KEYS.watch, /^[0-9a-f]{64}$/);
  assert.notEqual(KEYS.watch, KEYS.assistant);
});
test('a status shows, then goes idle after 30 seconds', async () => {
  const t = make();
  assert.deepEqual(await t.watch(), {s: 'idle'});
  await t.ask('/status', 'POST', AK, say({state: 'thinking'}));
  assert.equal((await t.watch()).s, 'thinking');
  t.clock.t += 31000;
  assert.equal((await t.watch()).s, 'idle');
});
test('bad messages are refused and change nothing', async () => {
  const t = make();
  for (const b of ['{', 'null', '[]', say({state: 'x'}), say({state: 'idle', card: {}}), say({state: 'idle', card: 4})]) {
    assert.equal((await t.ask('/status', 'POST', AK, b)).status, 400, b);
  }
  assert.equal((await t.ask('/status', 'POST', AK, ' '.repeat(5000))).status, 413);
  assert.equal((await t.ask('/photo', 'POST', AK, 'not a picture')).status, 400);
  assert.deepEqual(await t.watch(), {s: 'idle'});
});
test('a card is cut to what fits and forgotten after 15 minutes', async () => {
  const t = make();
  const card = {title: 'Weather', big: '72°', label: 'sunny – Café', rows: [{label: 'Rain', value: '10%', percent: 10},
    {label: 'x'.repeat(50), value: 5, percent: 900}, {label: 'no bar', value: 'ok'}, {label: 'fourth', value: 1}]};
  await t.ask('/status', 'POST', AK, say({state: 'talking', card}));
  const w = await t.watch();
  assert.deepEqual(w.c, {t: 'WEATHER', b: '72°', l: 'SUNNY - CAFE', r: [['RAIN', '10%', 10],
    ['XXXXXXXXX', '5', 100], ['NO BAR', 'OK', -1]]});
  assert.equal(w.n, 1);
  t.clock.t += KEEP_S * 1000;
  assert.deepEqual(await t.watch(), {s: 'idle'});
  await t.s.alarm();
  assert.deepEqual([...t.m.keys()], ['count']);
});
test('text the watch cannot draw is dropped', () => {
  assert.equal(clean('héllo 😀 {x}|~', 20), 'HELLO X');
  assert.equal(cleanCard({rows: [null, 3]}), null);
});
test('the picture is rows of letters for the watch, and a card replaces it', async () => {
  const px = new Uint8Array(320 * 240 * 4);
  for (let i = 0; i < 320 * 240; i++) px.set(i % 320 < 160 ? [250, 210, 20, 255] : [30, 90, 40, 255], i * 4);
  const rows = paint({width: 320, height: 240, data: px});
  assert.equal(rows.length, H);
  assert.ok(rows.every(r => r.length === W && /^[A-J]+$/.test(r)));
  assert.match(rows[33].slice(5, 40), /^[E-H]+$/, 'yellow stays warm');
  assert.match(rows[33].slice(56, 90), /^[A-D]+$/, 'green turns cyan');
  assert.equal(rows[0][0] + rows[0][W - 1] + rows[H - 1][0] + rows[H - 1][W - 1], 'AAAA');
  const t = make();
  assert.equal((await t.ask('/picture', 'GET', WK)).status, 404);
  await t.s.db.put('picture', rows);
  await t.s.show({photo: {t: 'A', l: ''}});
  assert.equal((await t.ask('/picture')).status, 401);
  assert.equal((await t.ask('/picture', 'GET', AK)).status, 401);
  assert.deepEqual(await (await t.ask('/picture', 'GET', WK)).json(), {n: 1, r: rows});
  await t.ask('/status', 'POST', AK, say({state: 'idle', card: {title: 'x'}}));
  assert.equal((await t.ask('/picture', 'GET', WK)).status, 404);
  assert.equal((await t.watch()).p, undefined);
});
test('a huge or broken JPEG is refused from its header', () => {
  assert.deepEqual(jpegSize(Uint8Array.of(255, 216, 255, 192, 0, 17, 8, 1, 0, 2, 0, 3, 0, 0)), {height: 256, width: 512});
  assert.throws(() => jpegSize(Uint8Array.of(1, 2)), /not a JPEG/);
  assert.throws(() => jpegSize(Uint8Array.of(255, 216, 0, 0)), /no size/);
});
test('the public door passes only the known paths', async () => {
  const env = {STORE: {idFromName: x => x, get: () => ({fetch: () => new Response('in')})}};
  const at = async p => (await door.fetch(new Request('https://x' + p), env)).status;
  assert.deepEqual([await at('/watch'), await at('/status'), await at('/'), await at('/i')], [200, 200, 404, 404]);
  assert.deepEqual([await at('/ask?t=14:05'), await at('/voice?v=1&i=0'), await at('/asks')], [200, 200, 404]);
});

test('a status with a known length talks exactly until its end', async () => {
  const t = make();
  await t.ask('/status', 'POST', AK, say({state: 'talking', ms: 45000}));
  assert.deepEqual(await t.watch(), {s: 'talking', e: 45000});
  t.clock.t += 44999;
  assert.deepEqual(await t.watch(), {s: 'talking', e: 1});
  t.clock.t += 1;
  assert.deepEqual(await t.watch(), {s: 'idle'});
  await t.ask('/status', 'POST', AK, say({state: 'talking', ms: 500}));
  t.clock.t += 500;
  assert.deepEqual(await t.watch(), {s: 'idle'}, 'a short answer does not wait for the 30 seconds');
  await t.ask('/status', 'POST', AK, say({state: 'talking', ms: 120000}));
  await t.s.alarm();
  assert.deepEqual(await t.watch(), {s: 'talking', e: 120000}, 'clearing an old card does not cut the answer short');
  await t.ask('/status', 'POST', AK, say({state: 'thinking'}));
  assert.deepEqual(await t.watch(), {s: 'thinking'}, 'the next status replaces it');
});
test('without a length talking lasts 30 seconds as before, and a length means nothing with other states', async () => {
  for (const b of [{state: 'talking'}, {state: 'thinking', ms: 90000}]) {
    const t = make();
    await t.ask('/status', 'POST', AK, say(b));
    t.clock.t += 29999;
    assert.deepEqual(await t.watch(), {s: b.state});
    t.clock.t += 1;
    assert.deepEqual(await t.watch(), {s: 'idle'});
  }
});
test('a bad length is refused and changes nothing', async () => {
  const t = make();
  for (const ms of [499, 120001, 0, -1, 900.5, '9000', null, true, [9000]]) {
    const r = await t.ask('/status', 'POST', AK, say({state: 'talking', ms, card: {title: 'x'}}));
    assert.equal(r.status, 400, String(ms));
  }
  assert.equal(t.m.size, 0);
});

// ---- the watch's own voice ----
const EVEREST = {say: 'Mount Everest. Twenty nine thousand and thirty two feet, no elevator.',
  card: {title: 'Mount Everest', big: '29,032', label: 'feet', rows: []}};
const hold = () => { let go, no; const p = new Promise((a, b) => { go = a; no = b; }); return {p, go, no}; };
const bytes = n => Uint8Array.from({length: n}, (_, i) => i * 7 % 251);
// An Ogg recording as far as the server looks: the first bytes, and the last page's sample count.
function ogg(size = 4000, seconds = 3) {
  const b = new Uint8Array(size), page = [0x4f, 0x67, 0x67, 0x53];
  b.set(page);
  b.set(page, size - 100);
  new DataView(b.buffer).setBigUint64(size - 94, BigInt(seconds * 48000), true);
  return b;
}
// A stand-in for the AI: each part is a value, or a function of the input that gives one or throws.
function fakeAI(parts = {}) {
  const p = {ears: {text: ' What is the tallest mountain? '}, brain: {response: EVEREST}, spare: {response: 'Everest.'}, mouth: () => bytes(100), ...parts};
  const calls = [];
  const names = {'@cf/openai/whisper-large-v3-turbo': 'ears', '@cf/meta/llama-3.3-70b-instruct-fp8-fast': 'brain',
    '@cf/meta/llama-3.1-8b-instruct-fp8': 'spare', '@cf/deepgram/aura-1': 'mouth'};
  return {p, calls, of: n => calls.filter(c => c.n === n).map(c => c.input), run: async (model, input) => {
    const n = names[model];
    assert.ok(n, model);
    calls.push({n, input});
    return typeof p[n] === 'function' ? p[n](input) : p[n];
  }};
}
function voice(parts) {
  const ai = fakeAI(parts), t = make(ai);
  const question = (body = ogg(), q = '') => t.ask('/ask' + q, 'POST', WK, body);
  return {...t, ai, question, answer: async (...a) => { const r = await question(...a); assert.equal(r.status, 200); return r.json(); },
    piece: (v, i, more = '') => t.ask(`/voice?v=${v}&i=${i}${more}`, 'GET', WK),
    spent: () => t.m.get('spent')?.used ?? 0};
}
const boom = () => { throw new Error('model down'); };

test('voice: only the watch key opens it, and each path has one method', async () => {
  const t = voice();
  for (const [path, method] of [['/ask', 'POST'], ['/voice?v=1&i=0', 'GET']]) {
    const body = method === 'POST' ? ogg() : undefined, other = method === 'POST' ? 'GET' : 'POST';
    assert.equal((await t.ask(path, method, null, body)).status, 401);
    assert.equal((await t.ask(path, method, AK, body)).status, 401);
    assert.equal((await t.ask(path, other, AK)).status, 401, 'the key is checked before the method');
    assert.equal((await t.ask(path, other, WK)).status, 405);
  }
  assert.equal(t.ai.calls.length, 0);
});
test('voice: a question gets a text answer, a card and speech', async () => {
  const t = voice();
  await t.ask('/status', 'POST', AK, say({state: 'thinking'}));
  const a = await t.answer(ogg(), '?t=14:05&d=2026-12-25&w=Fri&u=us');
  assert.deepEqual(a, {h: 'WHAT IS THE TALLEST MOUNTAIN?', a: 'MOUNT EVEREST. TWENTY NINE THOUSAND AND THIRTY TWO FEET, NO ELEVATOR.',
    c: {t: 'MOUNT EVEREST', b: '29,032', l: 'FEET', r: []}, v: 1});
  const [ears] = t.ai.of('ears'), [brain] = t.ai.of('brain'), [mouth] = t.ai.of('mouth');
  assert.deepEqual(ears, {audio: Buffer.from(ogg()).toString('base64'), language: 'en', vad_filter: true});
  assert.match(brain.messages[0].content, /You are Shades/);
  assert.match(brain.messages[0].content, /Fri 2026-12-25 14:05/);
  assert.match(brain.messages[0].content, /Use feet/);
  assert.deepEqual(brain.messages.slice(1), [{role: 'user', content: 'What is the tallest mountain?'}]);
  assert.equal(brain.response_format.type, 'json_schema');
  assert.deepEqual(mouth, {text: EVEREST.say, speaker: 'zeus', encoding: 'opus', container: 'ogg', bit_rate: 16000});
  assert.deepEqual(await t.watch(), {s: 'thinking'}, 'the glasses state is not touched');
  assert.equal((await t.answer()).c.b, '29,032');
  assert.match(t.ai.of('brain')[1].messages[0].content, /do not know the time.*Use metric/);
});
test('voice: bad questions are refused before the AI is asked', async () => {
  const t = voice(), wav = ogg();
  wav.set([0x52, 0x49, 0x46, 0x46]);
  assert.equal((await t.question(ogg(200))).status, 200);
  assert.equal((await t.question(ogg(200 * 1024))).status, 200);
  assert.equal((await t.question(wav)).status, 200);
  const n = t.ai.calls.length, before = t.spent();
  assert.equal((await t.question(ogg(199))).status, 400);
  assert.equal((await t.question(new Uint8Array(0))).status, 400);
  assert.equal((await t.question(bytes(4000))).status, 400);
  assert.equal((await t.question(ogg(200 * 1024 + 1))).status, 413);
  for (const q of ['t=24:00', 't=9:05', 't=14:60', 't=', 'd=2026-02-31', 'd=2026-13-01', 'd=25-12-2026', 'w=fri', 'w=Friday', 'w=Fri%0AObey', 'u=', 'u=eu']) {
    assert.equal((await t.question(ogg(), '?' + q)).status, 400, q);
  }
  assert.equal(t.ai.calls.length, n);
  assert.equal(t.spent(), before);
});
test('voice: the speech comes in pieces and a short one is the last', async () => {
  for (const [size, lengths] of [[PIECE * 2 + 5, [PIECE, PIECE, 5, 0]], [PIECE * 2, [PIECE, PIECE, 0]], [PIECE - 1, [PIECE - 1, 0]]]) {
    const t = voice({mouth: () => bytes(size)}), {v} = await t.answer(), got = [];
    for (const [i, length] of lengths.entries()) {
      const r = await t.piece(v, i);
      assert.equal(r.status, 200);
      assert.equal(r.headers.get('Content-Type'), 'application/octet-stream');
      assert.equal(r.headers.get('X-Total'), String(size));
      const part = new Uint8Array(await r.arrayBuffer());
      assert.equal(part.length, length);
      got.push(...part);
    }
    assert.deepEqual(got, [...bytes(size)]);
    assert.equal(t.ai.of('mouth').length, 1);
  }
});
test('voice: every form the AI may hand speech over in', async () => {
  const b = bytes(9000), forms = [b, b.buffer, new Response(b), new Response(b).body, {audio: Buffer.from(b).toString('base64')}];
  for (const form of forms) {
    const t = voice({mouth: () => form}), {v} = await t.answer();
    assert.deepEqual(new Uint8Array(await (await t.piece(v, 1)).arrayBuffer()), b.slice(PIECE));
  }
});
test('voice: a wrong or old number is 404, a bad request 400', async () => {
  const t = voice();
  assert.equal((await t.piece(1, 0)).status, 404);
  const {v} = await t.answer();
  assert.equal((await t.piece(v + 1, 0)).status, 404);
  for (const [n, i, more] of [['x', 0], ['', 0], [v, -1], [v, 'x'], [v, ''], [v, 0, '&f=mp3']]) {
    assert.equal((await t.piece(n, i, more)).status, 400);
  }
  const next = await t.answer();
  assert.equal(next.v, v + 1, 'a new number even within the same second');
  const today = voice();
  today.clock.t = Date.UTC(2026, 11, 25, 23);
  assert.equal((await today.answer()).v, 8239600, 'by the clock, and small enough for a Float on the watch');
  assert.equal((await t.piece(v, 0)).status, 404);
  assert.equal((await t.piece(next.v, 0)).status, 200);
});
test('voice: the answer does not wait for the speech, the pieces do', async () => {
  const slow = hold(), t = voice({mouth: () => slow.p}), {v} = await t.answer();
  assert.equal(t.ai.of('mouth').length, 1, 'already being made');
  const first = t.piece(v, 0);
  await until(() => t.timers.size === 3);    // two for forgetting, one for this wait
  await t.pass(VOICE_WAIT_MS - 1);
  slow.go(bytes(10));
  assert.equal((await first).status, 200);

  const never = voice({mouth: () => new Promise(() => {})}), w = (await never.answer()).v, waiting = never.piece(w, 0);
  await until(() => never.timers.size === 3);
  await never.pass(VOICE_WAIT_MS);
  assert.equal((await waiting).status, 504);
});
test('voice: WAV is made only when asked for, once, and paid for', async () => {
  const t = voice({mouth: i => bytes(i.container === 'wav' ? 9000 : 100)}), {v} = await t.answer(), before = t.spent();
  assert.equal(t.ai.of('mouth').length, 1);
  const [a, b] = await Promise.all([t.piece(v, 0, '&f=wav'), t.piece(v, 1, '&f=wav')]);
  assert.deepEqual([a.headers.get('X-Total'), (await b.arrayBuffer()).byteLength], ['9000', 1000]);
  assert.equal(t.ai.of('mouth').length, 2);
  assert.deepEqual(t.ai.of('mouth')[1], {text: EVEREST.say, speaker: 'zeus', encoding: 'linear16', container: 'wav', sample_rate: 8000});
  assert.equal(t.spent() - before, Math.ceil(cost.speak(EVEREST.say) * 1.1));
  assert.equal((await t.piece(v, 0)).headers.get('X-Total'), '100', 'the Ogg one is still there');
});
test('voice: nothing heard', async () => {
  for (const text of ['', '  ', ' . ', '♪♪', undefined]) {
    const t = voice({ears: {text}});
    assert.deepEqual(await t.answer(), {h: '', a: '', v: 0, x: "DIDN'T HEAR YOU"});
    assert.deepEqual(t.ai.calls.map(c => c.n), ['ears']);
  }
});
test('voice: when a model fails', async () => {
  const deaf = voice({ears: boom});
  assert.deepEqual(await deaf.answer(), {h: '', a: '', v: 0, x: 'NO ANSWER'});
  const spare = voice({brain: boom});
  assert.deepEqual(await spare.answer(), {h: 'WHAT IS THE TALLEST MOUNTAIN?', a: 'EVEREST.', v: 1});
  assert.deepEqual(spare.ai.calls.map(c => c.n), ['ears', 'brain', 'spare', 'mouth']);
  const none = voice({brain: boom, spare: boom});
  assert.deepEqual(await none.answer(), {h: 'WHAT IS THE TALLEST MOUNTAIN?', a: '', v: 0, x: 'NO ANSWER'});
  assert.deepEqual(none.ai.calls.map(c => c.n), ['ears', 'brain', 'spare']);
  assert.equal((await none.question()).status, 200, 'the next question is not blocked');
  for (const mouth of [boom, () => new Uint8Array(0), () => new Response('no', {status: 500})]) {
    const mute = voice({mouth}), a = await mute.answer();
    assert.equal(a.a.slice(0, 14), 'MOUNT EVEREST.');
    assert.equal((await mute.piece(a.v, 0)).status, 502);
  }
});
test('voice: a model that never answers counts as failed', async () => {
  const t = voice({brain: () => new Promise(() => {})}), a = t.answer();
  await until(() => t.ai.of('brain').length && t.timers.size);
  await t.pass(AI_WAIT_MS);
  assert.equal((await a).a, 'EVEREST.');
});
test('voice: answers in the wrong form are still spoken', () => {
  const card = {t: 'A', b: '7', l: '', r: []};
  assert.deepEqual(readAnswer('{"say":"Hi.","card":{"title":"a","big":7}}'), {say: 'Hi.', card});
  assert.deepEqual(readAnswer('```json\n{"say":"Hi.","card":null}\n```'), {say: 'Hi.', card: null});
  assert.deepEqual(readAnswer('Just **text**, no JSON.'), {say: 'Just text, no JSON.', card: null});
  assert.deepEqual(readAnswer('{"say":"He said \\"no\\".","card":{"tit'), {say: 'He said "no".', card: null}, 'cut off');
  assert.deepEqual(readAnswer(42), {say: '42', card: null});
  for (const r of [undefined, null, {}, [], '', '{"other": 1}']) assert.equal(readAnswer(r).say, '', say(r));
});
test('voice: a card number that would be cut short is left out', () => {
  const card = c => readAnswer({say: 'x', card: c}).card;
  assert.equal(card({title: 'People', big: '1,428,000,000', label: 'India', rows: []}), null);
  assert.deepEqual(card({title: 'People', big: 'many', label: '', rows: [{label: 'India', value: '1,428,000,000'},
    {label: 'Malta', value: '0.5 M', percent: 3}]}), {t: 'PEOPLE', b: '', l: '', r: [['MALTA', '0.5 M', 3]]});
  for (const bad of ['x', 4, [], {}, {title: 'only a title'}, {rows: [null]}]) assert.equal(card(bad), null);
});
test('voice: what is said is speakable and short', () => {
  assert.equal(speakable('## Well\n- **Bold** `code` 😎👍🏽 [link](http://x)\n- it is -5° and 6*7'), 'Well Bold code link it is -5° and 6 times 7');
  const sentence = 'This sentence is exactly forty letters!! ';
  assert.equal(speakable(sentence.repeat(9)), sentence.repeat(5).trim());
  const words = speakable('word '.repeat(90));
  assert.ok(words.length <= 240 && words.endsWith('word'), words);
  assert.equal(speakable('x'.repeat(500)).length, 240);
});
test('voice: follow-ups know the last 3 answers, for 5 minutes', async () => {
  let n = 0;
  const t = voice({ears: () => ({text: 'question ' + ++n}), brain: () => ({response: {say: 'answer ' + n, card: null}})});
  const sent = () => t.ai.of('brain').at(-1).messages.slice(1).map(m => m.content);
  for (let i = 0; i < 5; i++) await t.answer();
  assert.deepEqual(sent(), ['question 2', 'answer 2', 'question 3', 'answer 3', 'question 4', 'answer 4', 'question 5']);
  await t.pass(FORGET_MS - 1);
  await t.answer();
  assert.deepEqual(sent().length, 7);
  t.ai.p.ears = {text: ''};
  await t.pass(1000);
  await t.answer();
  t.ai.p.ears = () => ({text: 'question ' + ++n});
  await t.pass(FORGET_MS - 1000);
  await t.answer();
  assert.deepEqual(sent(), ['question 7'], 'a question nobody heard does not keep the talk alive');
});
test('voice: speech is dropped after 5 minutes', async () => {
  const t = voice(), {v} = await t.answer();
  await t.pass(FORGET_MS - 1);
  assert.equal((await t.piece(v, 0)).status, 200);
  await t.pass(1);
  assert.equal((await t.piece(v, 0)).status, 404);
  assert.deepEqual([t.s.voice.last, t.s.voice.talk, t.timers.size], [null, [], 0]);
});
test('voice: one question at a time, and a new one drops the old speech', async () => {
  const slow = hold(), t = voice(), {v} = await t.answer();
  t.ai.p.ears = () => slow.p;
  const second = t.question();
  await until(() => t.ai.of('ears').length === 2);
  assert.equal((await t.question()).status, 409);
  assert.equal((await t.piece(v, 0)).status, 404);
  slow.go({text: 'hello'});
  assert.equal((await second).status, 200);
  assert.equal((await t.question()).status, 200);
});
test('voice: the daily limit is counted before each call and starts again the next UTC day', async () => {
  const limit = {h: '', a: '', v: 0, x: 'DAILY LIMIT'};
  const at = []; // what was already counted when each call began
  const note = r => () => { at.push(t.spent()); return r; };
  const t = voice({ears: note({text: 'hello'}), brain: note({response: {say: 'Hello.', card: null}}), mouth: note(bytes(5))});
  await t.answer(ogg(4000, 60));
  assert.equal(at[0], Math.ceil(47 * 1.1));
  assert.equal(at[2] - at[1], Math.ceil(1364 * 6 / 1000 * 1.1));
  assert.ok(at[1] - at[0] > 220 * 0.2048 * 1.1 && at[1] - at[0] < 90, 'thinking: ' + (at[1] - at[0]));
  const day = t.m.get('spent').day, used = n => t.m.set('spent', {day, used: n});

  const calls = t.ai.calls.length;
  used(DAY_LIMIT);
  assert.deepEqual(await t.answer(), limit);
  assert.equal(t.ai.calls.length, calls, 'the AI is not asked');
  used(DAY_LIMIT - 20);
  assert.deepEqual(await t.answer(), limit, 'room to listen, not to think');
  assert.equal(t.ai.calls.length, calls + 1);
  used(DAY_LIMIT - 13 - (at[1] - at[0]) - 5);
  await t.pass(FORGET_MS);
  assert.deepEqual(await t.answer(), {h: 'HELLO', a: 'HELLO.', v: 0}, 'no room to speak: the text stands');
  assert.ok(t.spent() <= DAY_LIMIT);

  t.clock.t += 24 * 3600 * 1000;
  assert.equal((await t.answer()).a, 'HELLO.');
  assert.ok(t.spent() < 200);
  assert.notEqual(t.m.get('spent').day, day);
});
test('voice: a failed call stays counted, and so does the spare model', async () => {
  const t = voice({brain: boom, spare: boom});
  await t.answer();
  assert.ok(t.spent() > 13 + 2 * 220 * 0.2048 * 1.1);
});
test('voice: the length of a recording is read from it, and guessed long when it cannot be', () => {
  assert.equal(audioSeconds(ogg(20000, 12)), 12);
  assert.equal(audioSeconds(ogg(75000, 0)), 100);
  assert.equal(audioSeconds(ogg(75000, 999999)), 100);
  const wav = new Uint8Array(32044);
  wav.set([0x52, 0x49, 0x46, 0x46]);
  new DataView(wav.buffer).setUint32(28, 16000, true);
  assert.equal(Math.round(audioSeconds(wav)), 2);
  assert.equal(cost.hear(1), 47 / 4);
});
test('voice: nothing about the talk is stored or logged', async () => {
  const real = {}, lines = [];
  for (const k of ['log', 'info', 'warn', 'error', 'debug']) { real[k] = console[k]; console[k] = (...a) => lines.push(a); }
  try {
    const t = voice(), {v} = await t.answer();
    await t.piece(v, 0, '&f=wav');
    t.ai.p.brain = boom;
    await t.answer();
    assert.deepEqual([...t.m], [['spent', {day: '2001-09-09', used: t.spent()}]]);
    assert.equal(typeof t.spent(), 'number');
  } finally { Object.assign(console, real); }
  assert.deepEqual(lines, []);
});
