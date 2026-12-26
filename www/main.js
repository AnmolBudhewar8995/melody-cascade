import { SONGS } from './songs.js';
import { Game, buildChart, buildPractice, LANES, LEVELS, ROUNDS, STRIKE, TILE } from './engine.js';
import * as audio from './audio.js';

const $ = (id) => document.getElementById(id);
const canvas = $('stage');
const g = canvas.getContext('2d', { alpha: false });
const COLORS = ['#ef476f', '#ffd166', '#06d6a0', '#4cc9f0'];

let W = 0, H = 0;
let game = null, song = null;
let state = 'menu'; // menu | playing | countdown | paused | ending | result
let level = read('level') in LEVELS ? read('level') : 'easy';
let last = 0, countdown = 0, endTimer = 0;
let popup = null; // round announcements
let praise = []; // words beside the tiles just played
let wrong = null; // where an empty spot was touched
let sprites = [];
const shown = {};
const WORDS = { PERFECT: 'Wonderful!', GREAT: 'Very good!', GOOD: 'Good!' };
const flash = new Array(LANES).fill(0);
const held = new Map(); // pointerId -> tile
const resting = new Map(); // pointerId -> finger still waiting for a tile

function read(key) {
  try { return localStorage.getItem(`cascade.${key}`); } catch { return null; }
}
function write(key, value) {
  try { localStorage.setItem(`cascade.${key}`, value); } catch { /* storage is optional */ }
}
// Rewriting unchanged text makes the browser redo its layout every frame.
function setText(id, value) {
  if (shown[id] !== value) { shown[id] = value; $(id).textContent = value; }
}
const bestKey = () => `best.${song.id}.${level}`;

function setState(next) {
  state = next;
  $('menu').hidden = next !== 'menu';
  $('paused').hidden = next !== 'paused';
  $('result').hidden = next !== 'result';
  $('hud').hidden = next === 'menu' || next === 'result';
}

function showMenu() {
  game = null;
  held.clear();
  $('levels').replaceChildren(...Object.keys(LEVELS).map((name) => {
    const b = document.createElement('button');
    b.textContent = name[0].toUpperCase() + name.slice(1);
    b.dataset.level = name;
    b.setAttribute('aria-pressed', String(name === level));
    b.onclick = () => { level = name; write('level', name); showMenu(); };
    return b;
  }));
  $('songs').replaceChildren(...SONGS.map((s) => {
    const b = document.createElement('button');
    b.dataset.song = s.id;
    const name = document.createElement('span');
    const by = document.createElement('small');
    const best = document.createElement('i');
    name.textContent = s.title;
    by.textContent = s.by;
    name.append(by);
    best.textContent = `Best ${read(`best.${s.id}.${level}`) || 0}`;
    b.append(name, best);
    b.onclick = () => (read('taught') ? start(s) : teach(s));
    return b;
  }));
  setState('menu');
}

function reset() {
  audio.unlock();
  held.clear();
  resting.clear();
  flash.fill(0);
  popup = null;
  praise = [];
  wrong = null;
}

function onHit(tile, grade) {
  audio.play(tile.pitch);
  flash[tile.lane] = 1;
  praiseBeside(tile, WORDS[grade], Math.min(0.92, Math.max(0.2, game.place(tile).bottom - TILE / 2)));
}
function onHeld(tile, part) {
  if (part >= 1) praiseBeside(tile, 'Excellent!', 0.7);
}
// Shown on the side of the tile that has more room.
function praiseBeside(tile, text, y) {
  const right = tile.lane < LANES / 2;
  praise.push({ text, right, x: (tile.lane + (right ? 1 : 0)) / LANES, y, color: COLORS[tile.lane], life: 1 });
  if (praise.length > 4) praise.shift();
}

// The lesson comes before the first song, or from "How to play".
function teach(then) {
  reset();
  const chart = buildPractice();
  audio.prepare(chart.tiles.map((t) => t.pitch));
  game = new Game(chart, {
    hit: onHit,
    held: onHeld,
    empty(lane, y) { wrong = { lane, y, life: 1 }; popup = { text: 'Touch only the tiles', life: 1.6 }; },
    over() {
      write('taught', '1');
      if (!then) { showMenu(); return; }
      start(then);
      countdown = 3;
      setState('countdown');
    },
  });
  setState('playing');
}

