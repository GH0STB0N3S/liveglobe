import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ShadesStore, sha256, KEYS, KEEP_S} from './store/worker.js';
import {clean, cleanCard} from './store/text.js';
import {FORGET_MS, audioSeconds, unsqueeze} from './store/recording.js';
import {PIECE, VOICE_WAIT_MS, AI_WAIT_MS, EARS_WAIT_MS, DAY_LIMIT, SHORT_LIMIT, cost, readAnswer, speakable} from './store/voice.js';
import {GAP_MS, NEAR_MS, RING_MS, NOBODY_MS, LEFT_MS, LATE_MS, HEAR_MS} from './store/call.js';
import {noted, mine} from './store/notes.js';
import {command} from './store/command.js';
import {says} from './store/lines.js';
import {speech, wav, LONGEST_S} from './store/sound.js';
import {style} from './store/style.js';
import door from './site/public/_worker.js';
import {opens, MANY} from './store/sandbox.js';
import {compile} from './store/sandbox/compile.js';
import {tryOut} from './store/sandbox/try.js';
import {Run} from './store/sandbox/run.js';
import {maker, ours, reallyRun} from './store/sandbox/fuzz.mjs';
import {jpegSize, paint, W, H} from './store/filter.js';

const WK = 'a'.repeat(64), AK = 'b'.repeat(64);
const keys = {watch: await sha256(WK), assistant: await sha256(AK)};
// stands in for the sound codec, which has its own tests: the file itself is the speech
const fakeSpeech = (file, plain) => { if (!file.length) throw new Error('empty'); return {pcm: new Int16Array(32000), ogg: file, jaw: plain ? '4444' : '0132'}; };
function make(ai, web, more) {
  const m = new Map(), clock = {t: 1e12, alarm: 0}, lines = [];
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
  const ctx = {storage, acceptWebSocket: ws => void lines.push(ws), getWebSockets: () => lines.filter(ws => ws.readyState < 3)};
  const s = new ShadesStore(ctx, {AI: ai, ...more}, {speech: fakeSpeech, web, keys, now: () => clock.t, after});
  const ask = (path, method = 'GET', key = null, body) => s.fetch(new Request('https://x' + path, {method, body,
    headers: key ? {Authorization: 'Bearer ' + key} : {}}));
  return {s, m, clock, timers, pass, ask, lines, watch: async () => (await ask('/watch', 'GET', WK)).json()};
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
  assert.deepEqual([await at('/ask?t=14:05'), await at('/voice?v=1&i=0'), await at('/speed'), await at('/asks')], [200, 200, 200, 404]);
  assert.deepEqual([await at('/question'), await at('/answer'), await at('/bell'), await at('/bell/')], [200, 200, 404, 404]);
});

