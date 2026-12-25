// Draws everything over the camera: reticle, bullets, moths and the gun in hand.
const C = { ink: '#17302b', deep: '#0f211e', paper: '#f5ead0', ember: '#e8583a', gold: '#f4b73c', moss: '#2b4c43' };
const calm = matchMedia('(prefers-reduced-motion:reduce)');

function shape(g, fill, ...points) {
  g.beginPath(); points.forEach(([x, y]) => g.lineTo(x, y)); g.closePath(); g.fillStyle = fill; g.fill();
}
const box = (g, fill, x, y, w, h) => { g.fillStyle = fill; g.fillRect(x, y, w, h); };

// Photo cut-outs, all facing left. `long` is the length on screen in hand, and `muzzle` is how far
// down the picture the barrel sits, from 0 to 1.
const GUNS = {
  taper: { long: 170, muzzle: 0.1 }, flicker: { long: 235, muzzle: 0.27 },
  matchhead: { long: 185, muzzle: 0.1 }, cinder: { long: 265, muzzle: 0.26 },
  beacon: { long: 290, muzzle: 0.47 }, harvest: { long: 270, muzzle: 0.18 },
  chorus: { long: 265, muzzle: 0.26 }, comet: { long: 300, muzzle: 0.45 },
};
export const photo = (id) => new URL(`../guns/${id}.webp`, import.meta.url).href;
const photos = {};
/** Starts loading a gun's photo, so it is there by the time the match begins. */
export function loadGun(id) {
  if (!photos[id]) { photos[id] = new Image(); photos[id].src = photo(id); }
  return photos[id];
}

/** Draws a gun with its muzzle at 0,0 and the rest running off to the right. */
function gun(g, id) {
  const img = loadGun(id), { long, muzzle } = GUNS[id];
  if (!img.complete || !img.naturalWidth) return;
  const tall = (long * img.naturalHeight) / img.naturalWidth;
  g.shadowColor = '#f5ead088'; g.shadowBlur = 5; // a thin glow keeps dark metal readable on dark scenes
  g.drawImage(img, 0, -tall * muzzle, long, tall);
  g.shadowBlur = 0;
}

/** A cartridge pointing up, centred on 0,0: copper tip, brass case. */
export function bullet(g, size) {
  const w = size * 0.3;
  const metal = (...stops) => { const f = g.createLinearGradient(-w / 2, 0, w / 2, 0); stops.forEach((c, i) => f.addColorStop(i / (stops.length - 1), c)); return f; };
  g.beginPath(); g.moveTo(-w * 0.42, -size * 0.08); g.bezierCurveTo(-w * 0.42, -size * 0.32, -w * 0.12, -size * 0.46, 0, -size / 2);
  g.bezierCurveTo(w * 0.12, -size * 0.46, w * 0.42, -size * 0.32, w * 0.42, -size * 0.08); g.closePath();
  g.fillStyle = metal('#5e2c14', '#e09a6a', '#b0623a', '#4a200e'); g.fill();
  const brass = metal('#6b4a12', '#f7e09a', '#d1a03a', '#5a3c0c');
  box(g, brass, -w / 2, -size * 0.09, w, size * 0.49);
  box(g, '#4a3208', -w * 0.44, size * 0.4, w * 0.88, size * 0.035);
  box(g, brass, -w / 2, size * 0.435, w, size * 0.065);
}

const FLIGHT = 190, SPREAD = [[0, 0], [-26, -14], [25, -18], [-17, 22], [21, 19]];

export class Fx {
  constructor(canvas) { this.g = canvas.getContext('2d'); this.c = canvas; this.shotAt = this.hitAt = this.hurtAt = -1e9; this.shots = []; this.splats = []; }
  /** Splatters blood on the glass. Harder hits leave more. */
  hurt(now, dmg) {
    const count = Math.min(12, 4 + Math.round(dmg / 5));
    for (let i = 0; i < count; i++) {
      const a = Math.random() * 7, out = 0.62 + Math.random() * 0.5, r = 14 + Math.random() * (18 + dmg * 0.7);
      this.splats.push({
        at: now, x: 0.5 + (Math.cos(a) * out) / 2, y: 0.5 + (Math.sin(a) * out) / 2, r,
        run: Math.random() < 0.6 ? 40 + Math.random() * 110 : 0, dark: Math.random() < 0.4,
        edge: Array.from({ length: 14 }, () => 0.72 + Math.random() * 0.5),
        drops: Array.from({ length: 6 }, () => [Math.random() * 7, 1.3 + Math.random() * 1.5, r * (0.06 + Math.random() * 0.16)]),
      });
    }
    this.splats = this.splats.slice(-40);
    this.hurtAt = now;
  }
  shoot(now) { this.shotAt = now; this.shots.push(now); }
  size() {
    const d = Math.min(2, devicePixelRatio || 1), { clientWidth: w, clientHeight: h } = this.c;
    if (this.c.width !== Math.round(w * d) || this.c.height !== Math.round(h * d)) { this.c.width = Math.round(w * d); this.c.height = Math.round(h * d); }
    this.g.setTransform(d, 0, 0, d, 0, 0);
    return [w, h];
  }

