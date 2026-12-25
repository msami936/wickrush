import { emitter } from '../shared/engine.js';
export const PRACTICE_MS = 60_000;
const FOV = 60; // degrees across the longer screen side
const wrap = (d) => ((d + 540) % 360) - 180;
const rad = Math.PI / 180;

/** Moths placed around the player; turning the phone (or dragging) looks around. */
export class Practice {
  constructor(surface) {
    this.yaw = 0; this.pitch = 0; this.origin = null; this.score = 0; this.moths = []; this.off = new AbortController();
    const o = { signal: this.off.signal };
    window.addEventListener('deviceorientation', (e) => this.turn(e), o);
    let from = null;
    surface.addEventListener('pointerdown', (e) => { if (!e.target.closest('button')) from = e; }, o);
    window.addEventListener('pointermove', (e) => {
      if (!from || e.pointerId !== from.pointerId) return;
      this.yaw += (from.clientX - e.clientX) * 0.15;
      this.pitch = Math.max(-60, Math.min(60, this.pitch + (e.clientY - from.clientY) * 0.15));
      from = e;
    }, o);
    window.addEventListener('pointerup', () => { from = null; }, o);
    for (let i = 0; i < 5; i++) this.spawn();
  }

  turn({ alpha, beta, gamma }) {
    if (alpha === null || beta === null) return;
    const [z, x, y] = [alpha * rad, beta * rad, gamma * rad];
    const dx = -(Math.cos(z) * Math.sin(y) + Math.cos(y) * Math.sin(z) * Math.sin(x));
    const dy = -(Math.sin(z) * Math.sin(y) - Math.cos(z) * Math.cos(y) * Math.sin(x));
    const dz = -(Math.cos(x) * Math.cos(y));
    const yaw = Math.atan2(dx, dy) / rad, pitch = Math.asin(Math.max(-1, Math.min(1, dz))) / rad;
    this.origin ??= { yaw, pitch };
    this.yaw = wrap(yaw - this.origin.yaw);
    this.pitch = pitch - this.origin.pitch;
  }

  spawn() {
    this.moths.push({
      yaw: this.yaw + (Math.random() - 0.5) * 110, pitch: (Math.random() - 0.5) * 36, hp: 40,
      size: 2.6 + Math.random() * 1.6, phase: Math.random() * 6, drift: (Math.random() - 0.5) * 14, flash: 0,
    });
  }

  step(dt, now) {
    for (const m of this.moths) {
      m.yaw += m.drift * dt;
      m.pitch += Math.sin(now / 700 + m.phase) * 4 * dt;
      if (Math.abs(wrap(m.yaw - this.yaw)) > 75) m.drift = -Math.sign(wrap(m.yaw - this.yaw)) * Math.abs(m.drift || 6);
    }
  }

  project(m, w, h) {
    const px = Math.max(w, h) / FOV;
    return { x: w / 2 + wrap(m.yaw - this.yaw) * px, y: h / 2 - (m.pitch - this.pitch) * px, r: m.size * px };
  }

  flash(id, now) {
    const e = emitter(id);
    const m = this.moths.map((o) => ({ o, d: Math.hypot(wrap(o.yaw - this.yaw), o.pitch - this.pitch) }))
      .filter(({ o, d }) => d < o.size * e.reach).sort((a, b) => a.d - b.d)[0]?.o;
    if (!m) return false;
    m.hp -= e.dmg;
    m.flash = now;
    if (m.hp <= 0) { this.moths.splice(this.moths.indexOf(m), 1); this.score++; this.spawn(); }
    return true;
  }

  stop() { this.off.abort(); }
}
