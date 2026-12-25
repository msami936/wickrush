// Rules for emitters, charge and damage. Pure functions: the caller passes the
// clock, so phones and the server run exactly the same code.

export const MAX_ENERGY = 100;
export const HIT_CAP = 60; // no single hit can put out a player on full energy
export const ZONES = { crown: 1.5, core: 1, limb: 0.6 };
export const TRIM_WINDOW = [0.45, 0.65];

const E = (id, name, family, dmg, interval, mag, reload, auto, cost, note, reach = 1) =>
  ({ id, name, family, dmg, interval, mag, reload, auto, cost, note, reach });

export const EMITTERS = [
  E('taper', 'Pistol', 'pistol', 14, 260, 12, 1400, false, 0, 'Quick to reload, easy to learn'),
  E('flicker', 'Carbine', 'auto', 6, 100, 30, 1900, true, 0, 'Hold to keep firing'),
  E('matchhead', 'Revolver', 'pistol', 20, 380, 8, 1500, false, 90, 'Fewer shots, harder ones'),
  E('cinder', 'Assault rifle', 'auto', 9, 150, 24, 2000, true, 100, 'Slower automatic with some weight'),
  E('beacon', 'Sniper', 'sniper', 38, 1100, 5, 2400, false, 120, 'One careful shot at a time'),
  E('harvest', 'Shotgun', 'shotgun', 26, 800, 6, 2200, false, 160, 'Wide spread that forgives a loose aim', 1.8),
  E('chorus', 'Machine gun', 'auto', 5, 75, 45, 2700, true, 220, 'Big magazine, long reload'),
  E('comet', 'Heavy sniper', 'sniper', 45, 1400, 4, 2600, false, 260, 'The hardest hit. Make it count'),
];
export const emitter = (id) => EMITTERS.find((e) => e.id === id) ?? EMITTERS[0];

/** `endless` guns never spend charge, so they never need a refill. */
export function newCharge(id, endless = false) {
  const e = emitter(id);
  return { id: e.id, ammo: e.mag, endless, nextAt: 0, reloadFrom: null, reloadUntil: null, trimmed: false };
}

/** Completes a refill whose time has passed. Time-based, so a paused tab can't get stuck. */
export function settle(c, now, slack = 0) {
  if (c.reloadUntil !== null && now + slack >= c.reloadUntil) fill(c);
  return c;
}

function fill(c) {
  c.ammo = emitter(c.id).mag;
  c.reloadFrom = c.reloadUntil = null;
  c.trimmed = false;
}

export function startReload(c, now, slack = 0) {
  settle(c, now, slack);
  const e = emitter(c.id);
  if (c.reloadUntil !== null || c.ammo >= e.mag) return false;
  c.reloadFrom = now;
  c.reloadUntil = now + e.reload;
  c.trimmed = false;
  return true;
}

/** Fires once. Spending the last charge begins a refill by itself. */
export function fire(c, now, slack = 0) {
  settle(c, now, slack);
  if (c.reloadUntil !== null) return { ok: false, why: 'reloading' };
  if (c.ammo <= 0) { startReload(c, now); return { ok: false, why: 'empty' }; }
  if (now + slack < c.nextAt) return { ok: false, why: 'cooling' };
  if (!c.endless) c.ammo -= 1;
  c.nextAt = Math.max(c.nextAt, now) + emitter(c.id).interval;
  if (c.ammo === 0) startReload(c, now);
  return { ok: true };
}

export const reloadProgress = (c, now) =>
  c.reloadUntil === null ? null
    : Math.min(1, Math.max(0, (now - c.reloadFrom) / (c.reloadUntil - c.reloadFrom)));

/** A second tap inside the gold window finishes the refill at once. One try per refill. */
export function trim(c, now, leeway = 0) {
  settle(c, now);
  const p = reloadProgress(c, now);
  if (p === null || c.trimmed) return false;
  c.trimmed = true;
  if (p < TRIM_WINDOW[0] - leeway || p > TRIM_WINDOW[1] + leeway) return false;
  fill(c);
  return true;
}

export const damageFor = (id, zone) =>
  Math.min(HIT_CAP, Math.round(emitter(id).dmg * (ZONES[zone] ?? 0)));
