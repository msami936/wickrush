import { EMITTERS, emitter, newCharge, fire, settle, startReload, trim, reloadProgress, MAX_ENERGY } from '../shared/engine.js';
import { recognise, averageLook, likeness, TOO_ALIKE } from '../shared/aim.js';
import { MAX_PLAYERS, MIN_PLAYERS } from '../shared/room.js';
import { Link } from './net.js';
import { Vision } from './vision.js';
import { Practice, PRACTICE_MS } from './practice.js';
import { Fx, photo, loadGun, bullet } from './fx.js';
import { sfx, wake } from './audio.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const TINTS = ['#f4b73c', '#7fb8d8', '#e58a6f', '#9cc97a', '#c9a3d9', '#f5ead0', '#e85d9c', '#4fc7b5', '#8d8cf0', '#b08a5b'];
const dot = (tint) => { const d = el('span', { className: 'dot' }); d.style.background = TINTS[tint]; return d; };
/** Paints a small still picture and returns its canvas. */
function picture(canvas, w, h, paint) {
  canvas.width = w * 2; canvas.height = h * 2;
  const g = canvas.getContext('2d'); g.scale(2, 2); g.translate(w / 2, h / 2); paint(g);
  return canvas;
}
const ammoText = (endless) => (endless ? 'Unlimited, no reloading' : 'Unlimited, with reloads');

// ---------- saved profile ----------
const fresh = { name: '', endless: false, emitter: 'taper', owned: ['taper', 'flicker'], sparks: 0, best: 0, wins: 0, safe: false };
let me = { ...fresh };
try { me = { ...fresh, ...JSON.parse(localStorage.getItem('wickrush')) }; } catch { /* start fresh */ }
const save = () => { try { localStorage.setItem('wickrush', JSON.stringify(me)); } catch { /* private mode */ } };

// ---------- screens ----------
const screens = ['menu', 'shelf', 'lobby', 'play', 'results'];
let screen = 'menu';
function show(id) { screen = id; for (const s of screens) $(s).hidden = s !== id; if (id === 'menu') menu(); scrollTo(0, 0); }
let toastTimer;
function toast(text) { $('toast').textContent = text; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 4500); }

function menu() {
  $('name').value = me.name;
  $('equipped').textContent = emitter(me.emitter).name;
  $('stats').textContent = `${me.wins} wins · practice best ${me.best} · ${me.sparks} sparks`;
  $('ammo-mode').lastElementChild.textContent = ammoText(me.endless);
}

function shelf() {
  $('sparks').textContent = `${me.sparks} sparks`;
  $('emitters').replaceChildren(...EMITTERS.map((e) => {
    const owned = me.owned.includes(e.id), on = me.emitter === e.id;
    const b = el('button', { textContent: on ? 'In hand' : owned ? 'Use' : `${e.cost} sparks`, disabled: on || (!owned && me.sparks < e.cost) });
    b.onclick = () => {
      if (!owned) { me.sparks -= e.cost; me.owned.push(e.id); }
      me.emitter = e.id; save(); shelf();
    };
    const art = el('img', { src: photo(e.id), alt: '', loading: 'lazy' });
    return el('li', {}, art, el('h3', { textContent: e.name }), el('p', { textContent: e.note }),
      el('p', { textContent: `Strength ${e.dmg} · ${e.mag} bullets · ${(e.reload / 1000).toFixed(1)} s reload` }), b);
  }));
}

// ---------- camera, motion, wake lock ----------
const vision = new Vision($('cam')), fx = new Fx($('fx'));
let lock = null;
async function prepare(needPeople) {
  wake();
  // iOS only grants motion access from inside a tap, so ask before anything else is awaited.
  const motion = window.DeviceOrientationEvent?.requestPermission?.().catch(() => {});
  if (!me.safe) {
    $('safety').showModal();
    const agreed = await new Promise((done) => { $('safety-ok').onclick = () => { done(true); $('safety').close(); }; $('safety').onclose = () => done(false); });
    if (!agreed) return false;
    me.safe = true; save(); wake();
  }
  await motion;
  if (!vision.stream) {
    try { await vision.camera(); }
    catch (e) { toast(e.name === 'NotAllowedError' ? 'Camera access is off, so you can\'t tag people. Allow it in browser settings.' : `No camera picture. ${e.message}`); }
  }
  if (needPeople) vision.load().catch(() => toast('Could not load person detection. Check the internet connection, then rejoin.'));
  try { lock = await navigator.wakeLock?.request('screen'); } catch { /* optional */ }
  return true;
}
function release() { vision.stop(); lock?.release().catch(() => {}); lock = null; }

