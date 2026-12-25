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

export const VESTS = {
  red: '#e2402f', yellow: '#f3bd2e', green: '#3f9b57', blue: '#3c74c9', white: '#f7f1e3', black: '#26252b',
};

/** Names the shirt colour of an average RGB sample, or null if it's between colours. */
export function shirtColour(r, g, b) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  const v = max / 255, s = max ? d / max : 0;
  if (v < 0.2) return 'black';
  if (s < 0.22) return v > 0.55 ? 'white' : v < 0.35 ? 'black' : null;
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  if (h < 20 || h > 335) return 'red';
  if (h >= 32 && h < 70) return 'yellow';
  if (h >= 80 && h < 170) return 'green';
  if (h >= 190 && h < 260) return 'blue';
  return null;
}

/** Picks who was tagged. With one other person left there is nobody to confuse them with. */
export function whoIs(colour, others) {
  const alive = others.filter((o) => o.alive);
  const match = alive.find((o) => o.vest === colour);
  if (match) return match;
  return alive.length === 1 ? alive[0] : null;
}
