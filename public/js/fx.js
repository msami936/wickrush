// Draws everything over the camera: reticle, beam, moths and the lantern in hand.
const C = { ink: '#17302b', deep: '#0f211e', paper: '#f5ead0', ember: '#e8583a', gold: '#f4b73c', moss: '#2b4c43' };
const calm = matchMedia('(prefers-reduced-motion:reduce)');

function shape(g, fill, ...points) {
  g.beginPath(); points.forEach(([x, y]) => g.lineTo(x, y)); g.closePath(); g.fillStyle = fill; g.fill();
}
function flame(g, x, y, s) {
  for (const [k, fill] of [[1, C.gold], [0.5, C.paper]]) {
    g.beginPath(); g.moveTo(x, y - s * k);
    g.bezierCurveTo(x + s * 0.6 * k, y - s * 0.3 * k, x + s * 0.45 * k, y + s * 0.4 * k, x, y + s * 0.4 * k);
    g.bezierCurveTo(x - s * 0.45 * k, y + s * 0.4 * k, x - s * 0.6 * k, y - s * 0.3 * k, x, y - s * k);
    g.fillStyle = fill; g.fill();
  }
}

/** A paper lantern with a removable wick jar. `out` (0-1) is how far the jar is pulled out. */
export function lantern(g, family, out = 0, level = 1) {
  const [w, h] = { spark: [44, 78], stream: [38, 104], lance: [28, 136], flare: [66, 70] }[family];
  shape(g, C.paper, [-w * 0.32, -h - 12], [w * 0.32, -h - 12], [w * 0.5, -h], [-w * 0.5, -h]);
  shape(g, C.ember, [-w * 0.5, -h], [w * 0.5, -h], [w * 0.8, 0], [-w * 0.8, 0]);
  g.strokeStyle = '#a93822'; g.lineWidth = 3;
  for (let i = 1; i < 4; i++) { const x = w * (0.5 + 0.075 * i); g.beginPath(); g.moveTo(-x, -h + (h * i) / 4); g.lineTo(x, -h + (h * i) / 4); g.stroke(); }
  g.save(); g.translate(out * 110, out * 70); g.rotate(out * 0.5);
  g.fillStyle = C.deep; g.fillRect(-w * 0.36, -h * 0.68, w * 0.72, h * 0.62);
  if (level > 0) flame(g, 0, -h * 0.3, Math.min(w * 0.55, h * 0.3) * (0.45 + 0.55 * level));
  g.restore();
  shape(g, C.gold, [-w * 0.9, 0], [w * 0.9, 0], [w * 0.7, 16], [-w * 0.7, 16]);
  shape(g, C.moss, [-15, 16], [15, 16], [21, 120], [-21, 120]);
}

export class Fx {
  constructor(canvas) { this.g = canvas.getContext('2d'); this.c = canvas; this.shotAt = this.hitAt = this.hurtAt = -1e9; }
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

  draw(now, { family, level, reload, steady, locked, practice, tags = [], video }) {
    const [w, h] = this.size(), g = this.g, cx = w / 2, cy = h / 2;
    g.clearRect(0, 0, w, h);
    const kick = Math.max(0, 1 - (now - this.shotAt) / 140), zoom = steady ? 1.6 : 1;
    if (practice) for (const m of practice.moths) {
      const p = practice.project(m, w, h);
      this.moth(g, cx + (p.x - cx) * zoom, cy + (p.y - cy) * zoom, p.r * zoom, now, m);
    }
    if (video?.videoWidth) this.people(tags, video, zoom);
    const s = Math.min(1.35, Math.max(0.75, h / 720)), k = calm.matches ? 0 : kick;
    const lx = cx + (steady ? 0 : Math.min(120, w * 0.2)), ly = h - 132 * s + k * 16;
    if (kick > 0) {
      const wide = { spark: 7, stream: 5, lance: 14, flare: 46 }[family] * kick;
      g.globalAlpha = kick;
      shape(g, C.gold, [lx - wide, ly - 100 * s], [lx + wide, ly - 100 * s], [cx + (family === 'flare' ? wide : 2), cy], [cx - (family === 'flare' ? wide : 2), cy]);
      g.globalAlpha = 1;
    }
    g.save(); g.translate(lx, ly); g.scale(s, s); g.rotate((cx - lx) / 700 - k * 0.05);
    lantern(g, family, reload === null ? 0 : Math.sin(Math.PI * reload), reload === null ? level : reload > 0.5 ? 1 : 0);
    g.restore();

    const hit = now - this.hitAt < 180, r = (steady ? 13 : 20) + kick * 8;
    g.lineWidth = 3; g.strokeStyle = hit ? C.ember : locked ? C.gold : C.paper;
    g.shadowColor = '#000'; g.shadowBlur = 4;
    for (let i = 0; i < 3; i++) { const a = -Math.PI / 2 + (i * Math.PI * 2) / 3; g.beginPath(); g.arc(cx, cy, r, a - 0.62, a + 0.62); g.stroke(); }
    g.beginPath(); g.arc(cx, cy, hit ? 5 : 2, 0, 7); g.fillStyle = g.strokeStyle; g.fill(); g.shadowBlur = 0;

    const hurt = 1 - (now - this.hurtAt) / 450;
    if (hurt > 0) { g.globalAlpha = hurt * 0.75; g.lineWidth = 46; g.strokeStyle = C.ember; g.strokeRect(0, 0, w, h); g.globalAlpha = 1; }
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