function start(s) {
  song = s;
  reset();
  const chart = buildChart(song, level);
  audio.prepare([...chart.tiles, ...chart.backing].sort((a, b) => a.t - b.t).map((n) => n.pitch));
  game = new Game(chart, {
    hit: onHit,
    held: onHeld,
    backing(note) { audio.play(note.pitch, 0.16); },
    round(n) { popup = { text: `Round ${n + 1}: faster!`, life: 2.4 }; },
    empty(lane, y) { wrong = { lane, y, life: 1 }; },
    over(result) {
      if (result === 'lost') audio.play(40, 0.4);
      endTimer = 0.9;
      state = 'ending';
    },
  });
  setState('playing');
}

function showResult() {
  const won = game.over === 'won';
  const best = Number(read(bestKey()) || 0);
  const record = game.score > best;
  if (record) write(bestKey(), String(game.score));
  const stars = won ? ROUNDS : game.round;
  $('verdict').textContent = won ? 'Song complete!'
    : game.reason === 'empty' ? 'Touched an empty spot' : 'Missed a tile';
  $('stars').textContent = '★'.repeat(stars) + '☆'.repeat(ROUNDS - stars);
  $('stars').setAttribute('aria-label', `${stars} of ${ROUNDS} stars`);
  $('final').textContent = game.score;
  $('detail').textContent = `${record ? 'New best!' : `Best ${best}`} · Longest combo ${game.maxCombo}`;
  setState('result');
}

function pause() {
  if (state !== 'playing' && state !== 'countdown') return;
  for (const tile of held.values()) game.release(tile);
  held.clear();
  resting.clear();
  audio.suspend();
  setState('paused');
}

function resume() {
  audio.unlock();
  countdown = 3;
  setState('countdown');
}

function resize() {
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  W = canvas.clientWidth;
  H = canvas.clientHeight;
  canvas.width = Math.round(W * ratio);
  canvas.height = Math.round(H * ratio);
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  // Tiles are drawn once here and only copied while playing.
  sprites = COLORS.map((color) => {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round((W / LANES - 8) * ratio));
    c.height = Math.max(1, Math.round(H * TILE * ratio));
    const s = c.getContext('2d');
    s.fillStyle = color;
    s.beginPath();
    if (s.roundRect) s.roundRect(0, 0, c.width, c.height, 12 * ratio); else s.rect(0, 0, c.width, c.height);
    s.fill();
    return c;
  });
}

function frame(now) {
  requestAnimationFrame(frame);
  // A slow frame pauses the song briefly instead of costing the player a tile.
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  if (state === 'playing') {
    for (const [id, f] of resting) {
      const tile = game.catchLong(f.lane, f.y, f.landed);
      if (tile) { held.set(id, tile); resting.delete(id); }
    }
    game.update(dt);
  }
  else if (state === 'countdown' && (countdown -= dt) <= 0) setState('playing');
  else if (state === 'ending' && (endTimer -= dt) <= 0) showResult();
  if (game && state !== 'result') draw(dt);
}

function box(x, y, w, h, r) {
  g.beginPath();
  if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h);
  g.fill();
}

function label(text, x, y, color = '#ffffff') {
  g.lineJoin = 'round';
  g.lineWidth = 6;
  g.strokeStyle = '#101a2e';
  g.strokeText(text, x, y);
  g.fillStyle = color;
  g.fillText(text, x, y);
}

