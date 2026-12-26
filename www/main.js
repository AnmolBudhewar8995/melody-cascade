import { SONGS } from './songs.js';
import { Game, buildChart, LANES, LEVELS, ROUNDS } from './engine.js';
import * as audio from './audio.js';

const $ = (id) => document.getElementById(id);
const canvas = $('stage');
const g = canvas.getContext('2d');
const COLORS = ['#ef476f', '#ffd166', '#06d6a0', '#4cc9f0'];
const STRIKE = 0.8;
const TILE = 0.13;

let W = 0, H = 0;
let game = null, song = null;
let state = 'menu'; // menu | playing | countdown | paused | ending | result
let level = read('level') in LEVELS ? read('level') : 'easy';
let last = 0, countdown = 0, endTimer = 0;
let popup = null;
const flash = new Array(LANES).fill(0);
const held = new Map(); // pointerId -> tile

function read(key) {
  try { return localStorage.getItem(`surtap.${key}`); } catch { return null; }
}
function write(key, value) {
  try { localStorage.setItem(`surtap.${key}`, value); } catch { /* storage is optional */ }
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
    b.onclick = () => start(s);
    return b;
  }));
  setState('menu');
}

function start(s) {
  song = s;
  audio.unlock();
  held.clear();
  flash.fill(0);
  popup = null;
  game = new Game(buildChart(song, level), {
    hit(tile, grade) {
      audio.play(tile.pitch, { length: Math.max(1.1, tile.hold + 0.6) });
      flash[tile.lane] = 1;
      popup = { text: grade, life: 1 };
    },
    backing(note) { audio.play(note.pitch, { volume: 0.16, length: 0.9 }); },
    over(result) {
      if (result === 'lost') audio.play(40, { volume: 0.4, length: 0.8 });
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
  $('verdict').textContent = won ? 'Song complete!' : 'Missed a tile';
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
}

function frame(now) {
  requestAnimationFrame(frame);
  // A slow frame pauses the song briefly instead of costing the player a tile.
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  if (state === 'playing') game.update(dt);
  else if (state === 'countdown' && (countdown -= dt) <= 0) setState('playing');
  else if (state === 'ending' && (endTimer -= dt) <= 0) showResult();
  if (game && state !== 'result') draw(dt);
}

function box(x, y, w, h, r) {
  g.beginPath();
  if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h);
  g.fill();
}

function draw(dt) {
  const laneW = W / LANES;
  const line = H * STRIKE;
  const pps = line / game.approach;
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
    const bottom = line + (game.time - tile.t) * pps + tileH / 2;
    if (bottom < 0) break;
    if (tile.state === 'done') continue;
    const h = tileH + tile.hold * pps;
    const x = tile.lane * laneW + 4;
    g.fillStyle = tile.state === 'missed' ? '#ffffff' : COLORS[tile.lane];
    if (tile.state === 'holding') {
      const shown = Math.max(8, Math.min(h, line - (bottom - h)));
      box(x, bottom - h, laneW - 8, shown, 12);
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
  if (popup && popup.life > 0) {
    g.globalAlpha = Math.min(1, popup.life * 2);
    g.font = '700 26px system-ui,sans-serif';
    g.fillText(popup.text, W / 2, H * 0.3);
    g.globalAlpha = 1;
    popup.life -= dt * 1.6;
  }
  if (game.combo > 2) {
    g.font = '600 18px system-ui,sans-serif';
    g.fillText(`Combo ${game.combo}`, W / 2, H * 0.3 + 30);
  }
  if (state === 'countdown') {
    g.font = '800 96px system-ui,sans-serif';
    g.fillText(String(Math.ceil(countdown)), W / 2, H * 0.5);
  }
  $('score').textContent = game.score;
  $('round').textContent = `Round ${game.round + 1} of ${ROUNDS}`;
}

canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (state !== 'playing') return;
  const lane = Math.max(0, Math.min(LANES - 1, Math.floor((e.clientX / W) * LANES)));
  const tile = game.tap(lane);
  if (tile?.hold) held.set(e.pointerId, tile);
});
for (const type of ['pointerup', 'pointercancel']) {
  window.addEventListener(type, (e) => {
    game?.release(held.get(e.pointerId));
    held.delete(e.pointerId);
  });
}
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

$('pause').onclick = pause;
$('resume').onclick = resume;
$('quit').onclick = showMenu;
$('home').onclick = showMenu;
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
window.__surtap = { get state() { return state; }, get game() { return game; } };

resize();
showMenu();
requestAnimationFrame((now) => { last = now; frame(now); });
