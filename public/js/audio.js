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

const FLASH = {
  spark: () => { tone(720, 240, 0.13); tone(1900, 900, 0.05, 'sine', 0.07); },
  stream: () => tone(520, 380, 0.07, 'triangle', 0.12),
  lance: () => { tone(300, 1300, 0.09, 'sine'); tone(1300, 110, 0.5, 'triangle', 0.2, 0.08); },
  flare: () => { tone(190, 70, 0.32, 'sawtooth', 0.12); tone(480, 160, 0.25); },
};
export const sfx = {
  flash: (family) => FLASH[family](),
  empty: () => tone(170, 140, 0.05, 'square', 0.06),
  reload: () => { tone(260, 200, 0.07); tone(340, 440, 0.09, 'triangle', 0.12, 0.13); },
  full: () => { tone(440, 445, 0.08); tone(660, 665, 0.16, 'triangle', 0.16, 0.08); },
  trim: () => { tone(660, 670, 0.07); tone(990, 1000, 0.2, 'triangle', 0.18, 0.07); },
  hit: () => tone(1100, 1500, 0.08, 'sine', 0.18),
  hurt: () => tone(150, 60, 0.3, 'sawtooth', 0.18),
  tick: () => tone(400, 390, 0.08),
};
