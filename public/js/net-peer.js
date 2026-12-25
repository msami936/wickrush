// Room connection for the online version. There is no game server: the host's phone runs
// the room and the others connect to it directly. The site build ships this file as net.js.
import { Table, GRACE_MS } from '../shared/table.js';

const PREFIX = 'wickrush-v1-';
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const BEAT = 2000, SILENT = 9000, PATIENCE = 15_000;

const fail = (message) => Object.assign(new Error(message), { status: 503 });
const UNREACHABLE = 'Can\'t reach the connection service. Check your internet and try again.';
const BLOCKED = 'Found the room but couldn\'t connect. Try putting both phones on the same Wi-Fi.';

let library;
const loadPeer = () => (library ??= new Promise((done, stop) => {
  const s = document.createElement('script');
  s.src = new URL('../vendor/peerjs.min.js', import.meta.url).href;
  s.onload = () => done(window.Peer);
  s.onerror = () => { library = null; s.remove(); stop(fail(UNREACHABLE)); };
  document.head.append(s);
}));

const newCode = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => LETTERS[n % LETTERS.length]).join('');

/** Registers with the connection service, as a room code when hosting. */
async function register(id) {
  const Peer = await loadPeer();
  const peer = id ? new Peer(id) : new Peer();
  return new Promise((done, stop) => {
    const end = (e) => { clearTimeout(timer); peer.off('open', ok); peer.off('error', end); if (e) { peer.destroy(); stop(e); } else done(peer); };
    const ok = () => end();
    const timer = setTimeout(() => end(fail(UNREACHABLE)), PATIENCE);
    peer.on('open', ok);
    peer.on('error', end);
  });
}

export class Link {
  constructor(on) { this.on = on; this.open = false; this.sent = 0; this.timers = []; }

  async enter(path, data) {
    if (path === '/api/create') await this.host(data);
    else await this.join(data);
  }

  every(ms, run) { this.timers.push(setInterval(run, ms)); }

  hear(m) {
    if (!this.open || !m) return;
    if (m.t === 'state') this.on.state(m.state);
    else if (m.t === 'fx') this.on.fx(m.events);
    else if (m.t === 'charge') { if (m.n === this.sent && m.charge) this.on.charge(m.charge); }
    else if (m.t === 'bye') this.drop('The host closed the room.');
  }

  // ---------- hosting ----------
  async host(data) {
    for (let tries = 0; !this.peer; tries++) {
      this.code = newCode();
      try { this.peer = await register(PREFIX + this.code); }
      catch (e) { if (e.type !== 'unavailable-id' || tries > 4) throw e.status ? e : fail(UNREACHABLE); }
    }
    this.table = new Table(this.code);
    this.open = true;
    // The host's own messages arrive a moment later, the same as everyone else's.
    this.self = {
      send: (m) => {
        const copy = structuredClone(m);
        if (copy.t === 'seat') { this.id = copy.id; this.token = copy.token; } else queueMicrotask(() => this.hear(copy));
      },
      close() {},
    };
    this.table.sit(this.self, data, Date.now());
    this.peer.on('connection', (c) => this.guest(c));
    this.peer.on('error', () => {}); // one phone failing to connect must not end the room
    this.every(100, () => this.table.tick(Date.now()));
    // Losing the connection service only stops new players joining, so quietly get it back.
    this.every(3000, () => { if (this.peer.disconnected && !this.peer.destroyed) this.peer.reconnect(); });
  }

  guest(c) {
    let token = null, heard = Date.now();
    const line = { send: (m) => { if (c.open) c.send(m); }, close: () => setTimeout(() => c.close(), 200) };
    const watch = setInterval(() => {
      if (Date.now() - heard > SILENT) c.close();
      else line.send({ t: 'beat' });
    }, BEAT);
    c.on('data', (m) => {
      heard = Date.now();
      if (!this.open || !m || typeof m !== 'object') return;
      if (m.t === 'sit' && !token) { token = this.table.sit(line, m, heard); if (!token) line.close(); }
      else if (m.t === 'act' && token) this.table.act(token, line, m, heard);
    });
    const gone = () => { clearInterval(watch); if (token && this.table) this.table.lost(token, line, Date.now()); token = null; };
    c.on('close', gone);
    c.on('error', gone);
  }

  // ---------- joining ----------
  async join({ code, ...data }) {
    this.code = String(code).trim().toUpperCase();
    try { this.peer = await register(); } catch (e) { throw e.status ? e : fail(UNREACHABLE); }
    try { await this.dial(data); } catch (e) { this.peer.destroy(); throw e; }
    this.peer.on('error', () => {}); // redialling reports its own failures
    this.every(BEAT, () => {
      if (!this.open || this.redialling) return;
      if (Date.now() - this.heard > SILENT) this.line?.close();
      else if (this.line?.open) this.line.send({ t: 'beat' });
    });
  }

  dial(hello) {
    return new Promise((done, stop) => {
      const c = this.peer.connect(PREFIX + this.code, { reliable: true, serialization: 'json' });
      let settled = false;
      const end = (e) => {
        if (settled) return;
        settled = true; clearTimeout(timer); this.peer.off('error', missing);
        if (e) { c?.close(); stop(e); } else done();
      };
      const missing = (e) => end(fail(e.type === 'peer-unavailable' ? 'No room has that code. Check it with the host.' : UNREACHABLE));
      const timer = setTimeout(() => end(fail(BLOCKED)), PATIENCE);
      this.peer.on('error', missing);
      if (!c) return end(fail(UNREACHABLE));
      c.on('open', () => c.send({ t: 'sit', ...hello }));
      c.on('data', (m) => {
        this.heard = Date.now();
        if (m?.t === 'no') return end(Object.assign(fail(m.error), { refused: true }));
        if (m?.t === 'seat') { this.id = m.id; this.token = m.token; this.line = c; this.open = true; return end(); }
        if (this.line === c) this.hear(m);
      });
      c.on('error', () => end(fail(BLOCKED)));
      c.on('close', () => { end(fail(BLOCKED)); if (this.line === c) this.redial(); });
    });
  }

  /** The room keeps a seat for a short while, so try to get back into it. */
  async redial() {
    if (!this.open || this.redialling) return;
    this.redialling = true; this.line = null;
    const until = Date.now() + GRACE_MS;
    while (this.open && !this.line && Date.now() < until) {
      try {
        if (this.peer.disconnected && !this.peer.destroyed) this.peer.reconnect();
        await this.dial({ token: this.token });
      } catch (e) {
        if (e.refused) { this.redialling = false; return this.drop(e.message); }
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
    this.redialling = false;
    if (this.open && !this.line) this.drop('Lost the connection to the host.');
  }

  // ---------- both ----------
  send(act) {
    if (!this.open) return;
    const m = { t: 'act', acts: [act], n: ++this.sent };
    if (this.table) this.table.act(this.token, this.self, m, Date.now());
    else if (this.line?.open) this.line.send(m);
  }

  drop(why) { if (!this.open) return; this.close(); this.on.lost(why); }

  close() {
    this.open = false;
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
    const { peer } = this;
    this.line = null;
    if (peer) setTimeout(() => peer.destroy(), 300); // let the goodbye go out first
  }

  leave() {
    if (!this.open) return;
    if (this.table) this.table.close(); else this.send({ t: 'leave' });
    this.close();
  }
}
