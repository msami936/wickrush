import test from 'node:test';
import assert from 'node:assert/strict';
import { EMITTERS, newCharge, fire, startReload, trim, settle, damageFor, MAX_ENERGY } from '../shared/engine.js';
import { zoneAt, shirtColour, whoIs, VESTS } from '../shared/aim.js';

for (const e of EMITTERS) test(`${e.name} empties, refills itself and fires again, three times over`, () => {
  const c = newCharge(e.id);
  let now = 1000;
  for (let round = 0; round < 3; round++) {
    for (let i = 0; i < e.mag; i++) { assert.ok(fire(c, now).ok); now += e.interval; }
    const began = now - e.interval;
    assert.equal(c.ammo, 0);
    assert.equal(fire(c, began + e.reload - 1).why, 'reloading');
    now = began + e.reload;
    settle(c, now);
    assert.equal(c.ammo, e.mag);
    now = Math.max(now, c.nextAt);
  }
});

test('manual refill works part way and is ignored when full or already running', () => {
  const c = newCharge('taper');
  assert.equal(startReload(c, 0), false);
  fire(c, 0);
  assert.equal(startReload(c, 10), true);
  assert.equal(startReload(c, 500), false);
  assert.equal(settle(c, 1409).ammo, 11);
  assert.equal(settle(c, 1410).ammo, 12);
});

test('trim finishes in the window, and a miss costs only the try', () => {
  const c = newCharge('taper');
  fire(c, 0); startReload(c, 0);
  assert.equal(trim(c, 700), true);
  assert.equal(c.ammo, 12);
  fire(c, 1000); startReload(c, 1000);
  assert.equal(trim(c, 1100), false);
  assert.equal(trim(c, 1700), false);
  assert.equal(settle(c, 2400).ammo, 12);
});

test('fire rate is enforced and no hit is a one-hit out', () => {
  const c = newCharge('taper');
  fire(c, 0);
  assert.equal(fire(c, 100).why, 'cooling');
  for (const e of EMITTERS) assert.ok(damageFor(e.id, 'crown') < MAX_ENERGY);
});

test('aim finds crown, core, limb and a miss', () => {
  const L = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0 }));
  const put = (i, x, y) => { L[i] = { x, y, visibility: 1 }; };
  put(0, .5, .2); put(11, .6, .3); put(12, .4, .3); put(23, .57, .6); put(24, .43, .6);
  put(13, .7, .45); put(15, .75, .6);
  const z = (x, y) => zoneAt(L, 1000, 1000, 1, { x, y })?.zone ?? null;
  assert.equal(z(.5, .2), 'crown');
  assert.equal(z(.5, .45), 'core');
  assert.equal(z(.72, .52), 'limb');
  assert.equal(z(.05, .9), null);
});

test('every shirt colour reads as itself; an unclear one is not guessed', () => {
  for (const [name, hex] of Object.entries(VESTS)) {
    const n = parseInt(hex.slice(1), 16);
    assert.equal(shirtColour(n >> 16, (n >> 8) & 255, n & 255), name);
  }
  const two = [{ vest: 'red', alive: true }, { vest: 'blue', alive: true }];
  assert.equal(whoIs('blue', two), two[1]);
  assert.equal(whoIs(null, two), null);
  assert.equal(whoIs(null, two.slice(0, 1)), two[0]);
});
