import test from 'node:test';
import assert from 'node:assert/strict';
import { EMITTERS, newCharge, fire, startReload, trim, settle, damageFor, MAX_ENERGY } from '../shared/engine.js';
import { zoneAt, colours, blankHalf, recognise, likeness, averageLook, validLook, TOO_ALIKE } from '../shared/aim.js';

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

test('an endless lantern keeps firing and never reloads', () => {
  const c = newCharge('comet', true);
  for (let i = 0; i < 200; i++) assert.ok(fire(c, i * 1400).ok);
  assert.equal(c.reloadUntil, null);
  assert.equal(fire(c, 199 * 1400 + 10).why, 'cooling');
});

const cloth = (r, g, b, light = 1) => colours(Array.from({ length: 144 }, (_, i) => {
  const k = light * (0.85 + 0.3 * ((i * 7) % 12) / 12); // folds and shading
  return [r * k, g * k, b * k].map((v) => Math.min(255, v)).concat(255);
}).flat());
const outfit = (top, legs, light) => [...cloth(...top, light), ...(legs ? cloth(...legs, light) : blankHalf())];

test('scanned players are recognised again in brighter and dimmer light', () => {
  const [red, navy, denim, grey, black] = [[190, 40, 35], [35, 45, 110], [70, 95, 140], [130, 130, 132], [28, 28, 30]];
  const players = [
    { id: 'a', look: outfit(red, denim) }, { id: 'b', look: outfit(navy, black) },
    { id: 'c', look: outfit(grey, denim) }, { id: 'd', look: outfit(black, grey) },
  ];
  const tops = { a: [red, denim], b: [navy, black], c: [grey, denim], d: [black, grey] };
  for (const light of [0.8, 1, 1.2]) for (const p of players)
    assert.equal(recognise(outfit(...tops[p.id], light), players)?.id, p.id, `${p.id} at ${light}`);
  assert.equal(recognise(outfit(red, null), players)?.id, 'a', 'legs hidden');
  assert.equal(recognise(outfit([60, 170, 70], [60, 170, 70]), players), null, 'a stranger');
});

test('players dressed the same are flagged, never guessed', () => {
  const same = outfit([190, 40, 35], [70, 95, 140]);
  assert.ok(likeness(same, same) > TOO_ALIKE);
  assert.equal(recognise(same, [{ look: same }, { look: same }]), null);
  assert.ok(validLook(averageLook([same, outfit([190, 40, 35], null)])));
  assert.equal(validLook(same.slice(1)), false);
  assert.equal(validLook(same.map(() => NaN)), false);
});
