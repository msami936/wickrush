// All sounds are synthesised here; there are no audio files.
let ctx;
export function wake() { ctx ??= new (window.AudioContext ?? window.webkitAudioContext)(); if (ctx.state !== 'running') ctx.resume(); }

function tone(from, to, length, type = 'triangle', gain = 0.16, delay = 0) {
  if (ctx?.state !== 'running') return;
  const t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + length);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + length);
  o.connect(g).connect(ctx.destination);
  o.start(t); o.stop(t + length);
}

// Gunshots are worked out sample by sample from the parts of a real one: the muzzle crack,
// the blast behind it, a low boom, the action clacking, and the echo off nearby walls.
// Times are in seconds. `dark` is how muffled the blast is, from 0 to 1.
const GUNSHOTS = {
  pistol: { crack: 0.9, blast: 0.045, dark: 0.55, boom: 0.6, from: 170, to: 62, boomFor: 0.06, tail: 0.16, echo: 0.2, clack: 0.055, drive: 3, long: 0.8, gain: 0.55 },
  auto: { crack: 1, blast: 0.03, dark: 0.45, boom: 0.5, from: 190, to: 75, boomFor: 0.045, tail: 0.11, echo: 0.14, clack: 0.038, drive: 3.4, long: 0.5, gain: 0.42 },
  shotgun: { crack: 0.6, blast: 0.1, dark: 0.78, boom: 1, from: 120, to: 40, boomFor: 0.13, tail: 0.28, echo: 0.3, clack: 0.36, rack: true, drive: 4, long: 1.3, gain: 0.7 },
  sniper: { crack: 1.3, blast: 0.075, dark: 0.6, boom: 0.95, from: 150, to: 38, boomFor: 0.12, tail: 0.5, echo: 0.42, clack: 0.6, rack: true, drive: 4.2, long: 2, gain: 0.7 },
};

/** Fills `out` with one gunshot. */
export function renderShot(out, rate, k) {
  const click = (t, at) => (t < at ? 0 : Math.exp(-(t - at) / 0.006) * Math.sin((t - at) * 14_000) + Math.exp(-(t - at) / 0.012) * (Math.random() - 0.5));
  let blast = 0, far = 0, farther = 0, phase = 0, peak = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate, noise = Math.random() * 2 - 1;
    blast += (noise - blast) * (1 - k.dark) * (0.35 + 0.65 * Math.exp(-t / 0.05));
    phase += (2 * Math.PI * (k.to + (k.from - k.to) * Math.exp(-t / 0.03))) / rate;
    const crack = noise * k.crack * Math.exp(-t / 0.0035);
    const shot = crack + blast * 2.2 * Math.exp(-t / k.blast) + Math.sin(phase) * k.boom * Math.exp(-t / k.boomFor);
    // The echo loses its treble as it dies away, and comes back in a few uneven slaps.
    const soft = 0.02 + 0.16 * Math.exp(-t / (k.tail * 0.7));
    far += (noise - far) * soft; farther += (far - farther) * soft * 2;
    const slaps = 1 + [0.07, 0.13, 0.22].reduce((n, at) => n + (t > at ? 1.3 * Math.exp(-(t - at) / 0.03) : 0), 0);
    const echo = farther * 4 * k.echo * slaps * Math.min(1, t / 0.02) * Math.exp(-t / k.tail);
    const clack = click(t, k.clack) * 0.1 + (k.rack ? click(t, k.clack + 0.13) * 0.13 : click(t, k.clack + 0.03) * 0.07);
    out[i] = Math.tanh(shot * k.drive) * 0.85 + echo + clack;
    peak = Math.max(peak, Math.abs(out[i]));
  }
  const fade = rate * 0.05;
  for (let i = 0; i < out.length; i++) out[i] *= (k.gain / peak) * Math.min(1, (out.length - i) / fade);
}

const shots = {};
/** A few takes of each gun, so automatic fire doesn't sound like one clip on repeat. */
function load(family) {
  const k = GUNSHOTS[family];
  return (shots[family] ??= Array.from({ length: 3 }, () => {
    const b = ctx.createBuffer(1, Math.round(ctx.sampleRate * k.long), ctx.sampleRate);
    renderShot(b.getChannelData(0), ctx.sampleRate, k);
    return b;
  }));
}

let limiter;
function gunshot(family) {
  if (ctx?.state !== 'running') return;
  if (!limiter) { limiter = ctx.createDynamicsCompressor(); limiter.connect(ctx.destination); }
  const takes = load(family), n = ctx.createBufferSource();
  n.buffer = takes[Math.floor(Math.random() * takes.length)];
  n.playbackRate.value = 0.96 + Math.random() * 0.08;
  n.connect(limiter); n.start();
}
export const sfx = {
  shot: gunshot,
  ready: (family) => { if (ctx) load(family); }, // before a match, so the first shot isn't late
  empty: () => tone(170, 140, 0.05, 'square', 0.06),
  reload: () => { tone(260, 200, 0.07); tone(340, 440, 0.09, 'triangle', 0.12, 0.13); },
  full: () => { tone(440, 445, 0.08); tone(660, 665, 0.16, 'triangle', 0.16, 0.08); },
  trim: () => { tone(660, 670, 0.07); tone(990, 1000, 0.2, 'triangle', 0.18, 0.07); },
  hit: () => tone(1100, 1500, 0.08, 'sine', 0.18),
  hurt: () => tone(150, 60, 0.3, 'sawtooth', 0.18),
  dead: () => { tone(330, 200, 0.25, 'sawtooth', 0.16); tone(210, 45, 0.9, 'sawtooth', 0.2, 0.22); },
  tick: () => tone(400, 390, 0.08),
};
