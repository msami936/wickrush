// Works out what the centre of the camera picture is pointing at.
// Landmark numbers follow the 33-point BlazePose layout.

const seen = (p) => p && (p.visibility ?? 1) > 0.4;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function toSegment(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

function inside(p, poly) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}

const LIMBS = [[11, 13], [13, 15], [12, 14], [14, 16], [23, 25], [25, 27], [24, 26], [26, 28]];

/** @returns {{zone:string, scale:number}|null} */
export function zoneAt(landmarks, width, height, reach = 1, at = { x: 0.5, y: 0.5 }) {
  const P = landmarks.map((l) => ({ x: l.x * width, y: l.y * height, visibility: l.visibility }));
  const p = { x: at.x * width, y: at.y * height };
  const [ls, rs, lh, rh] = [P[11], P[12], P[23], P[24]];
  if (!seen(ls) || !seen(rs)) return null;
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const torso = seen(lh) && seen(rh) ? dist(mid(ls, rs), mid(lh, rh)) : 0;
  const scale = Math.max(dist(ls, rs), torso * 0.5); // still sensible when someone is side-on

  if (seen(P[0]) && dist(p, P[0]) < scale * 0.36 * reach) return { zone: 'crown', scale };
  if (torso) {
    const edge = Math.min(...[[ls, rs], [rs, rh], [rh, lh], [lh, ls]].map(([a, b]) => toSegment(p, a, b)));
    if (inside(p, [ls, rs, rh, lh]) || edge < scale * 0.12 * reach) return { zone: 'core', scale };
  }
  for (const [a, b] of LIMBS)
    if (seen(P[a]) && seen(P[b]) && toSegment(p, P[a], P[b]) < scale * 0.17 * reach) return { zone: 'limb', scale };
  return null;
}

// ---------- recognising scanned players by their clothes ----------
// A "look" is 30 numbers: how much of each colour is on the top half (15) and
// legs (15). It holds no picture and nothing about faces.
export const LOOK_SIZE = 30;
const HUES = 12, HALF = 15;
const GREYS = [0.15, 0.5, 0.85];

/** Colour make-up of RGBA pixels. Neighbouring bins share, so small lighting shifts matter less. */
export function colours(pixels) {
  const bins = new Array(HALF).fill(0);
  const n = pixels.length / 4;
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
    const max = Math.max(r, g, b), d = max - Math.min(r, g, b), v = max / 255, s = max ? d / max : 0;
    const tint = Math.min(1, Math.max(0, (s - 0.15) / 0.2)) * Math.min(1, Math.max(0, (v - 0.12) / 0.12));
    if (tint > 0) {
      const h = (max === r ? (g - b) / d : max === g ? (b - r) / d + 2 : (r - g) / d + 4) / 6;
      const at = (((h % 1) + 1) % 1) * HUES, low = Math.floor(at) % HUES, part = at - Math.floor(at);
      bins[low] += tint * (1 - part) / n;
      bins[(low + 1) % HUES] += tint * part / n;
    }
    const k = v < GREYS[1] ? 0 : 1;
    const part = Math.min(1, Math.max(0, (v - GREYS[k]) / 0.35));
    bins[HUES + k] += (1 - tint) * (1 - part) / n;
    bins[HUES + k + 1] += (1 - tint) * part / n;
  }
  return bins;
}

export const blankHalf = () => new Array(HALF).fill(0);
export const averageLook = (looks) => {
  // Legs can drop out of frame, so each half is averaged over the samples that saw it.
  const half = (from) => {
    const parts = looks.map((l) => l.slice(from, from + HALF)).filter((p) => p.some((v) => v > 0));
    return parts.length ? blankHalf().map((_, i) => parts.reduce((n, p) => n + p[i], 0) / parts.length) : blankHalf();
  };
  return [...half(0), ...half(HALF)];
};
export const validLook = (l) => Array.isArray(l) && l.length === LOOK_SIZE
  && l.every((v) => Number.isFinite(v) && v >= 0 && v <= 1.01) && l.slice(0, HALF).some((v) => v > 0);

/** 0 (nothing alike) to 1 (same clothes). Legs count only when both looks include them. */
export function likeness(a, b) {
  const shared = (from) => { let n = 0; for (let i = from; i < from + HALF; i++) n += Math.min(a[i], b[i]); return n; };
  const legs = (l) => l.slice(HALF).some((v) => v > 0);
  return legs(a) && legs(b) ? shared(0) * 0.65 + shared(HALF) * 0.35 : shared(0);
}

export const TOO_ALIKE = 0.75;

/** Which scanned player this is, or null when nobody fits or two fit equally well. */
export function recognise(look, players) {
  const ranked = players.filter((p) => p.look).map((p) => ({ p, s: likeness(look, p.look) })).sort((a, b) => b.s - a.s);
  if (!ranked.length || ranked[0].s < (ranked.length === 1 ? 0.35 : 0.45)) return null;
  return ranked[1] && ranked[0].s - ranked[1].s < 0.07 ? null : ranked[0].p;
}