// ---------- play ----------
let game = null; // { kind, charge, practice, endsAt, seen }
let link = null, room = null;
let holding = false, steady = false, lastEnergy = MAX_ENERGY, message = { text: '', until: 0 };
const say = (text, ms = 900) => { message = { text, until: Date.now() + ms }; };

function begin(kind, id) {
  game?.practice?.stop();
  game = { kind, charge: newCharge(id, kind === 'practice' ? me.endless : room.endless), practice: kind === 'practice' ? new Practice($('play')) : null, endsAt: Date.now() + PRACTICE_MS, wasReloading: false };
  holding = steady = false; lastEnergy = MAX_ENERGY; fx.splats = []; fx.hurtAt = 0; say(''); sfx.ready(emitter(id).family); loadGun(id);
  $('play').classList.remove('scanning'); $('quit').textContent = 'Leave';
  show('play');
}
const canPlay = () => game && game.kind !== 'scan' && screen === 'play' && (game.kind === 'practice' || (room?.phase === 'live' && self()?.alive));
const self = () => room?.players.find((p) => p.id === link?.id);

function shoot() {
  if (!canPlay()) return;
  const now = Date.now(), c = game.charge, e = emitter(c.id);
  const shot = fire(c, now);
  if (!shot.ok) { if (shot.why !== 'cooling' && !holding) sfx.empty(); return; }
  fx.shoot(now); sfx.shot(e.family); navigator.vibrate?.(12);
  if (c.reloadUntil !== null) reloadStarted();
  if (game.practice) { if (game.practice.flash(c.id, now)) { fx.hitAt = now; sfx.hit(); } return; }
  const act = { t: 'shot' }, seen = vision.target(now, e.reach);
  if (seen) {
    const who = known(seen.person);
    if (!who) say('Not recognised');
    else if (!who.alive) say(`${who.name} is already out`);
    else if (room.mode === 'teams' && who.team === self().team) say('That\'s your team');
    else Object.assign(act, { target: who.id, zone: seen.zone });
  }
  link.send(act);
}

const reloadStarted = () => { game.wasReloading = true; sfx.reload(); };
function reloadTap() {
  if (!canPlay()) return;
  const now = Date.now(), c = settle(game.charge, now);
  if (c.reloadUntil !== null) {
    if (c.trimmed) return;
    const good = trim(c, now);
    link?.send({ t: 'trim' });
    if (good) { game.wasReloading = false; sfx.trim(); say('Quick reload!'); } else sfx.empty();
  } else if (startReload(c, now)) { link?.send({ t: 'reload' }); reloadStarted(); }
}

/** The server has the last word on charge. Only step in when the two disagree. */
function syncCharge(s) {
  if (game?.kind !== 'match' || room?.phase !== 'live') return;
  const now = Date.now(), c = settle(game.charge, now);
  if (c.ammo === s.ammo && (c.reloadUntil === null) === (s.left === null)) return;
  c.ammo = s.ammo;
  if (s.left === null) { c.reloadFrom = c.reloadUntil = null; c.trimmed = false; }
  else { c.reloadUntil = now + s.left; c.reloadFrom = c.reloadUntil - emitter(c.id).reload; }
}

let before = performance.now();
function frame(t) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (t - before) / 1000); before = t;
  if (screen !== 'play' || !game) return;
  const now = Date.now();
  if (game.kind === 'scan') return scanFrame(now);
  const c = settle(game.charge, now), e = emitter(c.id);
  if (game.wasReloading && c.reloadUntil === null) { game.wasReloading = false; sfx.full(); }
  if (holding && e.auto) shoot();
  let locked = false, tags = [];
  if (game.practice) {
    game.practice.step(dt, now);
    if (now >= game.endsAt) return endPractice();
  } else {
    try { vision.look(now); } catch { /* a dropped camera frame is harmless */ }
    const aimed = vision.target(now, e.reach);
    locked = !!aimed && !!known(aimed.person);
    tags = tagsFor(now);
  }
  const p = reloadProgress(c, now);
  fx.draw(now, { id: e.id, family: e.family, reload: p, steady, locked, practice: game.practice, energy: game.practice ? MAX_ENERGY : self()?.energy ?? MAX_ENERGY, tags, video: $('cam') });
  hud(now, c, e, p);
}

