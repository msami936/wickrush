import { MAX_ENERGY, EMITTERS, newCharge, fire, startReload, trim, settle, damageFor, ZONES } from './engine.js';
import { validLook } from './aim.js';

export const MAX_PLAYERS = 10;
export const MIN_PLAYERS = { solo: 2, teams: 4 };
export const COUNTDOWN = 5000;
export const MATCH_MS = 5 * 60_000;
export const GRACE_MS = 15_000;
const SLACK = 120; // network jitter allowed on fire rate and refill end, in ms
const TRIM_LEEWAY = 0.12;

export class Room {
  constructor(code, countdown = COUNTDOWN) {
    this.countdown = countdown;
    Object.assign(this, { code, mode: 'solo', endless: false, phase: 'lobby', hostId: null, winner: null, startsAt: 0, endsAt: 0 });
    this.players = new Map();
    this.events = [];
    this.dirty = true;
  }

  join({ id, name, emitter }, now) {
    if (this.phase !== 'lobby') return 'That match has already started. Join when it ends.';
    if (this.players.size >= MAX_PLAYERS) return 'That room is full.';
    const p = {
      id, name: String(name ?? '').trim().slice(0, 14) || 'Player',
      tint: this.freeTint(), look: null, team: this.players.size % 2, emitter: 'taper',
      ready: false, energy: MAX_ENERGY, alive: true, online: false, offlineSince: now,
      shots: 0, hits: 0, outs: 0, wins: 0, charge: newCharge('taper'),
    };
    this.players.set(id, p);
    this.setEmitter(p, emitter);
    this.hostId ??= id;
    this.dirty = true;
    return null;
  }

  freeTint() {
    const used = new Set([...this.players.values()].map((p) => p.tint));
    for (let i = 0; ; i++) if (!used.has(i)) return i;
  }

  setEmitter(p, id) {
    if (!EMITTERS.some((e) => e.id === id)) return;
    p.emitter = id;
    p.charge = newCharge(id);
  }

  setOnline(id, online, now) {
    const p = this.players.get(id);
    if (!p) return;
    p.online = online;
    p.offlineSince = now;
    this.dirty = true;
  }

  leave(id) {
    if (!this.players.delete(id)) return;
    if (this.hostId === id) this.hostId = this.players.keys().next().value ?? null;
    this.dirty = true;
    if (this.phase === 'countdown' && !this.canStart()) this.phase = 'lobby';
    if (this.phase === 'live') this.checkEnd();
  }

  canStart() {
    const ps = [...this.players.values()];
    return ps.length >= MIN_PLAYERS[this.mode] && ps.every((p) => p.look && (p.ready || p.id === this.hostId))
      && (this.mode === 'solo' || new Set(ps.map((p) => p.team)).size === 2);
  }

  act(id, a, now) {
    const p = this.players.get(id);
    if (!p || !a || typeof a !== 'object') return;
    if (this.phase === 'lobby') this.lobbyAct(p, a, now);
    else if (this.phase === 'live' && p.alive) this.liveAct(p, a, now);
    else if (this.phase === 'results' && a.t === 'again' && id === this.hostId) this.toLobby();
  }

  lobbyAct(p, a, now) {
    const host = p.id === this.hostId;
    if (a.t === 'ready') p.ready = !!a.on;
    else if (a.t === 'emitter') this.setEmitter(p, a.id);
    else if (a.t === 'scan') {
      const o = this.players.get(a.id);
      if (o && o !== p && validLook(a.look)) o.look = a.look.map((v) => Math.round(v * 1000) / 1000);
    } else if (a.t === 'endless' && host) this.endless = !!a.on;
    else if (a.t === 'team') p.team = p.team ? 0 : 1;
    else if (a.t === 'mode' && host) this.mode = a.mode === 'teams' ? 'teams' : 'solo';
    else if (a.t === 'start' && host && this.canStart()) {
      this.phase = 'countdown';
      this.startsAt = now + this.countdown;
    }
    this.dirty = true;
  }

  liveAct(p, a, now) {
    if (a.t === 'reload') startReload(p.charge, now, SLACK);
    else if (a.t === 'trim') trim(p.charge, now, TRIM_LEEWAY);
    else if (a.t === 'shot') {
      if (!fire(p.charge, now, SLACK).ok) return;
      p.shots++;
      const o = this.players.get(a.target);
      if (!o || o === p || !o.alive || !Object.hasOwn(ZONES, a.zone)) return;
      if (this.mode === 'teams' && o.team === p.team) return;
      const dmg = Math.min(o.energy, damageFor(p.emitter, a.zone));
      o.energy -= dmg;
      p.hits++;
      this.events.push({ t: 'hit', by: p.id, to: o.id, zone: a.zone, dmg });
      if (o.energy <= 0) {
        o.alive = false;
        p.outs++;
        this.events.push({ t: 'out', by: p.id, to: o.id });
        this.checkEnd();
      }
      this.dirty = true;
    }
  }

  checkEnd() {
    const alive = [...this.players.values()].filter((p) => p.alive);
    if (this.mode === 'teams' ? new Set(alive.map((p) => p.team)).size <= 1 : alive.length <= 1) this.finish(alive);
  }

  finish(winners) {
    this.phase = 'results';
    if (this.mode === 'teams') {
      const team = winners[0]?.team;
      this.winner = winners.length ? { team } : null;
      if (winners.length) for (const p of this.players.values()) if (p.team === team) p.wins++;
    } else {
      this.winner = winners.length === 1 ? { id: winners[0].id } : null;
      if (this.winner) winners[0].wins++;
    }
    this.dirty = true;
  }

  timeUp() {
    const ps = [...this.players.values()];
    const total = (p) => this.mode === 'teams'
      ? ps.reduce((n, o) => n + (o.team === p.team ? o.energy : 0), 0) : p.energy;
    const best = Math.max(...ps.map(total));
    const top = ps.filter((p) => total(p) === best);
    const tied = this.mode === 'teams' ? new Set(top.map((p) => p.team)).size > 1 : top.length > 1;
    this.finish(tied ? [] : top);
  }

  toLobby() {
    this.phase = 'lobby';
    this.winner = null;
    for (const p of this.players.values()) this.reset(p);
    this.dirty = true;
  }

  reset(p) {
    Object.assign(p, { ready: false, energy: MAX_ENERGY, alive: true, shots: 0, hits: 0, outs: 0, charge: newCharge(p.emitter, this.endless) });
  }

  tick(now) {
    for (const p of [...this.players.values()])
      if (!p.online && now - p.offlineSince > GRACE_MS) this.leave(p.id);
    if (this.phase === 'countdown' && now >= this.startsAt) {
      for (const p of this.players.values()) this.reset(p);
      this.phase = 'live';
      this.endsAt = now + MATCH_MS;
      this.dirty = true;
    } else if (this.phase === 'live' && now >= this.endsAt) this.timeUp();
  }

  charge(id, now) {
    const c = this.players.get(id)?.charge;
    if (!c) return null;
    settle(c, now, SLACK);
    return { ammo: c.ammo, left: c.reloadUntil === null ? null : c.reloadUntil - now };
  }

  view(now) {
    return {
      code: this.code, mode: this.mode, endless: this.endless, phase: this.phase, hostId: this.hostId, winner: this.winner,
      startsIn: this.startsAt - now, endsIn: this.endsAt - now, canStart: this.canStart(),
      players: [...this.players.values()].map(({ charge, offlineSince, ...p }) => p),
    };
  }
}