function draw(dt) {
  const laneW = W / LANES;
  const line = H * STRIKE;
  const tileH = H * TILE;
  g.fillStyle = '#101a2e';
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < LANES; i++) {
    if (flash[i] > 0) {
      g.globalAlpha = flash[i] * 0.35;
      g.fillStyle = COLORS[i];
      g.fillRect(i * laneW, 0, laneW, H);
      g.globalAlpha = 1;
      flash[i] = Math.max(0, flash[i] - dt * 4);
    }
    g.fillStyle = '#24365a';
    if (i) g.fillRect(i * laneW - 0.5, 0, 1, H);
  }
  g.fillStyle = '#ffffff';
  g.globalAlpha = 0.75;
  g.fillRect(0, line - 1.5, W, 3);
  g.globalAlpha = 1;

  for (let i = game.first; i < game.tiles.length; i++) {
    const tile = game.tiles[i];
    const bottom = game.place(tile).bottom * H;
    if (bottom < 0) break;
    if (tile.state === 'done') continue;
    const h = tileH + tile.hold * tile.speed * H;
    const x = tile.lane * laneW + 4;
    if (!tile.hold && tile.state === 'wait') {
      g.drawImage(sprites[tile.lane], x, bottom - h, laneW - 8, h);
      continue;
    }
    g.fillStyle = tile.state === 'missed' ? '#ffffff' : COLORS[tile.lane];
    if (tile.state === 'holding') {
      // The tile fills with white from the bottom while it is held.
      box(x, bottom - h, laneW - 8, h, 12);
      const filled = h * game.progress(tile);
      g.fillStyle = '#ffffff';
      g.globalAlpha = 0.65;
      g.fillRect(x, bottom - filled, laneW - 8, filled);
      g.globalAlpha = 1;
      continue;
    }
    box(x, bottom - h, laneW - 8, h, 12);
    if (tile.hold) {
      g.fillStyle = '#101a2e';
      g.globalAlpha = 0.35;
      box(x + laneW / 2 - 8, bottom - h + 14, 8, Math.max(0, h - 28), 4);
      g.globalAlpha = 1;
    }
  }

  g.textAlign = 'center';
  g.fillStyle = '#fff';
  if (game.practice) drawLesson(laneW);
  if (wrong) {
    g.globalAlpha = 0.8;
    g.fillStyle = '#ff2d2d';
    box(wrong.lane * laneW + 4, wrong.y * H - tileH / 2, laneW - 8, tileH, 12);
    g.globalAlpha = 1;
    if (game.practice && (wrong.life -= dt * 2) <= 0) wrong = null;
  }
  g.font = '800 23px system-ui,sans-serif';
  for (const p of praise) {
    g.globalAlpha = Math.min(1, p.life * 2.5);
    g.textAlign = p.right ? 'left' : 'right';
    label(p.text, p.x * W + (p.right ? 6 : -6), p.y * H - (1 - p.life) * 46, p.color);
    p.life -= dt * 1.5;
  }
  g.globalAlpha = 1;
  g.textAlign = 'center';
  praise = praise.filter((p) => p.life > 0);
  if (popup && popup.life > 0) {
    g.globalAlpha = Math.min(1, popup.life * 2);
    g.font = '700 26px system-ui,sans-serif';
    label(popup.text, W / 2, H * 0.3);
    g.globalAlpha = 1;
    popup.life -= dt * 1.6;
  }
  if (game.combo > 2) {
    g.font = '600 18px system-ui,sans-serif';
    label(`Combo ${game.combo}`, W / 2, H * 0.3 + 30);
  }
  if (state === 'countdown') {
    g.font = '800 96px system-ui,sans-serif';
    label(String(Math.ceil(countdown)), W / 2, H * 0.5);
  }
  setText('score', String(game.score));
  setText('round', game.practice ? 'Practice' : `Round ${game.round + 1} of ${ROUNDS}`);
}

function drawLesson(laneW) {
  const holding = game.tiles.some((t) => t.state === 'holding');
  const tile = game.nextTile();
  let text = 'Well done! The song starts now';
  if (holding) text = 'Keep holding while it fills';
  else if (tile?.hold) text = 'Long tile: press and hold';
  else if (tile) text = 'Touch the tile at the line';
  g.font = '700 22px system-ui,sans-serif';
  label(text, W / 2, H * 0.2);
  if (!tile || holding || game.time < tile.t) return;
  const pulse = 1 + 0.12 * Math.sin(performance.now() / 140);
  g.strokeStyle = '#ffffff';
  g.lineWidth = 5;
  g.beginPath();
  g.arc((tile.lane + 0.5) * laneW, H * STRIKE, laneW * 0.36 * pulse, 0, Math.PI * 2);
  g.stroke();
}

canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (state !== 'playing') return;
  const lane = Math.max(0, Math.min(LANES - 1, Math.floor((e.clientX / W) * LANES)));
  const y = e.clientY / H;
  const tile = game.tap(lane, y);
  if (tile?.hold) held.set(e.pointerId, tile);
  else if (!tile) resting.set(e.pointerId, { lane, y, landed: game.time });
});
for (const type of ['pointerup', 'pointercancel']) {
  window.addEventListener(type, (e) => {
    game?.release(held.get(e.pointerId));
    resting.delete(e.pointerId);
    held.delete(e.pointerId);
  });
}
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

$('pause').onclick = pause;
$('resume').onclick = resume;
$('quit').onclick = showMenu;
$('home').onclick = showMenu;
$('learn').onclick = () => teach(null);
$('again').onclick = () => start(song);
window.addEventListener('resize', resize);
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

// Android back button: pause a running game, then the song list, then leave.
const App = window.Capacitor?.Plugins?.App;
App?.addListener('backButton', () => {
  if (state === 'playing' || state === 'countdown') pause();
  else if (state === 'paused' || state === 'result') showMenu();
  else if (state === 'menu') App.exitApp();
});

// Read-only view for the automated tests.
window.__cascade = { get state() { return state; }, get game() { return game; } };

resize();
showMenu();
requestAnimationFrame((now) => { last = now; frame(now); });
