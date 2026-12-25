import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import { randomInt, randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Room } from '../shared/room.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MOUNTS = [
  ['/shared/', path.join(root, 'shared')],
  ['/vendor/', path.join(root, 'node_modules/@mediapipe/tasks-vision')],
  ['/', path.join(root, 'public')],
];
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json',
};
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const MAX_ROOMS = 500;

export function createApp({ countdown } = {}) {
  const rooms = new Map();   // code -> Room
  const seats = new Map();   // token -> { room, id, stream }

  const push = (seat, event, data) => seat.stream?.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

  function flush(room, now) {
    if (!room.dirty && !room.events.length) return;
    const events = room.events.splice(0);
    const view = room.view(now);
    room.dirty = false;
    for (const seat of seats.values()) {
      if (seat.room !== room) continue;
      if (events.length) push(seat, 'fx', events);
      push(seat, 'state', view);
    }
  }

  const timer = setInterval(() => {
    const now = Date.now();
    for (const [code, room] of rooms) {
      room.tick(now);
      flush(room, now);
      for (const [token, seat] of seats)
        if (seat.room === room && !room.players.has(seat.id)) { seat.stream?.end(); seats.delete(token); }
      if (!room.players.size) rooms.delete(code);
    }
  }, 100);
  const beat = setInterval(() => { for (const s of seats.values()) s.stream?.write(': beat\n\n'); }, 5000);

  async function body(req) {
    let size = 0;
    const parts = [];
    for await (const part of req) {
      if ((size += part.length) > 16_384) throw Object.assign(new Error('Too large'), { status: 413 });
      parts.push(part);
    }
    try { return JSON.parse(Buffer.concat(parts).toString()) ?? {}; }
    catch { throw Object.assign(new Error('Bad JSON'), { status: 400 }); }
  }

  const json = (res, status, data) => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(data));
  };

  function seat(res, room, input, now) {
    const id = randomUUID().slice(0, 8);
    const error = room.join({ ...input, id }, now);
    if (error) return json(res, 409, { error });
    const token = randomUUID();
    seats.set(token, { room, id, stream: null });
    json(res, 200, { code: room.code, id, token });
  }

  async function api(req, res, url) {
    const now = Date.now();
    if (req.method === 'GET' && url.pathname === '/api/stream') {
      const s = seats.get(url.searchParams.get('token'));
      if (!s) return json(res, 410, { error: 'You are no longer in that room.' });
      s.stream?.end();
      s.stream = res;
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
      s.room.setOnline(s.id, true, now);
      push(s, 'state', s.room.view(now));
      res.on('close', () => {
        if (s.stream !== res) return;
        s.stream = null;
        s.room.setOnline(s.id, false, Date.now());
      });
      return;
    }
    if (req.method !== 'POST') return json(res, 404, { error: 'Not found' });
    const input = await body(req);
    if (url.pathname === '/api/create') {
      if (rooms.size >= MAX_ROOMS) return json(res, 503, { error: 'The server is full. Try again soon.' });
      let code;
      do code = Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join(''); while (rooms.has(code));
      const room = new Room(code, countdown);
      rooms.set(code, room);
      return seat(res, room, input, now);
    }
    if (url.pathname === '/api/join') {
      const room = rooms.get(String(input.code ?? '').trim().toUpperCase());
      return room ? seat(res, room, input, now) : json(res, 404, { error: 'No room has that code. Check it with the host.' });
    }
    if (url.pathname === '/api/act') {
      const s = seats.get(input.token);
      if (!s) return json(res, 410, { error: 'You are no longer in that room.' });
      for (const a of Array.isArray(input.acts) ? input.acts.slice(0, 40) : []) {
        if (a?.t === 'leave') { s.room.leave(s.id); s.stream?.end(); seats.delete(input.token); break; }
        s.room.act(s.id, a, now);
      }
      flush(s.room, now);
      return json(res, 200, { charge: s.room.charge(s.id, now) });
    }
    json(res, 404, { error: 'Not found' });
  }

  async function file(res, pathname) {
    const [prefix, dir] = MOUNTS.find(([p]) => pathname.startsWith(p));
    const target = path.resolve(dir, pathname === '/' ? 'index.html' : pathname.slice(prefix.length));
    if (!target.startsWith(dir + path.sep)) return json(res, 404, { error: 'Not found' });
    try {
      const data = await readFile(target);
      res.writeHead(200, {
        'content-type': TYPES[path.extname(target)] ?? 'application/octet-stream',
        'cache-control': prefix === '/vendor/' ? 'max-age=86400' : 'no-cache',
        'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
      });
      res.end(data);
    } catch { json(res, 404, { error: 'Not found' }); }
  }

  const handler = async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      if (url.pathname.startsWith('/api/')) await api(req, res, url);
      else await file(res, decodeURIComponent(url.pathname));
    } catch (e) {
      if (!res.headersSent) json(res, e.status ?? 400, { error: e.status ? e.message : 'Bad request' });
      else res.end();
    }
  };
  return { handler, rooms, stop() { clearInterval(timer); clearInterval(beat); for (const s of seats.values()) s.stream?.end(); } };
}

const lanAddresses = () => Object.values(os.networkInterfaces()).flat()
  .filter((n) => n.family === 'IPv4' && !n.internal).map((n) => n.address);

/** Phones only open the camera on HTTPS, so the home server makes its own certificate. */
async function certificate(hosts) {
  const file = path.join(root, '.cert', 'local.json');
  try {
    const saved = JSON.parse(await readFile(file, 'utf8'));
    if (saved.expires > Date.now() && hosts.every((h) => saved.hosts.includes(h))) return saved;
  } catch { /* first run */ }
  const { generate } = (await import('selfsigned')).default;
  const expires = Date.now() + 90 * 86_400_000;
  const pems = await generate([{ name: 'commonName', value: 'Wickrush local' }], {
    algorithm: 'sha256', notAfterDate: new Date(expires),
    extensions: [{ name: 'subjectAltName', altNames: [{ type: 2, value: 'localhost' }, ...['127.0.0.1', ...hosts].map((ip) => ({ type: 7, ip }))] }],
  });
  const made = { key: pems.private, cert: pems.cert, hosts, expires };
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(made), { mode: 0o600 });
  return made;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const plain = process.argv.includes('--http');
  const port = Number(process.env.PORT) || (plain ? 8080 : 8443);
  const hosts = lanAddresses();
  const { handler } = createApp();
  const server = plain ? http.createServer(handler) : https.createServer(await certificate(hosts), handler);
  server.listen(port, () => {
    const scheme = plain ? 'http' : 'https';
    console.log(`Wickrush is running\n  This computer: ${scheme}://localhost:${port}`);
    for (const h of hosts) console.log(`  Phones:        ${scheme}://${h}:${port}`);
  });
}
