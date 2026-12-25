import test from 'node:test';
import assert from 'node:assert/strict';
import { Room, COUNTDOWN, MATCH_MS, GRACE_MS } from '../shared/room.js';

function live(n = 2, mode = 'solo', emitter = 'taper') {
  const r = new Room('TEST');
  for (let i = 0; i < n; i++) {
    r.join({ id: `p${i}`, name: `P${i}`, emitter }, 0);
    r.setOnline(`p${i}`, true, 0);
    r.act(`p${i}`, { t: 'ready', on: true }, 0);
  }
  r.act('p0', { t: 'mode', mode }, 0);
  r.act('p0', { t: 'start' }, 0);
  r.tick(COUNTDOWN);
  assert.equal(r.phase, 'live');
  return r;
}

test('server refuses shots on an empty charge, then accepts them after the refill', () => {
  const r = live();
  let now = 10_000;
  for (let i = 0; i < 12; i++, now += 260) r.act('p0', { t: 'shot' }, now);
  assert.equal(r.charge('p0', now).ammo, 0);
  r.act('p0', { t: 'shot', target: 'p1', zone: 'core' }, now);
  assert.equal(r.players.get('p1').energy, 100);
  now += 1400;
  assert.equal(r.charge('p0', now).ammo, 12);
  r.act('p0', { t: 'shot', target: 'p1', zone: 'core' }, now);
  assert.equal(r.players.get('p1').energy, 86);
});

test('last one standing wins, and a rematch keeps the score with a full charge', () => {
  const r = live(2, 'solo', 'comet');
  r.act('p0', { t: 'shot', target: 'p1', zone: 'crown' }, 10_000);
  r.act('p0', { t: 'shot', target: 'p1', zone: 'crown' }, 12_000);
  assert.deepEqual([r.phase, r.winner.id, r.players.get('p0').wins], ['results', 'p0', 1]);
  r.act('p0', { t: 'again' }, 13_000);
  assert.deepEqual([r.phase, r.charge('p0', 13_000).ammo, r.players.get('p0').wins], ['lobby', 4, 1]);
});

test('team-mates cannot hurt each other, and bad input is ignored', () => {
  const r = live(4, 'teams');
  r.act('p0', { t: 'shot', target: 'p2', zone: 'core' }, 10_000);
  r.act('p0', { t: 'shot', target: 'p1', zone: 'constructor' }, 11_000);
  r.act('p0', null, 11_000);
  assert.ok([...r.players.values()].every((p) => p.energy === 100));
});

test('time limit settles on energy, and dropping out ends a duel', () => {
  const a = live();
  a.act('p1', { t: 'shot', target: 'p0', zone: 'limb' }, 10_000);
  a.tick(COUNTDOWN + MATCH_MS);
  assert.equal(a.winner.id, 'p1');
  const b = live();
  b.setOnline('p1', false, 10_000);
  b.tick(10_001 + GRACE_MS);
  assert.equal(b.winner.id, 'p0');
});
