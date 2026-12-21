import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {modelForType, MODELS} from '../scripts/watch-models.mjs';

const pick = (name, desc, wtc) => MODELS[modelForType(name, desc, wtc)];

test('airliners get the right shape', () => {
  assert.equal(pick('BOEING 737-800', 'L2J', 'M'), 'jet2');
  assert.equal(pick('EMBRAER ERJ-170-200 (long wing)', 'L2J', 'M'), 'jet2');     // wing engines
  assert.equal(pick('BOMBARDIER Regional Jet CRJ-900', 'L2J', 'M'), 'rjet');      // tail engines
  assert.equal(pick('BOEING 777-300ER', 'L2J', 'H'), 'heavy2');
  assert.equal(pick('BOEING 747-400', 'L4J', 'H'), 'heavy4');
  assert.equal(pick('BOEING C-17 Globemaster 3', 'L4J', 'H'), 'cargo4');
  assert.equal(pick('MCDONNELL DOUGLAS MD-11', 'L3J', 'H'), 'tri');
});

test('small planes, helicopters and military', () => {
  assert.equal(pick('CESSNA 172 Skyhawk', 'L1P', 'L'), 'single_high');
  assert.equal(pick('PIPER PA-28-140/150/160/180', 'L1P', 'L'), 'single_low');
  assert.equal(pick('ATR 72-600', 'L2T', 'M'), 'tprop2_high');
  assert.equal(pick('BEECH 200 Super King Air', 'L2T', 'L'), 'tprop2_low');
  assert.equal(pick('GULFSTREAM G650', 'L2J', 'M'), 'bizjet');
  assert.equal(pick('GENERAL DYNAMICS F-16 Fighting Falcon', 'L1J', 'M'), 'fighter');
  assert.equal(pick('SIKORSKY UH-60 Black Hawk', 'H2T', 'M'), 'heli');
  assert.equal(modelForType('Hot air balloon', 'B0-', 'L'), -1);
});

test('every model has a sprite sheet and the type table only names real models', () => {
  for (const m of MODELS) assert.ok(existsSync(new URL(`../watch/sprites/${m}.png`, import.meta.url)), m);
  const table = JSON.parse(readFileSync(new URL('../scripts/data/watch-type-models.json', import.meta.url)));
  assert.ok(Object.keys(table).length > 2000);
  for (const v of Object.values(table)) assert.ok(v >= 0 && v < MODELS.length);
});
