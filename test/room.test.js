import test from 'node:test';
import assert from 'node:assert/strict';
import { Room, COUNTDOWN, MATCH_MS, GRACE_MS } from '../shared/room.js';

const look = Array.from({ length: 30 }, (_, i) => (i % 15 ? 0 : 1));
function live(n = 2, mode = 'solo', emitter = 'taper', endless = false) {
  const r = new Room('TEST');
  for (let i = 0; i < n; i++) {
    r.join({ id: `p${i}`, name: `P${i}`, emitter }, 0);
    r.setOnline(`p${i}`, true, 0);
    r.act(`p${i}`, { t: 'ready', on: true }, 0);
  }
  for (let i = 0; i < n; i++) r.act(`p${(i + 1) % n}`, { t: 'scan', id: `p${i}`, look }, 0);
  r.act('p0', { t: 'endless', on: endless }, 0);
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

test('a match waits until everyone is scanned by someone else', () => {
  const r = new Room('TEST');
  for (const id of ['a', 'b']) { r.join({ id }, 0); r.act(id, { t: 'ready', on: true }, 0); }
  r.act('a', { t: 'scan', id: 'a', look }, 0);
  r.act('a', { t: 'scan', id: 'b', look: ['x'] }, 0);
  assert.ok([...r.players.values()].every((p) => p.look === null));
  r.act('a', { t: 'scan', id: 'b', look }, 0);
  assert.equal(r.canStart(), false);
  r.act('b', { t: 'scan', id: 'a', look }, 0);
  assert.equal(r.canStart(), true);
});

test('no-reload rooms never run dry, and only the host can switch', () => {
  const r = live(2, 'solo', 'comet', true);
  for (let i = 0; i < 20; i++) r.act('p0', { t: 'shot' }, 10_000 + i * 1400);
  assert.equal(r.players.get('p0').shots, 20);
  assert.deepEqual(r.charge('p0', 50_000), { ammo: 4, left: null });
  const other = new Room('TEST');
  other.join({ id: 'a' }, 0); other.join({ id: 'b' }, 0);
  other.act('b', { t: 'endless', on: true }, 0);
  assert.equal(other.endless, false);
});

test('solo takes 2 to 10 players and two teams takes 4 to 10', () => {
  const r = new Room('TEST');
  for (let i = 0; i < 10; i++) assert.equal(r.join({ id: `p${i}` }, 0), null);
  assert.match(r.join({ id: 'p10' }, 0), /full/);
  assert.equal(new Set([...r.players.values()].map((p) => p.tint)).size, 10);
  for (const [n, mode] of [[2, 'solo'], [10, 'solo'], [4, 'teams'], [10, 'teams']]) assert.equal(live(n, mode).players.size, n);
  for (const [n, mode] of [[1, 'solo'], [3, 'teams']]) assert.throws(() => live(n, mode), { code: 'ERR_ASSERTION' });
});
