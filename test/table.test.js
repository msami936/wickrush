import test from 'node:test';
import assert from 'node:assert/strict';
import { Table, GRACE_MS } from '../shared/table.js';

const phone = () => { const got = []; return { got, closed: false, send(m) { got.push(structuredClone(m)); }, close() { this.closed = true; }, last: (t) => got.findLast((m) => m.t === t) }; };
const look = Array.from({ length: 30 }, (_, i) => (i % 15 ? 0 : 1));

function match() {
  const table = new Table('ABCD', { countdown: 100 }), a = phone(), b = phone();
  const ta = table.sit(a, { name: 'A', emitter: 'taper' }, 0), tb = table.sit(b, { name: 'B' }, 0);
  const ida = a.last('seat').id, idb = b.last('seat').id;
  table.act(ta, a, { n: 1, acts: [{ t: 'scan', id: idb, look }] }, 1);
  table.act(tb, b, { n: 1, acts: [{ t: 'scan', id: ida, look }, { t: 'ready', on: true }] }, 2);
  table.act(ta, a, { n: 2, acts: [{ t: 'start' }] }, 3);
  table.tick(200);
  assert.equal(table.room.phase, 'live');
  return { table, a, b, ta, tb, idb };
}

test('a host phone runs a match and both phones hear about a hit', () => {
  const { table, a, b, ta, idb } = match();
  table.act(ta, a, { n: 3, acts: [{ t: 'shot', target: idb, zone: 'core' }] }, 1000);
  assert.equal(a.last('charge').n, 3);
  assert.equal(a.last('charge').charge.ammo, 11);
  for (const p of [a, b]) {
    assert.equal(p.last('fx').events[0].to, idb);
    assert.equal(p.last('state').state.players.find((x) => x.id === idb).energy, 86);
  }
  assert.ok(!JSON.stringify(b.last('state')).includes(ta), 'seat tokens stay secret');
});

test('a dropped phone gets its seat back in time, and loses it after that', () => {
  const { table, b, tb, idb } = match();
  table.lost(tb, b, 1000);
  const again = phone();
  assert.equal(table.sit(again, { token: tb }, 1000 + GRACE_MS - 1), tb);
  assert.equal(again.last('seat').id, idb);
  table.lost(tb, b, 20_000); // the old connection closing late changes nothing
  assert.ok(table.room.players.get(idb).online);
  table.lost(tb, again, 20_000);
  table.tick(20_001 + GRACE_MS);
  assert.equal(table.room.phase, 'results');
  assert.equal(table.sit(phone(), { token: tb }, 40_000), null);
});

test('one phone cannot act for another, and nonsense is ignored', () => {
  const { table, b, ta, tb } = match();
  table.act(ta, b, { acts: [{ t: 'shot' }] }, 1000);
  assert.equal([...table.room.players.values()][0].shots, 0);
  for (const m of [undefined, {}, { acts: 'x' }, { acts: [null, 4, {}] }]) table.act(tb, b, m, 1000);
  assert.equal(table.sit(phone(), null, 1000), null, 'no joining mid-match');
});