const set = (node, text) => { if (node.textContent !== text) node.textContent = text; };
function hud(now, c, e, p) {
  $('cam').style.transform = steady ? 'scale(1.6)' : '';
  set($('ammo'), c.endless ? '∞' : p === null ? `${c.ammo} / ∞` : 'Reloading');
  set($('ammo-note'), c.endless ? 'Never runs out' : p === null ? (c.ammo < e.mag ? 'Tap to reload' : 'Full') : c.trimmed ? 'Almost there' : 'Tap on gold');
  $('reload').classList.toggle('busy', p !== null);
  $('track').classList.toggle('used', c.trimmed);
  $('track').lastElementChild.style.left = `${(p ?? 0) * 100}%`;
  const energy = game.practice ? MAX_ENERGY : self()?.energy ?? 0;
  $('energy').firstElementChild.style.transform = `scaleX(${energy / MAX_ENERGY})`;
  $('energy').classList.toggle('low', energy <= 30);
  set($('energy').lastElementChild, game.practice ? `${game.practice.score} moths` : String(energy));
  const counting = game.kind === 'match' && room?.phase === 'countdown';
  const left = Math.max(0, Math.ceil((game.endsAt - now) / 1000));
  set($('clock'), counting ? '' : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`);
  $('msg').classList.toggle('count', counting);
  let text = now < message.until ? message.text : '';
  if (counting) { text = String(Math.max(1, Math.ceil((game.startsAt - now) / 1000))); if ($('msg').textContent !== text) sfx.tick(); }
  else if (!text && game.kind === 'match') {
    if (vision.stream && !vision.model) text = 'Getting person detection ready…';
  }
  set($('msg'), text);
}

function endPractice() {
  const { score } = game.practice, earned = score * 2;
  game.practice.stop(); game = null; release();
  me.sparks += earned; const record = score > me.best; if (record) me.best = score; save();
  $('verdict').textContent = record ? 'New best!' : 'Time\'s up';
  $('scores').replaceChildren(el('li', {}, dot(0), el('span', { textContent: 'Moths hit' }), el('b', { textContent: score })));
  $('earned').textContent = `You earned ${earned} sparks.`;
  $('again').hidden = false; $('again').textContent = 'Play again'; $('again').onclick = practise;
  show('results');
}
async function practise() { if (await prepare(false)) begin('practice', me.emitter); }

// ---------- rooms ----------
async function enter(path, extra = {}) {
  link?.leave();
  const next = new Link({ state: onState, fx: onFx, charge: syncCharge, lost: (why) => { toast(why); home(); } });
  if (!await prepare(true)) return;
  try {
    link = next; await next.enter(path, { name: me.name, emitter: me.emitter, ...extra });
    if (path === '/api/create' && me.endless) link.send({ t: 'endless', on: true });
  }
  catch (e) { link = null; release(); toast(e.status ? e.message : 'Can\'t reach the game server. Check you\'re on the same network.'); }
}
function home() { revive(); link?.leave(); link = room = null; game?.practice?.stop(); game = null; release(); show('menu'); }

function onState(s) {
  const was = room?.phase;
  room = s;
  if (was === 'live' && lastEnergy > 0 && !self().alive) die();
  else if (s.phase === 'lobby' || s.phase === 'countdown') revive();
  if (s.phase === 'lobby') {
    if (game?.kind === 'scan' && s.players.some((p) => p.id === game.id)) return;
    game = null; if (screen !== 'lobby') show('lobby'); lobby(); return;
  }
  if (s.phase === 'countdown' && (was !== 'countdown' || !game)) begin('match', self().emitter);
  if (s.phase === 'live' && (was !== 'live' || !game)) { begin('match', self().emitter); if (was) say('Go!'); }
  if (s.phase === 'results') { if (was !== 'results') results(was === 'live'); else controls(); return; }
  game.startsAt = Date.now() + s.startsIn; game.endsAt = Date.now() + (s.phase === 'live' ? s.endsIn : 0);
  const energy = self().energy;
  if (energy < lastEnergy) { fx.hurt(Date.now(), lastEnergy - energy); sfx.hurt(); navigator.vibrate?.([60, 40, 60]); }
  lastEnergy = energy;
  $('rivals').replaceChildren(...s.players.filter((p) => p.id !== link.id).map((p) =>
    el('li', { className: p.alive ? '' : 'out' }, dot(p.tint), `${p.name} ${p.energy}`)));
}

// The match can end on the same hit, so DEAD stays up for a moment over the results too.
let deadTimer;
function die() {
  lastEnergy = 0; holding = false; sfx.dead(); navigator.vibrate?.([200, 80, 400]);
  $('dead').hidden = false;
  clearTimeout(deadTimer);
  if (room.phase === 'results') deadTimer = setTimeout(revive, 2500);
}
function revive() { clearTimeout(deadTimer); $('dead').hidden = true; }

function onFx(events) {
  for (const e of events) {
    const name = (id) => room?.players.find((p) => p.id === id)?.name ?? 'Player';
    if (e.t === 'hit' && e.by === link.id) { fx.hitAt = Date.now(); sfx.hit(); say(`${e.zone === 'crown' ? 'Head' : e.zone === 'core' ? 'Body' : 'Limb'} ${e.dmg}`, 600); }
    if (e.t === 'out' && e.to !== link.id) say(`${name(e.to)} is out`, 1500);
  }
}

function lobby() {
  const host = room.hostId === link.id, mine = self();
  $('room-code').textContent = room.code;
  for (const b of $('modes').children) { b.setAttribute('aria-pressed', b.dataset.mode === room.mode); b.disabled = !host; }
  const short = MIN_PLAYERS[room.mode] - room.players.length;
  $('mode-note').textContent = `${MIN_PLAYERS[room.mode]} to ${MAX_PLAYERS} players. ${room.players.length} here now.`;
  $('players').replaceChildren(...room.players.map((p) => el('li', {}, dot(p.tint),
    el('span', {}, p.name, el('br'), el('small', { textContent: `${status(p)} · ${emitter(p.emitter).name} · ${p.wins} wins${room.mode === 'teams' ? ` · ${p.team ? 'Tide' : 'Ember'}` : ''}` })),
    p.id === link.id ? el('small', { textContent: p.look ? 'Scanned' : 'Not scanned yet' })
      : el('button', { textContent: p.look ? 'Rescan' : 'Scan', className: p.look ? '' : 'todo', onclick: () => startScan(p.id) }))));
  $('room-ammo').lastElementChild.textContent = ammoText(room.endless); $('room-ammo').disabled = !host;
  $('team').hidden = room.mode !== 'teams';
  $('go').textContent = host ? 'Start match' : mine.ready ? 'Not ready after all' : 'I\'m ready';
  $('go').disabled = host && !room.canStart;
  const unseen = room.players.filter((p) => !p.look).map((p) => (p === mine ? 'you' : p.name));
  const waiting = room.players.filter((p) => !p.ready && p.id !== room.hostId).length;
  $('lobby-note').textContent = short > 0 ? `Waiting for ${short} more player${short > 1 ? 's' : ''}.`
    : unseen.length ? `Still to be scanned: ${unseen.join(', ')}.` : alike() ? `${alike()} are dressed alike. Swap a jacket and rescan, or hits may be missed.` : waiting ? `Waiting for ${waiting} to be ready.`
      : host && !room.canStart ? 'Both teams need a player.' : host ? 'Everyone is ready.' : 'Waiting for the host to start.';
}

const status = (p) => (!p.online ? 'Reconnecting' : p.id === room.hostId ? 'Host' : p.ready ? 'Ready' : 'Not ready');
function alike() {
  const ps = room.players.filter((p) => p.look);
  for (const a of ps) for (const b of ps) if (a.id < b.id && likeness(a.look, b.look) > TOO_ALIKE) return `${a.name} and ${b.name}`;
  return '';
}

// ---------- scanning ----------
const SAMPLES = 12;
const known = (person) => (person.look ? recognise(person.look, room.players.filter((p) => p.id !== link.id)) : null);
function tagsFor(now) {
  if (now - vision.at > 300) return [];
  return vision.people.flatMap((person) => {
    const who = person.box && known(person);
    return who ? [{ box: person.box, name: who.alive ? who.name : `${who.name} (out)`, colour: TINTS[who.tint] }] : [];
  });
}

function startScan(id) {
  if (!vision.stream) return toast('Scanning needs the camera. Allow it in browser settings, then rejoin.');
  game = { kind: 'scan', id, looks: [], at: 0 };
  $('play').classList.add('scanning'); $('quit').textContent = 'Cancel'; $('msg').classList.remove('count');
  $('cam').style.transform = '';
  show('play');
}
function endScan() { game = null; show('lobby'); lobby(); }

function scanFrame(now) {
  const who = room.players.find((p) => p.id === game.id);
  if (!who) return endScan();
  try { vision.look(now); } catch { /* a dropped camera frame is harmless */ }
  const aimed = vision.target(now, 1.3), ok = !!aimed?.person.look;
  if (ok && vision.at !== game.at) { game.at = vision.at; game.looks.push(aimed.person.look); }
  const tags = ok && aimed.person.box ? [{ box: aimed.person.box, name: who.name, colour: TINTS[who.tint] }] : [];
  fx.scan(now, tags, $('cam'), game.looks.length / SAMPLES, ok);
  set($('msg'), !vision.model ? 'Getting person detection ready…' : ok ? 'Hold steady…' : `Point at ${who.name}, head to knees in view`);
  if (game.looks.length < SAMPLES) return;
  link.send({ t: 'scan', id: who.id, look: averageLook(game.looks) });
  sfx.trim(); navigator.vibrate?.(40); toast(`${who.name} is scanned.`);
  endScan();
}

function results(earnedNow) {
  if (!$('dead').hidden) { clearTimeout(deadTimer); deadTimer = setTimeout(revive, 2500); }
  game = null;
  const mine = self(), w = room.winner;
  const won = !!w && (room.mode === 'teams' ? w.team === mine.team : w.id === mine.id);
  $('verdict').textContent = !w ? 'A draw' : won ? 'You win!' : room.mode === 'teams' ? `${w.team ? 'Tide' : 'Ember'} wins`
    : `${room.players.find((p) => p.id === w.id)?.name ?? 'Nobody'} wins`;
  if (earnedNow) {
    const earned = 10 + mine.outs * 10 + (won ? 20 : 0);
    me.sparks += earned; if (won) me.wins++; save();
    $('earned').textContent = `You earned ${earned} sparks.`;
  }
  $('scores').replaceChildren(...[...room.players].sort((a, b) => b.wins - a.wins || b.outs - a.outs).map((p) => el('li', {}, dot(p.tint),
    el('span', {}, p.name, el('br'), el('small', { textContent: `${p.outs} out · ${p.shots ? Math.round((100 * p.hits) / p.shots) : 0}% on target` })),
    el('b', { textContent: `${p.wins} won` }))));
  controls();
  show('results');
}
function controls() {
  const host = room.hostId === link.id;
  $('again').hidden = !host; $('again').textContent = 'Rematch'; $('again').onclick = () => link.send({ t: 'again' });
}

// ---------- input ----------
$('name').onchange = (e) => { me.name = e.target.value.trim(); save(); };
$('shelf-open').onclick = () => { shelf(); show('shelf'); };
$('shelf-close').onclick = () => show('menu');
$('create').onclick = () => enter('/api/create');
$('join').onsubmit = (e) => { e.preventDefault(); const code = $('code').value.trim(); if (code.length === 4) enter('/api/join', { code }); else toast('Room codes have four letters.'); };
$('practice').onclick = practise;
for (const b of $('modes').children) b.onclick = () => link.send({ t: 'mode', mode: b.dataset.mode });
$('team').onclick = () => link.send({ t: 'team' });
$('go').onclick = () => { wake(); link.send(room.hostId === link.id ? { t: 'start' } : { t: 'ready', on: !self().ready }); };
$('leave').onclick = $('results-leave').onclick = home;
$('quit').onclick = () => (game?.kind === 'scan' ? endScan() : home());
$('ammo-mode').onclick = () => { me.endless = !me.endless; save(); menu(); };
$('room-ammo').onclick = () => link.send({ t: 'endless', on: !room.endless });

function hold(button, down, up) {
  const end = () => { button.classList.remove('on'); up(); };
  button.addEventListener('pointerdown', (e) => { e.preventDefault(); button.setPointerCapture(e.pointerId); button.classList.add('on'); down(); });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(type, end);
}
const press = () => { holding = false; shoot(); holding = true; };
hold($('fire'), press, () => { holding = false; });
hold($('steady'), () => { steady = true; }, () => { steady = false; });
hold($('reload'), reloadTap, () => {});
$('play').addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('keydown', (e) => {
  if (screen !== 'play' || e.repeat) return;
  if (e.code === 'Space') { e.preventDefault(); press(); }
  else if (e.code === 'KeyR') reloadTap();
  else if (e.code === 'ShiftLeft') steady = true;
});
addEventListener('keyup', (e) => { if (e.code === 'Space') holding = false; if (e.code === 'ShiftLeft') steady = false; });
addEventListener('blur', () => { holding = steady = false; });
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) { holding = steady = false; return; }
  if (vision.stream) { $('cam').play().catch(() => {}); try { lock = await navigator.wakeLock?.request('screen'); } catch { /* optional */ } }
});

picture($('ammo-icon'), 14, 26, (g) => bullet(g, 24));
menu();
requestAnimationFrame(frame);
