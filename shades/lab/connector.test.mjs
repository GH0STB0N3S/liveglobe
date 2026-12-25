// node --test shades/lab/connector.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {Connector, TOOLS, VERSIONS, cleanCard} from './connector.js';
import {cleanCard as storeCard} from '../store/text.js';

const T0 = 1_800_000_000_000;
function setup() {
  const clock = {t: T0};
  const c = new Connector((who, key) => key === who + '-test-key', () => clock.t);
  const call = async (path, {method = 'POST', key, body, headers = {}} = {}) => {
    const res = await c.fetch(new Request('https://lab.test' + path, {method, headers: {
      ...(key ? {Authorization: 'Bearer ' + key} : {}), 'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream', ...headers},
    ...(body === undefined ? {} : {body: typeof body === 'string' ? body : JSON.stringify(body)})}));
    const s = await res.text();
    return {status: res.status, headers: res.headers, body: s ? JSON.parse(s) : null};
  };
  let id = 0;
  const mcp = (body, headers) => call('/mcp', {key: 'assistant-test-key', body, headers});
  const rpc = async (method, params) => (await mcp({jsonrpc: '2.0', id: ++id, method, params})).body;
  const tool = async (name, args) => {
    const r = (await rpc('tools/call', {name, arguments: args})).result;
    return {text: r.content[0].text, bad: r.isError === true};
  };
  const wrist = body => call('/wrist', {method: body ? 'POST' : 'GET', key: 'watch-test-key', body});
  return {c, clock, call, mcp, rpc, tool, wrist};
}
const READINGS = {hr: [72, 1], steps: [5234, 0], bb: [64, 200], st: [23, 90], bat: [81, 0], hd: [312, 0], alt: [35, 0], spd: [4.68, 2]};

test('the handshake as a client does it', async () => {
  const {mcp} = setup();
  const hello = await mcp({jsonrpc: '2.0', id: 0, method: 'initialize', params: {
    protocolVersion: '2025-06-18', capabilities: {}, clientInfo: {name: 'test', version: '1'}}});
  assert.equal(hello.status, 200);
  assert.match(hello.headers.get('Content-Type'), /application\/json/);
  assert.equal(hello.body.id, 0);
  assert.equal(hello.body.result.protocolVersion, '2025-06-18');
  assert.deepEqual(hello.body.result.capabilities, {tools: {}});
  const v = {'MCP-Protocol-Version': '2025-06-18'};
  const ready = await mcp({jsonrpc: '2.0', method: 'notifications/initialized'}, v);
  assert.deepEqual([ready.status, ready.body], [202, null]);
  assert.deepEqual((await mcp({jsonrpc: '2.0', id: 'a', method: 'ping'}, v)).body, {jsonrpc: '2.0', id: 'a', result: {}});
  const list = await mcp({jsonrpc: '2.0', id: 2, method: 'tools/list'}, v);
  assert.deepEqual(list.body.result.tools.map(t => t.name),
    ['get_wrist', 'show_card', 'add_item', 'list_items', 'done_item', 'take_me_there']);
  for (const t of TOOLS) assert.equal(t.inputSchema.type, 'object');
});

test('versions: a known one is kept, an unknown one gets our newest, a wrong header is refused', async () => {
  const {rpc, mcp} = setup();
  for (const v of VERSIONS) assert.equal((await rpc('initialize', {protocolVersion: v})).result.protocolVersion, v);
  assert.equal((await rpc('initialize', {protocolVersion: '1999-01-01'})).result.protocolVersion, VERSIONS[0]);
  assert.equal((await rpc('initialize', {})).error.code, -32602);
  assert.equal((await mcp({jsonrpc: '2.0', id: 1, method: 'ping'}, {'MCP-Protocol-Version': 'nope'})).status, 400);
});

test('keys: none, wrong and the other side\'s are all refused', async () => {
  const {call, c} = setup();
  const body = {jsonrpc: '2.0', id: 1, method: 'ping'};
  for (const [path, key] of [['/mcp'], ['/mcp', 'x'], ['/mcp', 'watch-test-key'], ['/wrist'], ['/wrist', 'assistant-test-key']]) {
    const r = await call(path, {key, body});
    assert.equal(r.status, 401);
    assert.equal(r.headers.get('WWW-Authenticate'), 'Bearer');
  }
  assert.equal(c.open(), false);
  assert.equal((await call('/other', {key: 'watch-test-key', body})).status, 404);
});

test('protocol errors have the right codes', async () => {
  const {mcp, rpc, call} = setup();
  const code = async b => { const r = await mcp(b); return [r.status, r.body.error.code]; };
  assert.deepEqual(await code('{oops'), [400, -32700]);
  assert.deepEqual(await code({id: 1, method: 'ping'}), [400, -32600]);
  assert.deepEqual(await code({jsonrpc: '2.0', id: null, method: 'ping'}), [400, -32600]);
  assert.deepEqual(await code([]), [400, -32600]);
  assert.deepEqual(await code('"' + 'x'.repeat(20000) + '"'), [413, -32600]);
  assert.equal((await rpc('resources/list')).error.code, -32601);
  assert.equal((await rpc('tools/call', {name: 'fetch'})).error.code, -32602);
  assert.equal((await rpc('tools/call', {name: 'constructor'})).error.code, -32602);
  assert.equal((await rpc('tools/call', {name: 'add_item', arguments: [1]})).error.code, -32602);
  assert.equal((await rpc('ping', [1])).error.code, -32602);
  for (const method of ['GET', 'DELETE']) {
    const r = await call('/mcp', {method, key: 'assistant-test-key'});
    assert.deepEqual([r.status, r.headers.get('Allow')], [405, 'POST']);
  }
  const both = await mcp([{jsonrpc: '2.0', id: 1, method: 'ping'}, {jsonrpc: '2.0', method: 'notifications/initialized'}]);
  assert.deepEqual(both.body, [{jsonrpc: '2.0', id: 1, result: {}}]);
});