test('the speed log: numbers only, for the watch key only, gone after 7 days', async () => {
  const {ask, pass} = make(), one = {v: '4.9', m: 612, r: [['W67', 9, 640, 90, 300, 60]]};
  assert.equal((await ask('/speed', 'POST', AK, say(one))).status, 401);
  assert.equal((await ask('/speed', 'GET', AK)).status, 401);                    // the assistant does not get it
  assert.equal((await ask('/speed', 'POST', WK, say(one))).status, 200);
  for (const bad of ['x', say({...one, v: 'here'}), say({...one, m: 1.5}), say({...one, r: [['my place', 1, 1, 1, 1, 1]]}), say({...one, r: [['L1', 36.1, 1, 1, 1, 1]]}), say({...one, r: Array(41).fill(one.r[0])})]) {
    assert.equal((await ask('/speed', 'POST', WK, bad)).status, 400);
  }
  assert.equal((await ask('/speed', 'POST', WK, 'x'.repeat(4001))).status, 413);
  assert.deepEqual((await (await ask('/speed', 'GET', WK)).json()).map(({at, ...rest}) => rest), [one]);
  for (let i = 0; i < 205; i++) await ask('/speed', 'POST', WK, say({...one, m: i}));
  const all = await (await ask('/speed', 'GET', WK)).json();
  assert.deepEqual([all.length, all.at(-1).m], [200, 204]);
  await pass(7 * 86400000);
  assert.deepEqual(await (await ask('/speed', 'GET', WK)).json(), []);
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
// A stand-in for the AI: each part is a value, or a function of the input that gives one or throws. The slow ears, asked
// when the quick ones fail or hear nothing, do as those do unless a test says otherwise.
function fakeAI(parts = {}) {
  const p = {ears: {text: ' What is the tallest mountain? '}, brain: {response: EVEREST}, spare: {response: 'Everest.'}, mouth: () => bytes(100), ...parts};
  const calls = [];
  const names = {'@cf/deepgram/nova-3': 'ears', '@cf/openai/whisper-large-v3-turbo': 'slow', '@cf/meta/llama-3.3-70b-instruct-fp8-fast': 'brain',
    '@cf/meta/llama-3.1-8b-instruct-fp8': 'spare', '@cf/deepgram/aura-1': 'mouth'};
  const of = n => calls.filter(c => c.n === n).map(c => c.input);
  return {p, calls, of, heard: async i => new Uint8Array(await new Response(of('ears')[i].audio.body).arrayBuffer()), run: async (model, input) => {
    const n = names[model];
    assert.ok(n, model);
    calls.push({n, input});
    const part = p[n] ?? p.ears, out = await (typeof part === 'function' ? part(input) : part);
    return n === 'ears' ? {results: {channels: [{alternatives: [{transcript: out.text}]}]}} : out;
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
  assert.deepEqual({...ears, audio: ears.audio.contentType}, {audio: 'audio/ogg', language: 'en', smart_format: true, mip_opt_out: true}, 'and never for training');
  assert.deepEqual(await t.ai.heard(0), ogg());
  assert.match(brain.messages[0].content, /You are Ghost/);
  assert.match(brain.messages[0].content, /Fri 2026-12-25 14:05/);
  assert.match(brain.messages[0].content, /Use feet/);
  assert.deepEqual(brain.messages.slice(1), [{role: 'user', content: 'What is the tallest mountain?'}]);
  assert.equal(brain.response_format.type, 'json_schema');
  assert.deepEqual(mouth, {text: EVEREST.say, speaker: 'zeus', encoding: 'linear16', container: 'wav', sample_rate: 16000});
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
test('voice: smaller pieces for a phone link that refuses the big ones', async () => {
  const t = voice({mouth: () => bytes(1200)}), {v} = await t.answer(), got = [];
  for (let i = 0; i < 3; i++) got.push(...new Uint8Array(await (await t.piece(v, i, '&b=500')).arrayBuffer()));
  assert.deepEqual(got, [...bytes(1200)]);
  for (const b of [499, 8001, 'x', '']) assert.equal((await t.piece(v, 0, '&b=' + b)).status, 400, String(b));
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
  for (const [n, i, more] of [['x', 0], ['', 0], [v, -1], [v, 'x'], [v, ''], [v, 0, '&f=mp3'], [v, 0, '&j=2']]) {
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
  await until(() => t.timers.size === 4);    // three for forgetting, one for this wait
  await t.pass(VOICE_WAIT_MS - 1);
  slow.go(bytes(10));
  assert.equal((await first).status, 200);

  const never = voice({mouth: () => new Promise(() => {})}), w = (await never.answer()).v, waiting = never.piece(w, 0);
  await until(() => never.timers.size === 4);
  await never.pass(VOICE_WAIT_MS);
  assert.equal((await waiting).status, 504);
});
test('voice: the same speech as WAV, or with the jaw in front of it', async () => {
  const t = voice(), {v} = await t.answer();
  const get = async more => new Uint8Array(await (await t.piece(v, 0, more)).arrayBuffer());
  const [ogg_, wav_] = [await get(''), await get('&f=wav')];
  assert.deepEqual(ogg_, bytes(100));
  assert.equal(String.fromCharCode(...wav_.subarray(0, 4)), 'RIFF');
  assert.deepEqual([...await get('&j=1')], [4, 0, 0, 1, 3, 2, ...ogg_]);
  assert.deepEqual([...(await get('&f=wav&j=1')).subarray(0, 10)], [4, 0, 0, 1, 3, 2, 82, 73, 70, 70]);
  assert.equal(t.ai.of('mouth').length, 1, 'made and paid for once');
});
test('voice: nothing heard', async () => {
  for (const text of ['', '  ', ' . ', '♪♪', undefined]) {
    const t = voice({ears: {text}});
    assert.deepEqual(await t.answer(), {h: '', a: '', v: 0, x: "DIDN'T HEAR YOU"});
    assert.deepEqual(t.ai.calls.map(c => c.n), ['ears', 'slow'], 'after a second opinion');
  }
});
test('voice: the slow ears help out when the quick ones fail, hear nothing or take too long', async () => {
  for (const ears of [boom, {text: ''}, {}, () => new Promise(() => {})]) {
    const t = voice({ears, slow: {text: ' How far is the moon? '}}), a = t.answer();
    await until(() => t.ai.calls.length && (t.ai.of('slow').length || t.timers.size));
    if (!t.ai.of('slow').length) await t.pass(EARS_WAIT_MS);
    assert.equal((await a).h, 'HOW FAR IS THE MOON?');
    assert.deepEqual(t.ai.of('slow'), [{audio: Buffer.from(ogg()).toString('base64'), language: 'en', vad_filter: true}]);
  }
  const t = voice(), wav = ogg();
  wav.set([0x52, 0x49, 0x46, 0x46]);
  await t.answer(wav);
  assert.equal(t.ai.of('ears')[0].audio.contentType, 'audio/wav');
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
  assert.equal(at[0], Math.ceil(473 * 1.1));
  assert.equal(at[2] - at[1], Math.ceil(1364 * 6 / 1000 * 1.1));
  assert.ok(at[1] - at[0] > 220 * 0.2048 * 1.1 && at[1] - at[0] < 90, 'thinking: ' + (at[1] - at[0]));
  const day = t.m.get('spent').day, used = n => t.m.set('spent', {day, used: n});

  const calls = t.ai.calls.length;
  used(SHORT_LIMIT);
  assert.deepEqual(await t.answer(), limit);
  assert.equal(t.ai.calls.length, calls, 'the AI is not asked');
  used(DAY_LIMIT - 20);
  assert.deepEqual(await t.answer(), limit, 'room to listen, not to think');
  assert.equal(t.ai.calls.length, calls + 1);
  used(DAY_LIMIT - 27 - (at[1] - at[0]) - 5);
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
  assert.deepEqual([cost.hear(1), cost.hear(6), cost.hearAgain(1)], [473 / 20, 47.3, 47 / 4]);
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

test('a recording can come in parts, because the phone link may refuse a long one', async () => {
  const t = voice(), whole = ogg(4000), n = () => t.ai.calls.length;
  const part = (at, to, id = 7, all = 4000) => t.question(whole.slice(at, to), `?id=${id}&at=${at}&all=${all}`);
  assert.deepEqual(await (await part(0, 1500)).json(), {at: 1500});
  assert.deepEqual(await (await part(1500, 3000)).json(), {at: 3000});
  assert.deepEqual(await (await part(1500, 3000)).json(), {at: 3000}, 'the same part again, when the watch did not hear that it came');
  assert.equal((await part(3500, 4000)).status, 409, 'one is missing');
  assert.equal((await part(3000, 4000, 8)).status, 409, 'of another recording');
  assert.equal(n(), 0);
  assert.equal((await (await part(3000, 4000)).json()).h, 'WHAT IS THE TALLEST MOUNTAIN?');
  assert.deepEqual(await t.ai.heard(0), Uint8Array.from(whole));
  assert.equal((await part(3000, 4000)).status, 409, 'it is gone once it was used');
  for (const q of ['id=1', 'id=1&at=0', 'id=1&at=0&all=3999', 'id=1&at=0&all=999999', 'id=x&at=0&all=4000', 'id=1&at=-1&all=4000']) {
    assert.equal((await t.question(whole, '?' + q)).status, 400, q);
  }
  await part(0, 1500);
  await t.pass(FORGET_MS);
  assert.equal(t.s.inbox.part, null);
});

// what the watch does to plain sound before it sends it (class Squeeze in the app)
function squeeze(pcm) {
  const out = [0x53, 0x51, 0x38, 0x31];
  let before = 0;
  for (let at = 0; at + 160 <= pcm.length; at += 160) {
    const z = Array.from({length: 160}, (_, i) => { const v = pcm[at + i] - 0.9 * before; before = pcm[at + i]; return v; });
    const s = Math.round(Math.log(Math.sqrt(z.reduce((n, v) => n + v * v, 0) / 159) * 0.42 + 1) * 8);
    const code = v => Math.max(0, Math.min(15, Math.floor(v / Math.exp(s / 8) + 8)));
    out.push(s);
    for (let i = 0; i < 160; i += 2) out.push(code(z[i]) * 16 + code(z[i + 1]));
  }
  return Uint8Array.from(out);
}
test("a recording in the watch's own small form comes out as the same sound", async () => {
  // a buzz like a voice, with vowels, a hiss and silence
  let tone = 0;
  const pcm = Int16Array.from({length: 16000}, (_, i) => {
    const s = i / 8000, loud = s < 0.2 ? 0 : 6000 * Math.sin(Math.PI * (s * 3 % 1)) ** 2;
    tone += 2 * Math.PI * (110 + 20 * Math.sin(5 * s)) / 8000;
    return loud * [1, 2, 3, 5, 6, 12, 13].reduce((n, h) => n + Math.sin(h * tone) / h ** 0.5, 0) / 3 + (Math.sin(i * i) * 60);
  });
  const small = squeeze(pcm), back = unsqueeze(small), view = new DataView(back.buffer);
  assert.equal(small.length, 4 + 81 * 100);
  assert.deepEqual([String.fromCharCode(...back.subarray(0, 4)), view.getUint32(24, true), back.length], ['RIFF', 8000, 44 + 32000]);
  let sound = 0, wrong = 0;
  for (let i = 0; i < 16000; i++) { sound += pcm[i] ** 2; wrong += (pcm[i] - view.getInt16(44 + 2 * i, true)) ** 2; }
  assert.ok(10 * Math.log10(sound / wrong) > 14, `${(10 * Math.log10(sound / wrong)).toFixed(1)} dB over its noise`);
  const t = voice();
  assert.equal((await (await t.question(small)).json()).h, 'WHAT IS THE TALLEST MOUNTAIN?');
  assert.deepEqual(await t.ai.heard(0), Uint8Array.from(back));
});

// ---- the sound codec, the real one ----
const codec = new WebAssembly.Module(readFileSync(new URL('./store/codec/codec.wasm', import.meta.url)));
// a WAV of beeps: [seconds, loudness 0 to 1] one after the other
function beeps(list, rate = 24000, channels = 1) {
  return wavFile(list.flatMap(([s, loud]) => Array.from({length: Math.round(s * rate)}, (_, i) => loud * 20000 * Math.sin(i * 2 * Math.PI * 300 / rate))), rate, channels);
}
function wavFile(samples, rate = 16000, channels = 1) {
  const out = new DataView(new ArrayBuffer(44 + 2 * channels * samples.length));
  const put = (at, ...v) => v.forEach((x, i) => out.setUint32(at + 4 * i, x, true));
  put(0, 0x46464952, 36 + 2 * channels * samples.length, 0x45564157, 0x20746d66, 16, 1 | channels << 16, rate, 2 * channels * rate,
    2 * channels | 16 << 16, 0x61746164, 2 * channels * samples.length);
  samples.forEach((v, i) => { for (let c = 0; c < channels; c++) out.setInt16(44 + 2 * (channels * i + c), v, true); });
  return new Uint8Array(out.buffer);
}
const MP3 = Buffer.from('//MYxAAE6EK0YUYAAUrhd3d3rGA4DAYDJk7eIgGf/Q/arS79//MYxAMF2Eq0AZgYAH+pUPRcUAub4qbVijUg7d0Cp3UDVf////MYxAIFWEqEAdoAAKsMqUkoF5EOp2Mx8ywKBLW3Vs5K' +
  '1qA9//MYxAMFiEpwAAm4AYIlEhUIw8YD/RhgWJ3vhJaC7grVy3Ug//MYxAMFiEZwAA42BbIEDMG6jwAc3BBvoTB7UIPorYAqyglK//MYxAMFmEJwAAG4AaBgALemAA6ZV45ooTl4mcw1' +
  'SldVg8ER//MYxAMFOEZ0AAG4AQy5rmioJMuVs06FUNHfllPgHmcUh6Og//MYxAUE2EJ4AAG2AaqYCgBtVwdeBIQutFbStdge0xVyawqF//MYxAgE2EJ0AAG4AYA7gwkIltwZQ3IiqtFK' +
  'BckAOkgFUBuK//MYxAsFCEZ4AD42IfCboi2+UnvXyFUmAVKi6iCoECpkfGmd//MYxA0FAEZ0AAD4AIPorOTGqXKOALBpUvkMgEyBBTOIJVxD//MYxBAEyEJ8AAD4AfSZgapnFIejoKqY' +
  'CgBtVwdeBIQutFbS//MYxBME2EJ4AAG2AbUL//8KlFAyxwYAAWuSeYI1yc8e+591//MYxBYEuEKMoVsAAZYwtTM7WVlHcKKgm/Ut2+uOwsd5/wDC//MYxBoIqG6gAZkoAIU8Ig/8gKv/' +
  'RQQYpdhxmbVVaqTARxSo//MYxA4FIEK2QcMAASisgnIK8FVMQU1FMy4xMDBVVVVVVVVV', 'base64');

test('sound: every kind of file becomes the same speech, with the jaw moving where the sound is', () => {
  const list = [[0.5, 0], [1, 0.4], [0.5, 0], [0.5, 0.1], [0.5, 0]];
  const one = speech(beeps(list), codec, true);
  assert.equal(one.pcm.length, 48000);
  // shut, wide open, shut, a little open, shut, looked at in the middle of each part
  const moves = jaw => [3, 7, 13, 20, 27, 37, 39, 43, 48, 56, 60].map(k => jaw[k]).join('');
  assert.equal(moves(one.jaw), '00444002200');
  for (const file of [beeps(list, 44100, 2), beeps(list, 8000), one.ogg]) {
    const r = speech(file, codec, true);
    assert.ok(Math.abs(r.pcm.length - 48000) < 400, String(r.pcm.length));
    assert.equal(moves(r.jaw), '00444002200');
  }
  const mp3 = speech(new Uint8Array(MP3), codec, true);
  assert.ok(Math.abs(mp3.pcm.length - 8000) < 1500, String(mp3.pcm.length));
  assert.match(mp3.jaw, /4{6}/);
});
test('sound: a quiet file comes out as loud as a loud one', () => {
  const top = pcm => pcm.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  assert.ok(top(speech(beeps([[1, 0.2]]), codec, true).pcm) > 30000);
  assert.ok(top(speech(beeps([[1, 0.9]]), codec, true).pcm) > 30000);
});
test('sound: the Ogg file is one a strict player accepts', () => {
  const b = Buffer.from(speech(beeps([[2.21, 0.5]]), codec, true).ogg);
  let at = 0, number = 0, time = 0, last = 0;
  while (at < b.length) {
    assert.equal(b.toString('latin1', at, at + 4), 'OggS');
    assert.equal(b.readUInt32LE(at + 18), number++);
    assert.ok(b.readBigUInt64LE(at + 6) >= time);
    time = b.readBigUInt64LE(at + 6);
    last = b[at + 5];
    at += 27 + b[at + 26] + b.subarray(at + 27, at + 27 + b[at + 26]).reduce((n, v) => n + v, 0);
  }
  assert.equal(at, b.length);
  assert.equal(last, 4, 'the last page says it is the last');
  assert.equal(b.toString('latin1', 28, 36), 'OpusHead');
  assert.equal(audioSeconds(b).toFixed(2), '2.22', 'its length, with the 6.5 ms the decoder begins early');
});
test('sound: WAV for a watch that does not play Opus', () => {
  const b = Buffer.from(wav(Int16Array.of(100, 200, -300, -300, 7)));
  assert.equal(b.toString('latin1', 0, 4) + b.toString('latin1', 8, 16) + b.toString('latin1', 36, 40), 'RIFFWAVEfmt data');
  assert.deepEqual([b.readUInt32LE(4), b.readUInt16LE(20), b.readUInt16LE(22), b.readUInt32LE(24), b.readUInt32LE(28), b.readUInt16LE(32), b.readUInt16LE(34), b.readUInt32LE(40)],
    [40, 1, 1, 8000, 16000, 2, 16, 4]);
  assert.deepEqual([b.readInt16LE(44), b.readInt16LE(46), b.length], [150, -300, 48]);
});
// a buzzing voice that slides from one pitch to another, as samples
function hum(from, to, seconds) {
  const n = seconds * 16000, out = new Int16Array(n);
  let turn = 0;
  for (let i = 0; i < n; i++) {
    turn += from * (to / from) ** (i / n) / 16000;
    let v = 0;
    for (let k = 1; k <= 12; k++) v += Math.sin(2 * Math.PI * k * turn) / k;
    out[i] = 9000 * v * Math.min(1, i / 800, (n - i) / 800);
  }
  return out;
}
// how much of a voice is on a note of A minor, measured without looking at the style's own code
function onNotes(x) {
  let on = 0, all = 0;
  for (let at = 800; at + 1200 < x.length; at += 400) {
    let best = 0, lag = 0;
    for (let l = 40; l <= 260; l++) {
      let s = 0, a = 1, b = 1;
      for (let i = at; i < at + 640; i += 2) { s += x[i] * x[i + l]; a += x[i] ** 2; b += x[i + l] ** 2; }
      const like = s / Math.sqrt(a * b);
      if (like > best + 0.02) { best = like; lag = l; }
    }
    if (best < 0.8) continue;
    const steps = 12 * Math.log2(16000 / lag / 110), note = ((Math.round(steps) % 12) + 12) % 12;
    all++;
    if (Math.abs(steps - Math.round(steps)) < 0.3 && [0, 3, 5, 7, 10].includes(note)) on++;
  }
  return on / all;
}
test('style: a voice that slides comes out singing notes of A minor, low or high', () => {
  for (const [from, to] of [[75, 110], [95, 150], [180, 290]]) {
    const dry = hum(from, to, 2), {voice} = style(dry);
    assert.ok(onNotes(dry) < 0.5, `before: ${onNotes(dry)}`);
    assert.ok(onNotes(voice) > 0.7, `after, ${from} to ${to} Hz: ${onNotes(voice)}`);
  }
});
test('style: the echo rings on, and the mouth does not move to it', () => {
  const file = wavFile(hum(90, 120, 1)), {pcm, jaw} = speech(file, codec), plain = speech(file, codec, true);
  assert.equal(plain.pcm.length, 16000, 'plain is left as it came');
  assert.ok(pcm.length > 28000, String(pcm.length));
  const tail = pcm.subarray(jaw.length * 800 + 1600);
  assert.ok(tail.length > 8000 && tail.some(v => Math.abs(v) > 1000), 'there is an echo');
  assert.match(jaw, /[34]{8}/);
  assert.ok(jaw.length <= 26, jaw);
});
test('style: without any tone in it a sound stays as it is, and the loudest answer does not crackle', () => {
  let seed = 1;
  const noise = Int16Array.from({length: 16000}, () => (seed = seed * 48271 % 2147483647) % 40000 - 20000);
  assert.ok(style(noise).sound === noise);          // not assert.equal: its report of a long difference eats all memory
  assert.equal(style(new Int16Array(0)).sound.length, 0);
  const loud = style(hum(100, 100, 1).map(v => Math.max(-32767, Math.min(32767, v * 4)))).sound;
  assert.equal(loud.reduce((m, v) => Math.max(m, Math.abs(v)), 0), 31000);
});
test('sound: what cannot be played is refused with a reason', () => {
  assert.throws(() => speech(bytes(5000), codec), /not an MP3, WAV or Ogg/);
  assert.throws(() => speech(new Uint8Array(0), codec), /not an MP3, WAV or Ogg/);
  assert.throws(() => speech(ogg(), codec), /must hold Opus/);
  assert.throws(() => speech(beeps([[1, 0]]), codec), /nothing to hear/);
  assert.throws(() => speech(beeps([[LONGEST_S + 1, 0.5]], 8000), codec), /longer than 45 seconds/);
  assert.equal(speech(beeps([[LONGEST_S, 0.5]], 8000), codec, true).pcm.length, LONGEST_S * 16000);
});

// ---- calling the real Shades ----
// Node has no WebSocketPair and allows no answer 101: this is as much of them as the bell needs
class End extends EventTarget {
  readyState = 1;
  accept() {}
  send(data) { const m = Object.assign(new Event('message'), {data}); queueMicrotask(() => this.other.dispatchEvent(m)); }
  close() {
    if (this.readyState !== 1) return;
    this.readyState = this.other.readyState = 3;
    queueMicrotask(() => this.other.dispatchEvent(new Event('close')));
  }
}
globalThis.WebSocketPair = class { constructor() { const [a, b] = [new End(), new End()]; a.other = b; b.other = a; return {0: a, 1: b}; } };
globalThis.Response = class extends Response {
  constructor(body, init) { super(body, init?.status === 101 ? {} : init); if (init?.status === 101) this.webSocket = init.webSocket; }
};
const CODE = 'c'.repeat(32), TO = '?to=shades&t=14:05&d=2026-12-25&w=Fri&u=us';
const codeHash = await sha256(CODE);
function radio(parts) {
  const t = voice(parts), reached = [];
  const env = {BELL: codeHash, STORE: {idFromName: x => x, get: () => ({fetch: (...a) => { const r = new Request(...a); reached.push(new URL(r.url).pathname); return t.s.fetch(r); }})}};
  const out = (path, method = 'GET', key = null, body) => door.fetch(new Request('https://x' + path, {method, body, headers: key ? {Authorization: 'Bearer ' + key} : {}}), env);
  const bell = async (more = '') => (await out(`/bell/${CODE}${more}`)).json();
  return {...t, out, reached, bell,
    // a script at the bell, waiting
    wait: async more => { const n = t.lines.length, rung = bell(more); await until(() => t.lines.length > n); return {rung}; },
    call: async (body = ogg()) => { const r = await out('/ask' + TO, 'POST', WK, body); assert.equal(r.status, 200); return r.json(); },
    question: async () => { const r = await out('/question', 'GET', AK); return r.status === 200 ? r.json() : r.status; },
    reply: async b => { const r = await out('/answer', 'POST', AK, say(b)); return [r.status, await r.json()]; },
    r: async n => (await (await out('/watch?q=' + n, 'GET', WK)).json()).r};
}

test('call: the bell wakes the assistant, it fetches the question, and its voice comes out of the watch', async () => {
  const t = radio(), {rung} = await t.wait();
  await t.ask('/status', 'POST', AK, say({state: 'thinking'}));
  const {q, ...rest} = await t.call();
  assert.deepEqual(rest, {h: 'WHAT IS THE TALLEST MOUNTAIN?', a: '', v: 0});
  assert.deepEqual(await rung, {summoned: true, n: q});
  assert.deepEqual(await t.r(q), {q});
  assert.deepEqual(await t.question(), {n: q, text: 'What is the tallest mountain?',
    when: 'The watch says it is Fri 2026-12-25 14:05 (24-hour clock). Use feet, miles, pounds and Fahrenheit.'});
  assert.deepEqual(await t.r(q), {q, k: 1}, 'the watch can say that Shades has it');
  const recording = await t.out('/question?audio=1', 'GET', AK);
  assert.equal(recording.headers.get('Content-Type'), 'audio/ogg');
  assert.deepEqual(new Uint8Array(await recording.arrayBuffer()), ogg());

  const words = 'It is **Everest**, at 29,032 feet. \u{1F600}', file = bytes(9000);
  assert.deepEqual(await t.reply({n: q, text: words, audio: Buffer.from(file).toString('base64'), card: EVEREST.card}), [200, {ok: true, seconds: 2}]);
  const {v, ...answer} = await t.r(q);
  assert.deepEqual(answer, {q, a: 'IT IS EVEREST, AT 29,032 FEET.', c: {t: 'MOUNT EVEREST', b: '29,032', l: 'FEET', r: []}});
  const sound = new Uint8Array([...await (await t.piece(v, 0, '&j=1')).bytes(), ...await (await t.piece(v, 1, '&j=1')).bytes()]);
  assert.deepEqual(sound, Uint8Array.of(4, 0, 0, 1, 3, 2, ...file));
  await t.call();
  await t.reply({text: words, audio: Buffer.from(file).toString('base64'), plain: true});
  assert.equal((await t.s.voice.last.sound).jaw, '4444', 'the assistant can ask for its sound to be left as it is');
  assert.equal((await t.watch()).s, 'idle', 'what the assistant was doing is over');
  assert.deepEqual([await t.question(), (await t.reply({n: q, text: 'again'}))[0]], [404, 409]);
  assert.deepEqual(t.ai.calls.map(c => c.n), ['ears', 'ears'], 'the stand-in was not asked');
});
test('call: a watch that only types its answers gets no speech, and none is paid for', async () => {
  const t = radio({ears: () => ({text: 'What is the tallest mountain?'})});
  await t.wait();
  const ask = async more => (await t.out('/ask' + TO + more, 'POST', WK, ogg())).json();
  const {q} = await ask('&mute=1');
  await t.reply({n: q, text: 'It is Everest.'});
  assert.deepEqual(await t.r(q), {q, a: 'IT IS EVEREST.', v: 0});
  assert.equal(t.ai.of('mouth').length, 0);
  const loud = await ask('');
  await t.reply({n: loud.q, text: 'It is Everest.'});
  assert.ok((await t.r(loud.q)).v > 0, 'an older app, which does not ask for silence, still speaks');
  assert.equal(t.ai.of('mouth').length, 1);
  const c = radio({ears: () => ({text: 'set a timer for five minutes'})}), r = await (await c.out('/ask' + TO + '&mute=1', 'POST', WK, ogg())).json();
  assert.ok(r.do);
  assert.deepEqual([r.v, c.ai.of('mouth').length], [0, 0]);
});
test('call: one call wakes the assistant once, and only for two minutes', async () => {
  const t = radio(), {rung} = await t.wait(), {q} = await t.call();
  assert.equal((await rung).n, q);
  assert.deepEqual(await t.bell('?wait=0'), {summoned: true, n: q}, 'a script that does not say what it knows is told again');
  assert.deepEqual(await t.bell('?wait=0&after=' + q), {summoned: false, n: q});
  const second = await t.wait('?after=' + q), next = await t.call();
  assert.equal(next.q, q + 1);
  assert.deepEqual(await second.rung, {summoned: true, n: q + 1});
  t.clock.t += RING_MS;
  assert.deepEqual(await t.bell('?wait=0&after=' + q), {summoned: false, n: q}, 'nobody came for it in time');
  await t.call();
  await t.question();
  assert.equal((await t.bell('?wait=0')).summoned, false, 'it is silent once the question was fetched');
});
test('call: a script between two asks still counts as there, and is told when it comes back', async () => {
  const slow = hold(), t = radio({ears: () => slow.p}), called = t.call();
  await until(() => t.ai.calls.length);
  assert.deepEqual(await t.bell('?wait=0'), {summoned: false, n: 0});
  slow.go({text: 'What is a quokka?'});
  const {q} = await called;
  assert.ok(q > 0);
  assert.deepEqual(await t.bell(), {summoned: true, n: q});
  t.clock.t += NEAR_MS - 1;
  assert.ok((await t.call()).q > q, 'busy with the last question, perhaps');
});
test('call: when nobody is at the bell the stand-in answers at once and says so', async () => {
  const t = radio(), called = t.call();
  await until(() => t.timers.size && t.ai.calls.length);
  await t.pass(GAP_MS - 1);
  assert.equal(t.ai.of('brain').length, 0);
  await t.pass(1);
  const {v, ...a} = await called;
  assert.deepEqual(a, {h: 'WHAT IS THE TALLEST MOUNTAIN?', a: 'MOUNT EVEREST. TWENTY NINE THOUSAND AND THIRTY TWO FEET, NO ELEVATOR.',
    c: {t: 'MOUNT EVEREST', b: '29,032', l: 'FEET', r: []}, away: 1});
  assert.equal((await t.piece(v, 0)).status, 200);
  assert.equal(await t.question(), 404);
});
test('call: the stand-in helps out when the assistant takes too long, and only once', async () => {
  for (const [late, how] of [[NOBODY_MS, 'nobody heard the bell'], [LEFT_MS, 'heard'], [LATE_MS, 'fetched']]) {
    const t = radio();
    t.s.call.seenAt = t.clock.t;
    const {rung} = how === 'nobody heard the bell' ? {} : await t.wait(), {q} = await t.call();
    await rung;
    if (how === 'fetched') await t.question();
    t.clock.t += late;
    assert.equal((await t.r(q)).a, undefined, how);
    t.clock.t += 1;
    assert.deepEqual(await t.r(q), {q}, how);
    assert.deepEqual([(await t.reply({n: q, text: 'Sorry, here I am.'}))[0], await t.question()], [409, 404]);
    await until(() => t.s.call.open.answer);
    const a = await t.r(q);
    assert.deepEqual([a.a.slice(0, 13), a.away, a.v > 0], ['MOUNT EVEREST', 1, true]);
    await t.r(q);
    assert.equal(t.ai.of('brain').length, 1);
  }
});
test('call: an answer without a voice is spoken by the server', async () => {
  const t = radio();
  t.s.call.seenAt = t.clock.t;
  const {q} = await t.call();
  assert.deepEqual(await t.reply({text: 'Everest.'}), [200, {ok: true}]);
  const a = await t.r(q);
  assert.equal(a.a, 'EVEREST.');
  assert.deepEqual(t.ai.of('mouth').map(m => m.text), ['Everest.']);
  assert.equal((await t.piece(a.v, 0)).status, 200);
});
test('call: that voice can be left unsung too', async () => {
  for (const plain of [true, false]) {
    const t = radio();
    t.s.call.seenAt = t.clock.t;
    const {q} = await t.call();
    await t.reply({text: 'Everest.', plain});
    const track = new Uint8Array(await (await t.piece((await t.r(q)).v, 0, '&j=1')).arrayBuffer()).slice(2, 6);
    assert.deepEqual([...track], plain ? [4, 4, 4, 4] : [0, 1, 3, 2]);
  }
});
test('call: a refused answer says why and can be sent again', async () => {
  const t = radio();
  t.s.call.seenAt = t.clock.t;
  const {q} = await t.call();
  for (const [b, code, why] of [[{n: q}, 400, /words/], [{n: q, text: ' \u{1F600} '}, 400, /words/], [null, 400, /words/], [{n: q - 1, text: 'x'}, 409, /over/],
    [{n: q, text: 'x', card: {}}, 400, /card/], [{n: q, text: 'x', audio: '***'}, 400, /not base64.*leave audio out/], [{n: q, text: 'x', audio: '===='}, 400, /audio refused/]]) {
    const [status, r] = await t.reply(b);
    assert.equal(status, code, say(b));
    assert.match(r.error, why);
  }
  assert.equal((await t.out('/answer', 'POST', AK, '{')).status, 400);
  assert.deepEqual(await t.r(q), {q});
  assert.equal((await t.reply({n: q, text: 'x', audio: 'data:audio/mpeg;base64,AAAA'}))[0], 200);
});
test('call: the bell does not wait for slow ears, and the words follow', async () => {
  const slow = hold(), t = radio({ears: () => slow.p}), {rung} = await t.wait(), called = t.call();
  await until(() => t.ai.calls.length);
  await t.pass(HEAR_MS - 1);
  let told = false;
  rung.then(() => { told = true; });
  await settle();
  assert.equal(told, false);
  await t.pass(1);
  const {q, ...rest} = await called;
  assert.deepEqual([rest, await rung], [{h: '', a: '', v: 0}, {summoned: true, n: q}]);
  const early = t.question();
  await until(() => t.s.call.open.taken);
  await t.pass(HEAR_MS);
  assert.match((await early).note, /audio=1/, 'it can listen for itself');
  const asked = t.question();
  slow.go({text: 'How far is the moon?'});
  assert.equal((await asked).text, 'How far is the moon?');
  assert.deepEqual(await t.r(q), {q, h: 'HOW FAR IS THE MOON?', k: 1});
  assert.equal((await t.reply({n: q, text: 'Far.', audio: 'AAAA'}))[0], 200);
});
test('call: silence found out late ends the call', async () => {
  const slow = hold(), t = radio({ears: () => slow.p}), {rung} = await t.wait(), called = t.call();
  await until(() => t.ai.calls.length);
  await t.pass(HEAR_MS);
  const {q} = await called, asked = t.question();
  await rung;
  slow.go({text: ' . '});
  assert.equal(await asked, 404);
  assert.deepEqual(await t.r(q), {q, h: '', a: '', v: 0, x: "DIDN'T HEAR YOU"});
  assert.equal((await t.reply({n: q, text: 'What?'}))[0], 409);
});
test('call: silence does not wake the assistant, and a recording the server cannot read does', async () => {
  const quiet = radio({ears: {text: ' . '}});
  quiet.s.call.seenAt = quiet.clock.t;
  assert.deepEqual(await quiet.call(), {h: '', a: '', v: 0, x: "DIDN'T HEAR YOU"});
  assert.equal(await quiet.question(), 404);
  const deaf = radio({ears: boom});
  deaf.s.call.seenAt = deaf.clock.t;
  const {q, h} = await deaf.call();
  assert.equal(h, '');
  assert.match((await deaf.question()).note, /audio=1/);
  deaf.clock.t += LATE_MS + 1;
  await deaf.r(q);
  await settle();
  assert.deepEqual(await deaf.r(q), {q, a: '', h: '', v: 0, x: 'NO ANSWER', away: 1});
});
test('call: a command goes straight back to the watch, with a few words to it', async () => {
  const t = radio({ears: {text: 'Set a 5-minute timer.'}}), {rung} = await t.wait(), {v, ...a} = await t.call();
  assert.deepEqual(a, {h: 'SET A 5-MINUTE TIMER.', do: 'timer 300', a: 'FIVE MINUTES. GO.'});
  assert.deepEqual([(await t.piece(v, 0)).status, t.ai.of('mouth').map(m => m.text)], [200, ['Five minutes. Go.']]);
  assert.equal(await t.question(), 404, 'nobody was woken for it');
  assert.equal(t.lines.filter(ws => ws.readyState === 1).length, 1, 'and the script still waits');
  t.lines.forEach(ws => ws.close());
  await rung;
  assert.equal(t.ai.of('brain').length, 0);

  const nobody = radio({ears: {text: "What's my heart rate?"}});
  assert.deepEqual(await nobody.call(), {h: "WHAT'S MY HEART RATE?", do: 'heart', a: 'YOUR HEART RATE.', v: 1}, 'also when nobody is at the bell');
  nobody.ai.p.ears = {text: 'Open the radar.'};
  assert.deepEqual(await nobody.call(), {h: 'OPEN THE RADAR.', do: 'radar'}, 'nothing to say when another app opens');
});
test('call: a command found out late still goes back to the watch', async () => {
  const slow = hold(), t = radio({ears: () => slow.p}), {rung} = await t.wait(), called = t.call();
  await until(() => t.ai.calls.length);
  await t.pass(HEAR_MS);
  const {q} = await called;
  await rung;
  assert.deepEqual(await t.r(q), {q});
  slow.go({text: 'Start a run.'});
  await until(() => t.s.call.open.answer);
  const {v, ...a} = await t.r(q);
  assert.deepEqual(a, {q, h: 'START A RUN.', do: 'sport run', a: 'RECORDING. GO.'});
  assert.equal((await t.piece(v, 0)).status, 200);
  assert.equal(await t.question(), 404);
});
test('call: the words to a command are spoken once and then kept, but not the time of day', async () => {
  const t = radio({ears: {text: 'Stop.'}}), first = await t.call(), second = await t.call();
  assert.ok(second.v > first.v);
  assert.deepEqual([...await (await t.piece(second.v, 0)).bytes()], [...bytes(100)]);
  assert.equal(t.ai.of('mouth').length, 1);
  assert.deepEqual([...t.m.keys()].sort(), ['line1 Okay.', 'lines', 'spent']);
  t.ai.p.ears = {text: 'What time is it?'};
  assert.equal((await t.call()).a, "IT'S 2:05 PM.");
  await t.call();
  assert.equal(t.ai.of('mouth').length, 3);
  assert.equal(t.m.get('lines'), 1);
  t.ai.p.ears = {text: 'Lap.'};
  t.ai.p.mouth = boom;
  const mute = await t.call();
  assert.equal((await t.piece(mute.v, 0)).status, 502);
  assert.equal(t.m.has('line1 Lap.'), false, 'a failure is not kept');
  t.m.set('lines', 200);
  t.ai.p.mouth = () => bytes(100);
  await t.piece((await t.call()).v, 0);
  assert.equal(t.m.has('line1 Lap.'), false, 'nor more than 200');
});
test('call: commands go on when the long answers have used up the day', async () => {
  const t = radio({ears: {text: 'Set a timer for 5 minutes.'}}), day = new Date(t.clock.t).toISOString().slice(0, 10), used = n => t.m.set('spent', {day, used: n});
  used(DAY_LIMIT);
  assert.ok((await t.call()).v > 0);
  used(SHORT_LIMIT - 30);
  t.ai.p.ears = {text: 'Lap.'};
  assert.deepEqual(await t.call(), {h: 'LAP.', do: 'lap', a: 'LAP.', v: 0}, 'then without a voice');
  t.s.call.seenAt = t.clock.t;
  used(SHORT_LIMIT);
  assert.ok((await t.call()).q > 0, 'and at last the assistant has to listen for itself');
  t.s.call.seenAt = -Infinity;
  t.s.voice.full = false;
  const last = t.call();
  await until(() => t.s.voice.full);
  await t.pass(GAP_MS);
  assert.deepEqual(await last, {h: '', a: '', v: 0, x: 'DAILY LIMIT', away: 1}, 'and without it the watch says why');
});
test('call: the last words can be said again', async () => {
  const t = radio();
  t.s.call.seenAt = t.clock.t;
  const {q} = await t.call();
  await t.reply({n: q, text: 'Everest.', audio: 'AAAA', card: EVEREST.card});
  t.ai.p.ears = {text: 'Say that again.'};
  const {v, ...a} = await t.call();
  assert.deepEqual(a, {h: 'SAY THAT AGAIN.', a: 'EVEREST.', c: {t: 'MOUNT EVEREST', b: '29,032', l: 'FEET', r: []}});
  assert.deepEqual([...await (await t.piece(v, 0)).bytes()], [0, 0, 0], 'the same sound, not a new one');
  t.ai.p.ears = {text: 'Flip a coin.'};
  const coin = await t.call();
  t.ai.p.ears = {text: 'Say that again.'};
  assert.equal((await t.call()).a, coin.a, 'the words to a command too');
  await t.pass(FORGET_MS);
  t.s.call.seenAt = t.clock.t;
  assert.ok((await t.call()).q > 0, 'after 5 minutes it is a question like any other');
});
test('call: the server draws, so that Shades can say what came out', async () => {
  const t = radio(), seen = new Set();
  for (const [text, line] of [['Flip a coin.', /^coin (heads|tails)$/], ['Roll the dice.', /^dice [1-6]$/], ['Pick a random number.', /^number ([1-9]\d?|100)$/]]) {
    t.ai.p.ears = {text};
    for (let i = 0; i < 40; i++) { const a = await t.call(); assert.match(a.do, line); seen.add(a.do); if (a.do === 'coin heads') assert.equal(a.a, 'HEADS.'); }
  }
  assert.ok(seen.size > 20);
});
test('command: what people say, as the watch understands it', () => {
  const is = {
    'Set a timer for 5 minutes.': 'timer 300', 'Set a 45-minute timer!': 'timer 2700', 'Timer for an hour and a half': 'timer 5400', '5 min timer': 'timer 300',
    'Timer, 1 hour and 15 minutes.': 'timer 4500', 'two and a half minutes': 'timer 150', 'Timer for 1.5 hours.': 'timer 5400', 'Add 2 minutes.': 'add 120',
    'Forty minute timer.': 'timer 2400', 'Hey Shades, set a timer for ten minutes, thank you.': 'timer 600',
    'Pause the timer.': 'timer pause', 'How much time is left?': 'timer', 'Cancel the timer': 'timer stop', 'Stop the stopwatch.': 'stopwatch stop',
    'Wake me up at 7:30 a.m.': 'alarm 7:30a', 'Set an alarm for 6:05 AM tomorrow.': 'alarm 6:05at', 'Alarm 730 pm': 'alarm 7:30p', 'Set the alarm for 7.': 'alarm 7:00',
    'Set an alarm for 07:30PM.': 'alarm 7:30p', 'Set an alarm for 06:05AM.': 'alarm 6:05a', 'Alarm at 12:00p.m.': 'alarm 12:00p', 'Set an alarm for 7 30 PM.': 'alarm 7:30p',
    'Alarm for 7 PM tomorrow.': 'alarm 7:00pt', 'Wake me tomorrow at 7.': 'alarm 7:00t', 'Wake me up tomorrow morning at 7.': 'alarm 7:00at', 'Alarm tonight at 9:15.': 'alarm 9:15p',
    'Alarm tomorrow at noon.': 'alarm 12:00pt',
    'Wake me at 6 in the morning.': 'alarm 6:00a', 'Alarm at noon': 'alarm 12:00p', 'Set an alarm for midnight.': 'alarm 12:00a', 'Alarm at 12:00': 'alarm 12:00', 'Alarm off.': 'alarm stop',
    'Start a run': 'sport run', "Let's go running.": 'sport run', 'End workout.': 'finish', 'Stop.': 'stop', 'Lap!': 'lap', 'Hey Shades, stop.': 'stop', 'Hey Ghost, stop.': 'stop', 'Ghost, set a timer for ten minutes.': 'timer 600',
    "What's my heart rate?": 'heart', 'How many steps did I take today?': 'steps', 'What\u2019s the weather like tomorrow?': 'tomorrow', 'Will it rain today?': 'rain',
    'Turn on the flashlight.': 'light', 'Turn off the light.': 'dark', 'Take me back to my spot.': 'back', 'Mark this place.': 'mark',
    'Flip a coin.': 'coin', 'Plus one.': 'count', 'Good night.': 'bye', 'Goodbye, Shades.': 'bye', 'Open the radar.': 'radar', 'Say that again.': 'again',
  };
  for (const [text, line] of Object.entries(is)) assert.equal(command(text), line, text);
});
test('command: a question for the assistant is left alone, and so is a chat', () => {
  for (const text of ['What is the tallest mountain in the world?', 'What time is it in Tokyo?', 'How far is the Moon?', 'What song is this?', 'How hot is the sun?', 'Tell me about the timer in the kitchen.',
    'Set a timer for 5', 'Set a timer for 5 minutes and one for 10 minutes.', 'Alarm at 25:00', 'Alarm at 7:75', 'How many steps are in a mile?', 'Is it going to rain in Paris?',
    'Who is the president?', 'What is the heart rate of a mouse?', 'Remember to buy milk', '...', '', '42', null, undefined,
    'Hey Shades, tell me a joke.', 'Hey Shades.', 'Hello!', 'How are you?', 'Good morning.', 'Thank you, Shades.', 'Who are you?', 'Yes or no?', 'No.', 'Sing me a song.', 'Do you love me?',
    'Tell me a random fact.']) assert.equal(command(text), null, String(text));
});
test('lines: what Shades says to each command', () => {
  const when = {t: '14:05', d: '2026-12-26', us: true}, is = {
    'timer 300': 'Five minutes. Go.', 'timer 90': 'One minute and thirty seconds. Go.', 'timer 3661': 'One hour, one minute, one second. Go.', 'timer 1260': 'Twenty-one minutes. Go.',
    'add 60': 'One minute more.', 'timer pause': 'Paused.', 'coin tails': 'Tails.', 'dice 6': 'Six.', 'number 42': 'Forty-two.', 'number 100': 'A hundred.', 'number 80': 'Eighty.',
    time: "It's 2:05 PM.", date: "It's Saturday, December 26th.", 'sport bike ride': 'Recording. Go.', 'alarm stop': "Alarm's off.",
    'alarm 2:05p': 'Alarm, 2:05 PM tomorrow.', 'alarm 2:06p': 'Alarm, 2:06 PM.', 'alarm 2:06': 'Alarm, 2:06 PM.', 'alarm 2:05': 'Alarm, 2:05 AM tomorrow.', 'alarm 7:30a': 'Alarm, 7:30 AM tomorrow.',
    'alarm 7:00pt': 'Alarm, 7:00 PM tomorrow.', 'alarm 7:00t': 'Alarm, 7:00 AM tomorrow.', 'alarm 12:00p': 'Alarm, 12:00 PM tomorrow.', 'alarm 12:00a': 'Alarm, 12:00 AM tomorrow.', radar: null, stars: null, bible: null,
  };
  for (const [line, words] of Object.entries(is)) assert.equal(says(line, when), words, line);
  for (const [t, words] of [['00:05', "It's 12:05 AM."], ['12:00', "It's 12:00 PM."]]) assert.equal(says('time', {t, us: true}), words);
  assert.deepEqual(['time', 'alarm 7:30p'].map(x => says(x, {t: '09:05', us: false})), ["It's 9:05.", 'Alarm, 19:30.']);
  assert.deepEqual(['time', 'date', 'alarm 7:30p'].map(x => says(x, {t: null, d: null})), ["Here's the time.", "Here's the date.", 'Alarm set.']);
  for (const [d, day] of [['2026-01-01', 'Thursday, January 1st'], ['2026-02-02', 'Monday, February 2nd'], ['2026-03-03', 'Tuesday, March 3rd'], ['2026-06-11', 'Thursday, June 11th'], ['2026-07-31', 'Friday, July 31st']]) {
    assert.equal(says('date', {d}), `It's ${day}.`);
  }
  // every line the command reader can give has words, except those that open another app
  for (const line of ['timer', 'timer stop', 'timer pause', 'timer resume', 'timer reset', 'alarm', 'alarm stop', 'stopwatch', 'stopwatch stop', 'stopwatch reset', 'mark', 'delete', 'finish', 'pause', 'resume', 'bye', 'dark',
    'sos', 'red', 'light', 'body', 'recovery', 'sun', 'tomorrow', 'louder', 'quieter', 'count', 'distance', 'help', 'date', 'back', 'time', 'battery', 'heart', 'steps', 'stress', 'calories', 'floors', 'oxygen', 'breath',
    'activity', 'weather', 'temperature', 'rain', 'wind', 'moon', 'altitude', 'pressure', 'compass', 'where', 'stop', 'start', 'cancel', 'reset', 'lap']) assert.match(says(line, {}) ?? '', /^[A-Z][a-zA-Z' ]+\.( Go\.)?$/, line);
});
test('call: only the right code opens the bell, and a wrong one reaches nothing', async () => {
  const t = radio();
  for (const path of ['/bell', '/bell/', '/bell/' + 'd'.repeat(32), '/bell/' + CODE + 'c', '/bell/' + CODE.toUpperCase(), '/bell/' + CODE + '/']) {
    assert.equal((await t.out(path)).status, 404, path);
  }
  assert.equal((await t.out('/bell/' + CODE, 'POST')).status, 404);
  assert.deepEqual(t.reached, []);
  assert.deepEqual(await t.bell('?wait=0&after=x'), {summoned: false, n: 0});
  for (const broken of [() => new Response('{"error":"POST only"}', {status: 405}), () => { throw new Error('gone'); }]) {
    const r = await door.fetch(new Request('https://x/bell/' + CODE), {BELL: codeHash, STORE: {idFromName: x => x, get: () => ({fetch: async () => broken()})}});
    assert.equal(r.status, 503, 'a script must be able to tell this from a quiet bell');
  }
  const closed = await door.fetch(new Request('https://x/bell/' + CODE), {STORE: {}});
  assert.equal(closed.status, 404, 'the real one has another code');
});
test('call: each key opens only its own side', async () => {
  const t = radio();
  for (const [path, method, right] of [['/question', 'GET', AK], ['/answer', 'POST', AK], ['/ask' + TO, 'POST', WK]]) {
    for (const key of [null, right === AK ? WK : AK]) assert.equal((await t.out(path, method, key, method === 'POST' ? 'x' : undefined)).status, 401, path);
    assert.equal((await t.out(path, method === 'GET' ? 'POST' : 'GET', right)).status, 405, path);
  }
});
test('call: a question is forgotten after 5 minutes, and nothing of it is stored or logged', async () => {
  const real = {}, logged = [];
  for (const k of ['log', 'info', 'warn', 'error', 'debug']) { real[k] = console[k]; console[k] = (...a) => logged.push(a); }
  try {
    const t = radio();
    t.s.call.seenAt = t.clock.t;
    const {q} = await t.call();
    await t.question();
    await t.reply({n: q, text: 'Everest.', audio: 'AAAA'});
    assert.deepEqual([...t.m.keys()].sort(), ['spent', 'state']);
    await t.pass(FORGET_MS);
    assert.deepEqual([t.s.call.open, t.s.voice.last, t.timers.size], [null, null, 0]);
    assert.deepEqual(await t.r(q), {q, x: 'NO ANSWER'});
  } finally { Object.assign(console, real); }
  assert.deepEqual(logged, []);
});

// ---- sandboxes: programs from the assistant, see SANDBOX.md ----
const COUNT = 'let n = 0;\nfunction up() { n++; }\nfunction draw() { clear(); text(n, 130, 130, HUGE); }';
function shelf(parts) {
  const t = radio(parts), read = async r => [r.status, await r.json()];
  return {...t, send: async b => read(await t.out('/sandbox', 'POST', AK, say(b))), see: async (q = '') => read(await t.out('/sandbox' + q, 'GET', AK)),
    box: async q => read(await t.out('/box?' + q, 'GET', WK)), told: async (name, b) => read(await t.out('/box' + TO + '&name=' + name, 'POST', WK, say(b)))};
}
const MD = readFileSync(new URL('./SANDBOX.md', import.meta.url), 'utf8');

test('sandbox: every program in the guide works, and nothing is wrong with it', () => {
  const all = [...MD.matchAll(/```js\n([\s\S]*?)```/g)].map(m => tryOut(compile(m[1]), new Date(1e12)));
  assert.equal(all.length, 5);
  for (const r of all) assert.deepEqual([r.stop, r.notes], [undefined, []]);
});
test('sandbox: programs give what JavaScript gives', () => {
  let same = 0;
  for (let s = 1; s <= 60; s++) {
    const text = maker(s * 7919)(), got = [];
    let js, p;
    try { js = reallyRun(text, 3); p = compile(ours(text)); } catch { continue; }
    try {
      const r = new Run(p, {draw() {}, width: x => x.length, clock: () => 0, tilt: () => 0, log: x => got.push(x)});
      r.call('main');
      for (let i = 0; i < 3; i++) r.call('up');
    } catch (e) { if (e.why !== 1) throw e; js = js.slice(0, got.length); }      // JavaScript gives undefined outside a list, here it is a stop
    assert.deepEqual(got.join('\n'), js.join('\n'), 'program ' + s);
    same++;
  }
  assert.ok(same > 50);
});
test('sandbox: a new one comes to the watch, ready to run', async () => {
  const t = shelf();
  assert.deepEqual([await t.box('after=0'), (await (await t.out('/watch?b=0', 'GET', WK)).json()).b], [[200, {n: 0}], undefined]);
  const [status, made] = await t.send({name: 'Ping Pong', code: COUNT, stay: 30});
  assert.equal(status, 200);
  const {look, ...rest} = made;
  assert.deepEqual(rest, {ok: true, name: 'PING PONG', made: true});
  assert.match(look, /^https:\/\/x\/look\/[0-9a-f]{32}\.png$/);
  assert.equal((await (await t.out('/watch?b=0', 'GET', WK)).json()).b, 1);
  assert.equal((await t.watch()).b, undefined, 'an older app is told nothing');
  t.clock.t += 5000;
  const [, p] = await t.box('after=0');
  assert.deepEqual([p.n, p.p, p.name, p.a, p.s, p.at, p.all, p.c.length, p.g], [1, 1, 'PING PONG', 5, 30, 0, p.c.length, p.c.length, [['n', p.g[0][1], 0, 1]]]);
  assert.ok(p.c.every(Number.isInteger) && Object.values(p.h).every(Array.isArray));
  assert.equal((await t.see())[1].sandboxes[0].watch, 'not yet');
  assert.deepEqual(await t.box('after=1'), [200, {n: 1}]);
  assert.equal((await t.see())[1].sandboxes[0].watch, 'has it');
  let s = (await t.see())[1];
  assert.ok(s.app && s.sandboxes[0].fetched && s.sandboxes[0].shown === null, 'fetched is not shown');
  assert.equal((await t.out('/box?name=PING%20PONG', 'POST', WK, '{"shown":7}')).status, 200);
  assert.equal((await t.see())[1].sandboxes[0].shown, null, 'another version was on the screen');
  await t.out('/box?name=PING%20PONG', 'POST', WK, '{"shown":1}');
  s = (await t.see())[1];
  assert.equal(s.sandboxes[0].shown, s.now);
  assert.deepEqual(await t.box('list=1'), [200, {l: ['PING PONG']}]);
  const first = await t.box('name=PING%20PONG&most=100'), c = first[1].c;
  while (c.length < p.all) c.push(...(await t.box(`name=PING%20PONG&most=100&at=${c.length}`))[1].c);
  assert.deepEqual(c, p.c, 'in parts it is the same');
});
test('sandbox: what is wrong is said with its line, and changes nothing', async () => {
  const t = shelf();
  await t.send({name: 'A', code: COUNT});
  const bad = async (b, status, words) => { const [s, r] = await t.send(b); assert.equal(s, status, say(b).slice(0, 60)); assert.match(r.error, words); };
  await bad({name: 'A', code: 'let n = 0;\nfunction draw() { clear(); txet(n, 1, 1); }'}, 400, /^line 2: there is no function txet/);
  await bad({name: 'A', code: 'let l = [];\nfunction up() {\n  l.pop(); }\nfunction draw() { clear(); }'}, 400, /^line 3: it stops after up\(\).*: the list is empty/);
  await bad({name: 'A', code: 'function draw() { while (true) { } }'}, 400, /^line 1: .*too much work/);
  await bad({name: 'A', code: 5}, 400, /text/);
  await bad({name: 'A'}, 400, /"code", "set" or "remove"/);
  await bad({name: 'A', code: COUNT, stay: 241}, 400, /1 to 240/);
  await bad({code: COUNT}, 400, /name/);
  await bad({name: 'SEVENTEEN LETTERS', code: COUNT}, 400, /16 letters/);
  await bad({name: 'A', set: {m: 1}}, 400, /no variable m .*n/);
  await bad({name: 'A', set: {n: 'x'}}, 400, /n has to be a number/);
  await bad({name: 'A', set: {}}, 400, /variable: value/);
  await bad({name: 'B', set: {n: 1}}, 404, /no sandbox B; there is A/);
  await bad({name: 'B', remove: true}, 404, /no sandbox B/);
  assert.equal((await t.out('/sandbox', 'POST', AK, 'x'.repeat(60001))).status, 413);
  assert.equal((await t.out('/sandbox', 'POST', AK, '{')).status, 400);
  assert.deepEqual([(await t.see('?name=a'))[1].code, (await t.box('after=1'))[1]], [COUNT, {n: 1}]);
});
test('sandbox: new values, a new version and a removal follow one after the other', async () => {
  const t = shelf(), code = 'let n = 0, l = [];\nfunction up() { n++; l.push(n); }\nfunction draw() { clear(); text(n + l.length, 130, 130); }';
  await t.send({name: 'A', code});
  await t.send({name: 'A', set: {n: 5}});
  await t.send({name: 'A', set: {l: [1, 2.5]}});
  assert.deepEqual((await t.box('after=1'))[1], {n: 3, name: 'A', p: 1, v: {g: {n: 5, l: [0]}, o: [[1, 2.5]]}}, 'all that is newer at once');
  assert.deepEqual((await t.box('after=2'))[1].v, {g: {l: [0]}, o: [[1, 2.5]]});
  assert.deepEqual((await t.box('after=0'))[1].v.g, {n: 5, l: [0]}, 'or with the program');
  // n stays what it was, l becomes something else, m is new
  await t.send({name: 'A', code: 'let m = 0, n = 0, l = "";\nfunction up() { n++; m++; l += "X"; }\nfunction draw() { clear(); text(l + n + m, 130, 130); }'});
  const [, p] = await t.box('after=3');
  assert.deepEqual([p.n, p.p, Object.fromEntries(p.g.map(v => [v[0], v[3]])), p.v], [4, 4, {m: 4, n: 1, l: 4}, undefined], 'and values it already has are not sent again');
  await t.send({name: 'B', code: COUNT});
  assert.deepEqual((await t.send({name: 'a', remove: true}))[1], {ok: true, name: 'A', removed: true});
  assert.equal((await t.box('after=4'))[1].name, 'B');
  assert.deepEqual((await t.box('after=5'))[1], {n: 6, name: 'A', gone: 1});
  assert.deepEqual([(await t.box('after=6'))[1], (await t.box('name=A'))[0], (await t.box('list=1'))[1]], [{n: 6}, 404, {l: ['B']}]);
  assert.deepEqual((await t.box('after=99'))[1].name, 'B', 'a number from somewhere else counts as none');
  t.clock.t += 3601 * 1000;
  assert.deepEqual((await t.box('after=0'))[1], {n: 6}, 'a watch that knows nothing gets only what is new');
});
test('sandbox: what the watch saves comes back to it, and the assistant can read it', async () => {
  const t = shelf();
  await t.send({name: 'A', code: 'let n = 0, who = [{name: "ME", at: 1}];\nfunction up() { n++; who.push({name: "YOU", at: n}); }\nfunction draw() { clear(); text(n + who[0].name, 130, 130); }'});
  assert.deepEqual([(await t.box('name=A'))[1].held, (await t.box('name=A&state=1'))[0]], [undefined, 404]);
  const state = {g: {n: 3, who: [0]}, o: [[[1]], ['ME', 0.1]], t: 12.5, n: 1};
  assert.deepEqual(await t.told('A', {save: state, b: 1}), [200, {ok: 1}]);
  assert.equal((await t.box('name=A'))[1].held, 1);
  assert.deepEqual((await t.box('name=A&state=1'))[1], {...state, b: 1});
  assert.deepEqual((await t.see('?name=A'))[1].holds, {n: 3, who: [{name: 'ME', at: 0.1}]});
  await t.send({name: 'A', set: {n: 9}});
  assert.deepEqual((await t.box('name=A'))[1].v, {g: {n: 9}, o: []}, 'only the values that came after it');
  for (const b of [{save: {}}, {save: {...state, o: [1]}}, {save: {...state, g: {n: 'x'.repeat(27000)}}}, {}, null]) assert.equal((await t.told('A', b))[0], 400);
  assert.equal((await t.told('B', {save: state}))[0], 404);
  await t.told('A', {stopped: [2, 0, 1]});
  assert.deepEqual((await t.see('?name=A'))[1].stopped.map(s => [s.line, s.why]), [[1, 'the list is empty']]);
});
test('sandbox: words from it wake the assistant, and nobody stands in', async () => {
  const t = shelf();
  await t.send({name: 'A', code: COUNT});
  const alone = t.told('A', {tell: 'LIGHTS OFF'});
  await until(() => t.timers.size);
  await t.pass(GAP_MS);
  assert.deepEqual((await alone)[1], {x: 'GH0ST IS AWAY'});
  const {rung} = await t.wait();
  assert.deepEqual((await t.told('A', {tell: 'LIGHTS OFF'}))[1], {x: 'TOO FAST'});
  t.clock.t += 4000;
  const [, {q}] = await t.told('A', {tell: ' lights off '});
  assert.equal((await rung).n, q);
  const asked = await t.question();
  assert.deepEqual([asked.text, asked.pressed, asked.sandbox, asked.when.slice(0, 19)], ['lights off', true, {name: 'A'}, 'The watch says it i']);
  assert.equal((await t.out('/question?audio=1', 'GET', AK)).status, 404);
  assert.equal((await t.reply({n: q, text: 'Done.'}))[0], 200);
  assert.equal((await t.r(q)).a, 'DONE.');
  t.clock.t += 5000;
  const again = (await t.told('A', {tell: 'X'}))[1].q;
  t.clock.t += LATE_MS;
  assert.deepEqual([await t.r(again), await t.r(again)], [{q: again, x: 'NO ANSWER'}, {q: again, x: 'NO ANSWER'}]);
  assert.deepEqual(t.ai.calls.map(c => c.n), ['mouth'], 'only to speak the answer');
  assert.deepEqual((await t.see('?name=A'))[1].told.map(x => x.text), ['LIGHTS OFF', 'lights off', 'X']);
});
test('sandbox: a question asked while it is open says so, and "open" opens it', async () => {
  let words = 'Make it bigger.';
  const t = shelf({ears: () => ({text: words})});
  await t.send({name: 'PING PONG', code: COUNT});
  const {rung} = await t.wait();
  await t.out('/ask' + TO + '&box=PING%20PONG', 'POST', WK, ogg());
  await rung;
  assert.deepEqual((await t.question()).sandbox, {name: 'PING PONG'});
  for (const [say_, line] of [['Open the ping pong.', 'box PING PONG'], ['play pingpong', 'box PING PONG'], ['Show my sandboxes', 'box'], ['open radar', 'radar']]) {
    words = say_;
    assert.equal((await t.call()).do, line, say_);
  }
  assert.equal(says('box PING PONG', {}), 'Here you go.');
});
test('sandbox: which words open one', () => {
  const names = ['PING PONG', 'TIMER', 'SNAKE-2', 'GAME'];
  for (const [heard, line] of [['Open ping pong.', 'box PING PONG'], ['Hey Shades, open up my Ping-Pong game, please', 'box PING PONG'], ['Hey Ghost, open ping pong', 'box PING PONG'], ['open timer', 'box TIMER'], ['play snake 2', 'box SNAKE-2'], ['open the game', 'box GAME'],
    ['show me the sandbox', 'box'], ['open sand boxes', 'box'], ['open sandbox timer', 'box TIMER'], ['set a timer', null], ['open the door', null], ['is ping pong fun', null], ['', null], [null, null]]) assert.equal(opens(heard, names), line, heard);
});
test('sandbox: pictures of it', async () => {
  const t = shelf(), [, made] = await t.send({name: 'A', code: COUNT + '\nfunction down() { if (n === 2) { let l = []; l.pop(); } }'});
  const look = async (path, key) => { const r = await t.out(path, 'GET', key); return r.status === 200 ? Buffer.from(await r.arrayBuffer()).toString('hex') : r.status; };
  const path = new URL(made.look).pathname, zero = await look(path), one = await look(path + '?do=up');
  assert.match(zero, /^89504e470d0a1a0a/);
  assert.notEqual(zero, one);
  assert.equal(await look('/sandbox/picture?name=a&do=up', AK), one);
  await t.told('A', {save: {g: {n: 1}, o: [], t: 0, n: 1}, b: 1});
  assert.deepEqual([await look(path), await look(path + '?held=0')], [one, zero], 'with what the owner has in it');
  await t.send({name: 'A', set: {n: 0}});
  assert.equal(await look(path), zero);
  assert.equal(await look(path + '?do=jump'), 400);
  assert.deepEqual(await (await t.out(path + '?do=up,up,down')).json(), {error: 'line 4: it stops: the list is empty'});
  assert.equal(await look('/look/' + '0'.repeat(32) + '.png'), 404);
  t.clock.t += 3600 * 1000;
  assert.equal(await look(path), 404, 'good for an hour');
});
test('sandbox: each key opens only its own side, and there is an end to how many', async () => {
  const t = shelf();
  for (const [path, method, key] of [['/sandbox', 'GET', WK], ['/sandbox', 'POST', WK], ['/sandbox/picture?name=A', 'GET', WK], ['/box?after=0', 'GET', AK], ['/box?name=A', 'POST', AK], ['/sandbox', 'GET', null]]) {
    assert.equal((await t.out(path, method, key, method === 'POST' ? '{}' : undefined)).status, 401, path);
  }
  for (let i = 0; i < MANY; i++) assert.equal((await t.send({name: 'N' + i, code: COUNT}))[0], 200);
  assert.equal((await t.send({name: 'MORE', code: COUNT}))[0], 409);
  assert.equal((await t.send({name: 'N3', code: COUNT}))[1].changed, true);
});

test('a sandbox with many pictures: its texts come in parts for a watch that asks for that', async () => {
  const t = shelf(), row = n => [...n.toString(3).padStart(6, '0')].map(d => 'WwK'[d].repeat(6)).join('');     // every row another one: the same text is sent only once
  const S = Array.from({length: 12}, (_, p) => `picture(${JSON.stringify(Array.from({length: 24}, (_, y) => row(p * 24 + y)))}, 3)`);
  const [status, made] = await t.send({name: 'BIG', code: `const S = [${S.join(', ')}]; let n = 0; function draw() { clear(); image(S[n], 130, 130); n = (n + 1) % 12; }`});
  assert.equal(status, 200, made.error);
  const [, old] = await t.box('after=0'), [, first] = await t.box('after=0&words=0');
  assert.equal(old.ks, undefined);                               // an older app gets one piece, as before
  assert.equal(first.ks, old.k.length);
  assert.deepEqual([first.c, first.all, first.h], [old.c, old.all, old.h]);
  let k = first.k, parts = 1;
  while (k.length < first.ks) {
    const [, next] = await t.box('name=BIG&words=' + k.length);
    assert.ok(next.k.length > 0 && next.p === first.p && next.c === undefined);
    assert.ok(JSON.stringify(next).length < 4500);
    k = k.concat(next.k); parts++;
  }
  assert.deepEqual(k, old.k);
  assert.ok(parts > 1, 'it was big enough to need parts');
});

test('notes: which words are one', () => {
  for (const [said, is] of [['Note, buy milk.', 'buy milk.'], ['Hey Ghost, take a note: call the bank', 'call the bank'], ['make me a quick note that the gate code changed', 'the gate code changed'],
    ['Take a note.', ''], ['note to self buy milk', 'buy milk'], ['Notebooks are on sale', null], ['what note is this song in', null], ["Note's over", null], ['set a timer', null]]) assert.equal(noted(said), is, said);
  for (const x of ['my notes', 'Show me my notes.', 'Open notes']) assert.ok(mine(x), x);
  assert.ok(!mine('what do my notes say about milk'));
});
const filed = (...items) => () => ({response: {items}});
const NOTE_TO = '/ask' + TO.replace('shades', 'note') + '&mute=1';
test('notes: a recording comes back sorted, and nothing of it stays or reaches the assistant', async () => {
  const said = 'Remind me to call the bank tomorrow at 9 am';
  const t = radio({ears: () => ({text: said}), brain: filed({kind: 'remind', title: 'Call bank', text: 'call', when: '2026-12-26 09:00'})});
  const {rung} = await t.wait('?wait=1');
  const r = await (await t.out(NOTE_TO, 'POST', WK, ogg())).json();
  assert.deepEqual(r, {h: said.toUpperCase(), nt: [['remind', 'CALL BANK', said.toUpperCase(), 1135]]});
  assert.equal(await t.question(), 404);
  assert.equal(t.s.call.open, null);
  assert.deepEqual([t.s.voice.talk, t.s.voice.said, t.s.inbox.part], [[], null, null]);
  assert.ok(![...t.m.values()].some(v => /bank/i.test(JSON.stringify(v))), 'nothing is stored');
  await t.pass(60000);
  assert.equal((await rung).summoned, false);
});
test('notes: the words are kept whatever the sorting does', async () => {
  const said = 'Buy milk and eggs. Also an idea, a watch face with falling leaves.', plain = [['note', 'BUY MILK AND EGGS', said.toUpperCase(), -1]];
  const get = async brain => (await (await radio({ears: () => ({text: said}), brain}).out(NOTE_TO, 'POST', WK, ogg())).json()).nt;
  assert.deepEqual(await get(() => { throw new Error('down'); }), plain);
  assert.deepEqual(await get(() => ({response: 'sorry'})), plain);
  assert.deepEqual(await get(filed()), plain);
  const milk = {kind: 'todo', title: 'Milk, eggs', text: 'Buy milk and eggs.', when: ''}, idea = {kind: 'idea', title: 'Leaves face', text: 'A watch face with falling leaves.', when: ''};
  assert.deepEqual(await get(filed(milk, idea)), [['todo', 'MILK, EGGS', 'BUY MILK AND EGGS.', -1], ['idea', 'LEAVES FACE', 'A WATCH FACE WITH FALLING LEAVES.', -1]]);
  assert.deepEqual(await get(filed(milk, {...idea, text: 'A face.'})), plain, 'too much was lost');
  assert.deepEqual(await get(filed({...milk, kind: 'remind', when: '2026-12-26 09:00'})), [['todo', 'MILK, EGGS', said.toUpperCase(), -1]], 'nobody asked for an alarm');
});
test('notes: a time that is over, wrong or far away rings nothing', async () => {
  for (const when of ['2026-12-25 14:05', '2026-12-24 20:00', '2026-02-31 09:00', '2028-12-26 09:00', 'tomorrow', null]) {
    const t = radio({ears: () => ({text: 'remind me to call'}), brain: filed({kind: 'remind', title: 'Call', text: 'call', when})});
    assert.deepEqual((await (await t.out(NOTE_TO, 'POST', WK, ogg())).json()).nt, [['todo', 'CALL', 'REMIND ME TO CALL', -1]], String(when));
  }
});
test('notes: "take a note" to GH0ST does the same, also when the ears are slow and the assistant is quick', async () => {
  let done;
  const t = radio({ears: () => new Promise(r => { done = r; }), brain: filed({kind: 'todo', title: 'Milk', text: 'buy milk', when: ''})}), {rung} = await t.wait();
  const asked = t.call();
  await until(() => done);
  await t.pass(HEAR_MS);
  const {q} = await asked;
  await rung;
  const theirs = t.question(), sound = t.out('/question?audio=1', 'GET', AK);
  await settle();
  done({text: 'Take a note, buy milk'});
  assert.equal(await theirs, 404);
  assert.equal((await sound).status, 404);
  assert.deepEqual(await t.r(q), {q, h: 'BUY MILK', nt: [['todo', 'MILK', 'BUY MILK', -1]]});
  const quick = async text => { const u = radio({ears: () => ({text})}); return [await u.call(), u.s.call.open]; };
  assert.deepEqual(await quick('Take a note.'), [{h: 'TAKE A NOTE.', do: 'jot'}, null]);
  assert.deepEqual(await quick('Show my notes'), [{h: 'SHOW MY NOTES', do: 'notes'}, null]);
});

// Govee's cloud as its documents describe it, with three lights, one of them unplugged, and a plug
function govee(told = []) {
  const cap = (...n) => n.map(instance => ({type: 'x', instance})), lights = [
    {sku: 'H6159', device: 'AA:BB:CC:DD:EE:FF:11:22', deviceName: 'Desk strip', capabilities: cap('powerSwitch', 'brightness', 'colorRgb', 'colorTemperatureK', 'lightScene')},
    {sku: 'H5080', device: 'AA:BB:CC:DD:EE:FF:33:44', deviceName: 'Plug', capabilities: cap('powerSwitch')},
    {sku: 'H6008', device: 'AA:BB:CC:DD:EE:FF:55:66', deviceName: 'Lamp', capabilities: cap('powerSwitch', 'brightness')}];
  return async (url, o) => {
    const path = url.split('/v1/')[1], b = o.body && JSON.parse(o.body);
    if (o.headers['Govee-API-Key'] !== 'secret') return Response.json({code: 401}, {status: 401});
    if (path === 'user/devices') return Response.json({code: 200, data: lights});
    const desk = b.payload.sku === 'H6159';
    if (path === 'device/state') return Response.json({code: 200, payload: {capabilities: [{instance: 'online', state: {value: desk}}, {instance: 'powerSwitch', state: {value: 1}}, {instance: 'brightness', state: {value: 60}}, {instance: 'colorRgb', state: {value: 255}}]}});
    if (path === 'device/scenes') return Response.json({code: 200, payload: {capabilities: [{type: 'devices.capabilities.dynamic_scene', instance: 'lightScene', parameters: {options: [{name: 'Sunrise', value: {id: 1, paramId: 2}}]}}]}});
    told.push([b.payload.sku, b.payload.capability.instance, b.payload.capability.value]);
    return Response.json(desk ? {code: 200} : {code: 400}, {status: 200});
  };
}
test('lights: the list, what each can do, and orders', async () => {
  const told = [], t = make(null, govee(told), {GOVEE_API_KEY: 'secret'}), get = async (p, m = 'GET') => (await t.ask('/lights' + p, m, WK)).json();
  assert.deepEqual(await get(''), {l: [['1122', 'DESK STRIP', 1, 60, 255, 7], ['5566', 'LAMP', -1, 60, 255, 0]]});
  assert.deepEqual(await get('?i=1122&scenes=1'), {s: ['SUNRISE']});
  for (const p of ['do=on', 'do=off', 'do=bright&v=30', 'do=rgb&v=16711680', 'do=white&v=2700', 'do=scene&v=0']) assert.deepEqual(await get('?i=1122&' + p, 'POST'), {ok: 1}, p);
  assert.deepEqual(told.map(x => x.slice(1)), [['powerSwitch', 1], ['powerSwitch', 0], ['brightness', 30], ['colorRgb', 16711680], ['colorTemperatureK', 2700], ['lightScene', {id: 1, paramId: 2}]]);
  assert.deepEqual(await get('?i=all&do=off', 'POST'), {ok: 1, bad: 1});
  assert.equal(told.at(-1)[0], 'H6008');
  told.length = 0;
  for (const [p, x] of [['i=1122&do=bright&v=0', 'NOT UNDERSTOOD'], ['i=1122&do=toString', 'NOT UNDERSTOOD'], ['i=9999&do=on', 'NO SUCH LIGHT'], ['i=1122&do=scene&v=5', 'NO SUCH SCENE']]) assert.deepEqual(await get('?' + p, 'POST'), {x}, p);
  assert.deepEqual(told, []);
  assert.deepEqual(await get('?i=5566&do=on', 'POST'), {x: 'GOVEE ERROR 400'});
});
test('lights: only for the watch, and plain words when there is no key, a wrong one or no answer', async () => {
  const get = async (web, key) => (await make(null, web, {GOVEE_API_KEY: key}).ask('/lights', 'GET', WK)).json();
  assert.equal((await make().ask('/lights', 'GET', AK)).status, 401);
  assert.deepEqual(await get(govee()), {x: 'NO KEY'});
  assert.deepEqual(await get(govee(), 'old'), {x: 'WRONG KEY'});
  assert.deepEqual(await get(async () => { throw new Error('down'); }, 'secret'), {x: 'GOVEE IS SILENT'});
  assert.deepEqual(await get(async () => new Response('busy', {status: 429}), 'secret'), {x: 'TOO FAST, WAIT'});
});
