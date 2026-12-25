import { Room, GRACE_MS } from './room.js';

const MAX_ACTS = 40;

/**
 * Runs one room for the online version, where the host's phone stands in for the server.
 * A "line" is any object with send(message) and close(), so this works over WebRTC or in a test.
 */
export class Table {
  constructor(code, { countdown, newId = () => crypto.randomUUID() } = {}) {
    this.room = new Room(code, countdown);
    this.newId = newId;
    this.seats = new Map(); // token -> { id, line }
  }

  /** Seats a new player, or puts a returning one back in their seat. */
  sit(line, input, now) {
    if (typeof input?.token === 'string') {
      const seat = this.seats.get(input.token);
      if (!seat) return this.refuse(line, 'You are no longer in that room.');
      const old = seat.line;
      seat.line = line;
      if (old && old !== line) old.close();
      return this.welcome(input.token, seat, now);
    }
    const id = this.newId().slice(0, 8);
    const error = this.room.join({ name: input?.name, emitter: input?.emitter, id }, now);
    if (error) return this.refuse(line, error);
    const token = this.newId(), seat = { id, line };
    this.seats.set(token, seat);
    return this.welcome(token, seat, now);
  }

  refuse(line, error) { line.send({ t: 'no', error }); return null; }

  welcome(token, seat, now) {
    this.room.setOnline(seat.id, true, now);
    seat.line.send({ t: 'seat', code: this.room.code, id: seat.id, token });
    seat.line.send({ t: 'state', state: this.room.view(now) });
    return token;
  }

  act(token, line, { acts, n } = {}, now) {
    const seat = this.seats.get(token);
    if (!seat || seat.line !== line) return;
    for (const a of Array.isArray(acts) ? acts.slice(0, MAX_ACTS) : []) {
      if (a?.t === 'leave') { this.seats.delete(token); this.room.leave(seat.id); break; }
      this.room.act(seat.id, a, now);
    }
    this.flush(now);
    if (this.seats.has(token)) line.send({ t: 'charge', n, charge: this.room.charge(seat.id, now) });
  }

  lost(token, line, now) {
    const seat = this.seats.get(token);
    if (!seat || seat.line !== line) return;
    seat.line = null;
    this.room.setOnline(seat.id, false, now);
  }

  flush(now) {
    const { room } = this;
    if (!room.dirty && !room.events.length) return;
    const events = room.events.splice(0), state = room.view(now);
    room.dirty = false;
    for (const { line } of this.seats.values()) {
      if (events.length) line?.send({ t: 'fx', events });
      line?.send({ t: 'state', state });
    }
  }

  tick(now) {
    this.room.tick(now);
    for (const [token, seat] of this.seats) if (!this.room.players.has(seat.id)) { this.seats.delete(token); seat.line?.close(); }
    this.flush(now);
  }

  close() { for (const { line } of this.seats.values()) line?.send({ t: 'bye' }); this.seats.clear(); }
}

export { GRACE_MS };