test('get_wrist: closed, open without sharing, shared with ages, closed again, gone', async () => {
  const {tool, wrist, clock, c} = setup();
  assert.equal((await tool('get_wrist')).text, 'The watch app is not open.');
  await wrist();
  assert.match((await tool('get_wrist')).text, /sharing is switched off/);
  await wrist({r: READINGS});
  clock.t += 5000;
  const {text} = await tool('get_wrist');
  for (const s of ['Heart rate: 72 bpm (6 s old)', 'Steps today: 5234 (5 s old)', 'Body Battery: 64 of 100 (205 s old)',
    'Stress: 23 of 100 (95 s old)', 'Watch battery: 81 % (5 s old)', 'Facing: north-west, 312 degrees (5 s old)',
    'Altitude: 35 m (5 s old)', 'Moving speed: 4.7 km/h (7 s old)']) assert.ok(text.includes(s), s + ' in ' + text);
  clock.t = T0 + 60000;
  assert.match((await tool('get_wrist')).text, /^The watch app is not open\.\nLast readings it sent:\nHeart rate: 72/);
  clock.t = T0 + 120000;
  assert.equal((await tool('get_wrist')).text, 'The watch app is not open.');
  assert.deepEqual(c.readings, {});
});

test('switching sharing off forgets the readings at once; bad readings are left out', async () => {
  const {tool, wrist, c} = setup();
  await wrist({r: {hr: [900, 0], steps: ['5', 0], bb: 64, st: [20, -1], bat: [50, 0], where: [1, 2], alt: null}});
  assert.deepEqual(Object.keys(c.readings), ['bat']);
  await wrist({stop: true});
  assert.match((await tool('get_wrist')).text, /switched off/);
});

test('the checklist: add, read, tick from both sides, limits', async () => {
  const {tool, wrist} = setup();
  assert.equal((await tool('list_items')).text, 'The list is empty.');
  assert.match((await tool('add_item', {text: 'Buy milk'})).text, /number 1: BUY MILK\. The watch app is not open/);
  await tool('add_item', {text: 'Café tickets'});
  assert.deepEqual((await wrist({done: 1})).body.items, [{id: 1, x: 'BUY MILK', d: true}, {id: 2, x: 'CAFE TICKETS', d: false}]);
  assert.equal((await tool('list_items')).text, '1. [x] BUY MILK\n2. [ ] CAFE TICKETS');
  assert.equal((await tool('done_item', {number: 2})).text, 'Ticked: CAFE TICKETS.');
  assert.ok((await tool('done_item', {number: 9})).bad);
  assert.ok((await tool('done_item', {})).bad);
  for (const text of [undefined, 5, '', '\u{1F60E}', 'x'.repeat(19)]) assert.ok((await tool('add_item', {text})).bad, String(text));
  for (let i = 3; i <= 10; i++) assert.equal((await tool('add_item', {text: 'thing ' + i})).bad, false);   // two ticked ones make room
  assert.match((await tool('add_item', {text: 'one too many'})).text, /full/);
  assert.equal((await wrist()).body.items.length, 8);
});

test('take_me_there: reaches the watch, bad places are refused, gone after 2 hours', async () => {
  const {tool, wrist, clock} = setup();
  const tower = {name: 'Eiffel Tower', latitude: 48.8584, longitude: 2.2945};
  assert.match((await tool('take_me_there', tower)).text, /EIFFEL TOWER/);
  assert.deepEqual((await wrist()).body.place, {n: 1, t: 'EIFFEL TOWER', lat: 48.8584, lon: 2.2945});
  for (const bad of [{latitude: 91}, {longitude: -181}, {latitude: '48'}, {longitude: null}, {name: ''}, {name: 7}]) {
    assert.ok((await tool('take_me_there', {...tower, ...bad})).bad, JSON.stringify(bad));
  }
  clock.t = T0 + 7199_000;
  assert.ok((await wrist()).body.place);
  clock.t = T0 + 7200_000;
  assert.equal((await wrist()).body.place, null);
});

test('show_card: same limits as the live server, new number each time, gone after 15 minutes', async () => {
  const {tool, wrist, clock} = setup();
  const card = {title: 'Next train to town', big: '14:05:59', label: 'platform nine and', rows: [
    {label: 'Seats', value: 'plenty', percent: 140}, {label: 'Price', value: '12'}, 5, {label: 'late'}]};
  for (const c of [card, {}, null, [], {title: 'é’–'}, {rows: 'x'}, {big: 0}]) assert.deepEqual(cleanCard(c), storeCard(c));
  assert.equal((await tool('show_card', card)).bad, false);
  assert.deepEqual((await wrist()).body.card, {n: 1, ...cleanCard(card)});
  assert.ok((await tool('show_card', {})).bad);
  await tool('show_card', {title: 'Two'});
  assert.equal((await wrist()).body.card.n, 2);
  clock.t += 900_000;
  assert.equal((await wrist()).body.card, null);
});

test('the watch route refuses what it does not know', async () => {
  const {call} = setup();
  const w = o => call('/wrist', {key: 'watch-test-key', ...o});
  assert.equal((await w({body: '{'})).status, 400);
  assert.equal((await w({body: {}})).status, 400);
  assert.equal((await w({body: {r: 5}})).status, 400);
  assert.equal((await w({method: 'PUT', body: {}})).status, 405);
});
