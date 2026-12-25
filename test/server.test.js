import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../server/index.js';

test('two phones over HTTP: join, play, run dry, refill, and hit again', async (t) => {
  const app = createApp({ countdown: 100 });
  const server = http.createServer(app.handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const stop = new AbortController();
  t.after(() => { stop.abort(); app.stop(); server.close(); server.closeAllConnections(); });
  const post = async (path, data) => { const r = await fetch(base + path, { method: 'POST', body: JSON.stringify(data) }); return { status: r.status, ...(await r.json()) }; };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  const a = await post('/api/create', { name: 'A', emitter: 'taper' });
  const b = await post('/api/join', { code: a.code.toLowerCase(), name: 'B' });
  assert.equal((await post('/api/join', { code: '????' })).status, 404);
  for (const p of [a, b]) await fetch(`${base}/api/stream?token=${p.token}`, { signal: stop.signal });
  const room = app.rooms.get(a.code);
  const look = Array.from({ length: 30 }, (_, i) => (i % 15 ? 0 : 1));
  await post('/api/act', { token: a.token, acts: [{ t: 'scan', id: b.id, look }] });
  await post('/api/act', { token: b.token, acts: [{ t: 'scan', id: a.id, look }] });

  await post('/api/act', { token: b.token, acts: [{ t: 'ready', on: true }] });
  await post('/api/act', { token: a.token, acts: [{ t: 'start' }] });
  await wait(400);
  assert.equal(room.phase, 'live');
  for (let i = 0, r; i < 12; i++) {
    r = await post('/api/act', { token: a.token, acts: [{ t: 'shot' }] });
    assert.equal(r.charge.ammo, 11 - i);
    if (i < 11) await wait(265);
  }
  await wait(1420);
  const r = await post('/api/act', { token: a.token, acts: [{ t: 'shot', target: b.id, zone: 'core' }] });
  assert.equal(r.charge.ammo, 11);
  assert.equal(room.players.get(b.id).energy, 86);
  assert.equal((await post('/api/act', { token: 'nope', acts: [] })).status, 410);
});

test('files outside the public folders are not served', async (t) => {
  const app = createApp();
  const server = http.createServer(app.handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { app.stop(); server.close(); server.closeAllConnections(); });
  const get = (path) => new Promise((done) => http.get({ port: server.address().port, host: '127.0.0.1', path }, (r) => { r.resume(); done(r.statusCode); }));
  const codes = await Promise.all(['/', '/js/app.js', '/vendor/vision_bundle.mjs', '/%2e%2e%2fpackage.json', '/shared/..%2f.cert%2flocal.json', '/%zz'].map(get));
  assert.deepEqual(codes, [200, 200, 200, 404, 404, 400]);
});
