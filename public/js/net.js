// Room connection. Updates arrive on an event stream and actions go out as
// ordered batches with one request in flight, so shots and refills never swap places.
async function post(path, data) {
  const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
  const out = await res.json();
  if (!res.ok) throw Object.assign(new Error(out.error), { status: res.status });
  return out;
}

export class Link {
  constructor(on) { this.on = on; this.queue = []; this.busy = false; this.open = false; }

  async enter(path, data) {
    Object.assign(this, await post(path, data));
    this.open = true;
    this.stream = new EventSource(`/api/stream?token=${this.token}`);
    this.stream.addEventListener('state', (e) => this.open && this.on.state(JSON.parse(e.data)));
    this.stream.addEventListener('fx', (e) => this.open && this.on.fx(JSON.parse(e.data)));
    this.stream.onerror = () => { if (this.open && this.stream.readyState === EventSource.CLOSED) this.drop('You lost your place in the room.'); };
  }

  drop(why) { if (!this.open) return; this.close(); this.on.lost(why); }
  send(act) { if (this.open) { this.queue.push(act); this.pump(); } }

  async pump() {
    if (this.busy) return;
    this.busy = true;
    while (this.open && this.queue.length) {
      const acts = this.queue.slice(0, 40);
      try {
        const out = await post('/api/act', { token: this.token, acts });
        this.queue.splice(0, acts.length);
        if (!this.queue.length && out.charge) this.on.charge(out.charge);
      } catch (e) {
        if (e.status === 410) this.drop(e.message);
        else if (e.status) this.queue.splice(0, acts.length);
        else { this.queue.length = 0; await new Promise((r) => setTimeout(r, 400)); }
      }
    }
    this.busy = false;
  }

  close() { this.open = false; this.stream?.close(); this.queue.length = 0; }
  leave() { if (this.open) { post('/api/act', { token: this.token, acts: [{ t: 'leave' }] }).catch(() => {}); this.close(); } }
}