  /** Side brackets and a name over each person the camera has recognised. */
  people(tags, video, zoom) {
    const { clientWidth: w, clientHeight: h } = this.c, g = this.g;
    const s = Math.max(w / video.videoWidth, h / video.videoHeight) * zoom;
    const X = (x) => w / 2 + (x - 0.5) * video.videoWidth * s, Y = (y) => h / 2 + (y - 0.5) * video.videoHeight * s;
    g.font = '700 16px "Avenir Next Condensed","Bahnschrift",sans-serif'; g.textAlign = 'center'; g.lineWidth = 3;
    for (const { box, name, colour } of tags) {
      const [x0, x1, y0, y1] = [X(box.x0) - 12, X(box.x1) + 12, Y(box.y0) - 22, Y(box.y1) + 8];
      g.strokeStyle = colour;
      for (const [x, d] of [[x0, 12], [x1, -12]]) { g.beginPath(); g.moveTo(x + d, y0); g.lineTo(x, y0 + 12); g.lineTo(x, y1 - 12); g.lineTo(x + d, y1); g.stroke(); }
      const tw = g.measureText(name).width + 16, ty = Math.max(150, y0 - 8);
      g.fillStyle = colour; g.fillRect((x0 + x1 - tw) / 2, ty - 18, tw, 24);
      g.fillStyle = C.deep; g.fillText(name, (x0 + x1) / 2, ty);
    }
  }

  scan(now, tags, video, progress, locked) {
    const [w, h] = this.size(), g = this.g;
    g.clearRect(0, 0, w, h);
    if (video.videoWidth) this.people(tags, video, 1);
    g.lineWidth = 7; g.strokeStyle = '#0f211ecc'; g.beginPath(); g.arc(w / 2, h / 2, 44, 0, 7); g.stroke();
    g.strokeStyle = locked ? C.gold : C.paper; g.beginPath(); g.arc(w / 2, h / 2, 44, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.02, progress)); g.stroke();
  }

  draw(now, { id, family, reload, steady, locked, practice, energy = 100, tags = [], video }) {
    const [w, h] = this.size(), g = this.g, cx = w / 2, cy = h / 2;
    g.clearRect(0, 0, w, h);
    const kick = Math.max(0, 1 - (now - this.shotAt) / 140), zoom = steady ? 1.6 : 1;
    if (practice) for (const m of practice.moths) {
      const p = practice.project(m, w, h);
      this.moth(g, cx + (p.x - cx) * zoom, cy + (p.y - cy) * zoom, p.r * zoom, now, m);
    }
    if (video?.videoWidth) this.people(tags, video, zoom);
    const s = Math.min(1.35, Math.max(0.75, h / 720)), k = calm.matches ? 0 : kick;
    // The gun comes in from the lower right with its barrel turned toward the reticle.
    const mx = cx + 24 * s + k * 10, my = Math.max(cy + 56, h - 285 * s) + k * 14, z = s;
    const dip = reload === null ? 0 : Math.sin(Math.PI * reload); // lowered to change magazines, then back up
    g.save(); g.translate(mx + dip * 50 * s, my + dip * 130 * s); g.rotate(dip * 0.35 - k * 0.04); g.transform(0.8 * z, 0.52 * z, -0.34 * z, 0.94 * z, 0, 0);
    gun(g, id);
    g.restore();
    if (kick > 0) this.muzzle(g, mx, my, (family === 'shotgun' || family === 'sniper' ? 40 : 26) * s * kick);
    this.bullets(g, now, family, mx, my, cx, cy, s);

    const hit = now - this.hitAt < 180, r = (steady ? 13 : 20) + kick * 8;
    g.lineWidth = 3; g.strokeStyle = hit ? C.ember : locked ? C.gold : C.paper;
    g.shadowColor = '#000'; g.shadowBlur = 4;
    for (let i = 0; i < 3; i++) { const a = -Math.PI / 2 + (i * Math.PI * 2) / 3; g.beginPath(); g.arc(cx, cy, r, a - 0.62, a + 0.62); g.stroke(); }
    g.beginPath(); g.arc(cx, cy, hit ? 5 : 2, 0, 7); g.fillStyle = g.strokeStyle; g.fill(); g.shadowBlur = 0;

    this.blood(g, now, w, h, energy);
  }

  blood(g, now, w, h, energy) {
    // Red closes in from the edges: strongly on a hit, and for good as energy runs low.
    const fresh = Math.max(0, 1 - (now - this.hurtAt) / 700), haze = Math.min(0.85, fresh * 0.7 + Math.max(0, (60 - energy) / 60) * 0.55);
    if (haze > 0) {
      const v = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.32, w / 2, h / 2, Math.hypot(w, h) * 0.55);
      v.addColorStop(0, '#7a040400'); v.addColorStop(1, '#7a0404');
      g.globalAlpha = haze; g.fillStyle = v; g.fillRect(0, 0, w, h); g.globalAlpha = 1;
    }
    const LASTS = 3200;
    this.splats = this.splats.filter((b) => now - b.at < LASTS);
    for (const b of this.splats) {
      const age = (now - b.at) / LASTS, x = b.x * w, y = b.y * h, grow = calm.matches ? 1 : Math.min(1, (now - b.at) / 90);
      g.globalAlpha = 0.9 * Math.min(1, (1 - age) * 2);
      g.fillStyle = b.dark ? '#5e0202' : '#9c0a08';
      g.beginPath();
      const at = (i) => { const n = b.edge.length, a = ((i % n) / n) * Math.PI * 2, d = b.r * grow * b.edge[i % n]; return [x + Math.cos(a) * d, y + Math.sin(a) * d]; };
      for (let i = 0; i <= b.edge.length; i++) { const [px, py] = at(i), [qx, qy] = at(i + 1); g.quadraticCurveTo(px, py, (px + qx) / 2, (py + qy) / 2); }
      g.fill();
      for (const [a, d, r] of b.drops) { g.beginPath(); g.arc(x + Math.cos(a) * b.r * d * grow, y + Math.sin(a) * b.r * d * grow, r, 0, 7); g.fill(); }
      if (b.run) { const len = b.run * (calm.matches ? 1 : Math.min(1, age * 1.6)), t = b.r * 0.13; g.beginPath(); g.moveTo(x - t * 1.6, y); g.lineTo(x + t * 1.6, y); g.lineTo(x + t, y + b.r + len); g.arc(x, y + b.r + len, t, 0, Math.PI); g.fill(); }
    }
    g.globalAlpha = 1;
  }

  muzzle(g, x, y, r) {
    for (const [k, fill] of [[1, C.ember], [0.72, C.gold], [0.36, C.paper]])
      shape(g, fill, ...Array.from({ length: 16 }, (_, i) => { const a = (i * Math.PI) / 8, d = r * k * (i % 2 ? 0.45 : 1); return [x + Math.sin(a) * d, y - Math.cos(a) * d]; }));
  }

  /** Each shot sends a bullet from the muzzle to the reticle. With reduced motion it just appears there. */
  bullets(g, now, family, mx, my, cx, cy, s) {
    this.shots = this.shots.filter((at) => now - at < FLIGHT);
    for (const at of this.shots) {
      const p = calm.matches ? 0.8 : (now - at) / FLIGHT;
      for (const [ox, oy] of family === 'shotgun' ? SPREAD : [[0, 0]]) {
        const tx = cx + ox, ty = cy + oy, x = mx + (tx - mx) * p, y = my + (ty - my) * p;
        const size = (family === 'sniper' ? 62 : family === 'shotgun' ? 34 : 46) * s * (1 - 0.55 * p);
        g.save(); g.translate(x, y); g.rotate(Math.atan2(tx - mx, my - ty));
        g.globalAlpha = 0.5; shape(g, C.gold, [-size * 0.14, size * 0.5], [size * 0.14, size * 0.5], [0, size * 2]); g.globalAlpha = 1;
        bullet(g, size);
        g.restore();
      }
    }
  }

  moth(g, x, y, r, now, m) {
    const flap = calm.matches ? 0.8 : 0.55 + 0.45 * Math.abs(Math.sin(now / 90 + m.phase));
    const wing = now - m.flash < 120 ? C.gold : C.paper;
    g.save(); g.translate(x, y);
    for (const side of [-1, 1]) {
      shape(g, wing, [0, -r * 0.2], [side * r * flap * 1.3, -r * 0.9], [side * r * flap, r * 0.15]);
      shape(g, C.ember, [0, 0], [side * r * flap * 0.85, r * 0.2], [side * r * flap * 0.5, r * 0.8]);
    }
    g.fillStyle = C.ink; g.beginPath(); g.ellipse(0, 0, r * 0.13, r * 0.5, 0, 0, 7); g.fill();
    g.restore();
  }
}
