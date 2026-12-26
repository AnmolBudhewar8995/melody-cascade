// Drives the real page over the DevTools protocol.
// Usage: node tests/e2e.mjs web|android <port>
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const [kind, port] = process.argv.slice(2);
const android = kind === 'android';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const adb = (...args) => execFileSync('adb', args, { maxBuffer: 64e6 });
mkdirSync('shots', { recursive: true });
setTimeout(() => { console.error('Timed out'); process.exit(1); }, 5 * 60_000).unref();

let page;
for (let i = 0; i < 60 && !page; i++) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    page = list.find((t) => t.type === 'page' && t.url.includes('localhost'));
  } catch { /* not up yet */ }
  if (!page) await sleep(1000);
}
assert.ok(page, 'game page not found');

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = () => bad(new Error('DevTools refused')); });
let id = 0;
const waiting = new Map();
const errors = [];
ws.onmessage = ({ data }) => {
  const m = JSON.parse(data);
  if (m.method === 'Runtime.exceptionThrown') errors.push(JSON.stringify(m.params.exceptionDetails));
  const w = waiting.get(m.id);
  if (!w) return;
  waiting.delete(m.id);
  if (m.error) w.bad(new Error(m.error.message)); else w.ok(m.result);
};
const send = (method, params = {}) => new Promise((ok, bad) => {
  waiting.set(++id, { ok, bad });
  ws.send(JSON.stringify({ id, method, params }));
});
const run = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
  return r.result.value;
};
async function until(expression, what, ms = 60_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await run(expression)) return; await sleep(50); }
  throw new Error(`${what}: not reached, state is ${await run('window.__cascade?.state')}`);
}
async function touch(x, y) {
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await sleep(40);
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
async function press(selector) {
  const p = await run(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await touch(p.x, p.y);
}
async function longPress(name, n = 0) {
  const tile = `window.__cascade.game.tiles.filter((t) => t.hold)[${n}]`;
  const p = await run(`(() => { const t = ${tile}; return { x: (t.lane + 0.5) * innerWidth / 4, y: innerHeight * 0.76 }; })()`);
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] });
  await sleep(300);
  assert.equal(await run(`${tile}.state`), 'holding', 'long tile is being held');
  const picture = name && shot(name);
  await sleep(1700);
  assert.equal(await run(`${tile}.state`), 'done', 'long tile is complete after two seconds');
  assert.equal(await run('window.__cascade.game.over'), null, 'game goes on');
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await picture;
}
async function shot(name) {
  const data = android
    ? adb('exec-out', 'screencap', '-p')
    : Buffer.from((await send('Page.captureScreenshot')).data, 'base64');
  writeFileSync(`shots/${kind}-${name}.png`, data);
}
const step = (text) => console.log(`ok - ${text}`);

await send('Runtime.enable');
await send('Page.enable');
if (!android) {
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });
}
const BOT = `(() => {
  const canvas = document.getElementById('stage');
  const down = new Map();
  let next = 100;
  const fire = (type, target, pointerId, lane, y = 0.8) => target.dispatchEvent(new PointerEvent(type,
    { pointerId, bubbles: true, cancelable: true, clientX: (lane + 0.5) * canvas.clientWidth / 4, clientY: y * canvas.clientHeight }));
  window.__bot = setInterval(() => {
    const { game, state } = window.__cascade;
    if (state !== 'playing') return;
    for (const [tile, pid] of down) if (tile.state !== 'holding') { fire('pointerup', window, pid, tile.lane); down.delete(tile); }
    for (let i = game.first; i < game.tiles.length; i++) {
      const tile = game.tiles[i];
      if (tile.t - game.time > 0.03) break;
      if (tile.hold && !window.__botHolds) continue;
      if (tile.state === 'wait') { fire('pointerdown', canvas, ++next, tile.lane, game.place(tile).bottom - 0.065); down.set(tile, next); }
    }
  }, 8);
})()`;

await until(`window.__cascade?.state === 'menu'`, 'song list');
await sleep(1000);
await shot('1-menu');
step('song list opens');

await press('[data-level=normal]');
await until(`document.querySelector('[data-level=normal]').getAttribute('aria-pressed') === 'true'`, 'level change', 5000);
await press('[data-song=twinkle]');
await until(`window.__cascade.state === 'playing'`, 'game start', 5000);
assert.equal(await run('window.__cascade.game.practice'), true, 'first song starts with practice');
step('the first song starts with the lesson');

const lesson = Date.now();
await until('(({ tiles, time }) => time === tiles[0].t)(window.__cascade.game)', 'first tile', 20_000);
await sleep(1500);
assert.equal(await run('window.__cascade.game.time === window.__cascade.game.tiles[0].t'), true, 'lesson waits');
await shot('1-lesson');
await touch(...await run('[(window.__cascade.game.tiles[0].lane + 0.5) * innerWidth / 4, innerHeight * 0.4]'));
assert.equal(await run('window.__cascade.game.hits'), 0, 'touch away from the tile does nothing');
const spot = await run('({ x: (window.__cascade.game.tiles[0].lane + 0.5) * innerWidth / 4, y: innerHeight * 0.8 })');
await touch(spot.x, spot.y);
assert.equal(await run('window.__cascade.game.hits'), 1, 'touch on first tile');
await run(BOT);
step('only a real touch on the tile counts');
await until('(({ time, tiles }) => time === tiles.find((t) => t.hold).t)(window.__cascade.game)', 'long tile', 30_000);
await longPress('1-lesson-hold');
await until(`!window.__cascade.game.practice && window.__cascade.state === 'playing'`, 'song after the lesson', 40_000);
assert.ok(Date.now() - lesson >= 10_000, 'lesson lasts 10 seconds');
step('the song follows a lesson of at least 10 seconds');

// Two real two-second presses on long tiles in the song itself.
for (let n = 0; n < 2; n++) {
  await until(`(({ time, tiles }) => { const t = tiles.filter((x) => x.hold)[${n}]; return t.t - time < 0.2; })(window.__cascade.game)`, 'long tile in the song', 30_000);
  await longPress(n ? null : '2-hold', n);
}
step('long tiles complete with a real two-second press and the song goes on');
await run('window.__botHolds = true');
await until('window.__cascade.game.hits >= 8', 'playing');
await shot('2-playing');
const fps = await run(`new Promise((done) => { let n = 0; const t0 = performance.now(); let prev = t0, worst = 0;
  const tick = (t) => { n++; worst = Math.max(worst, t - prev); prev = t; if (t - t0 < 3000) requestAnimationFrame(tick); else done({ fps: Math.round(n / (t - t0) * 1000), worst: Math.round(worst) }); };
  requestAnimationFrame(tick); })`);
const busy = async () => Object.fromEntries((await send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
await send('Performance.enable');
const m0 = await busy();
await sleep(3000);
const m1 = await busy();
const load = (m1.TaskDuration - m0.TaskDuration) / (m1.Timestamp - m0.Timestamp);
console.log(`info - ${fps.fps} frames per second, slowest frame ${fps.worst} ms, main thread ${Math.round(load * 100)}% busy`);
if (!android) assert.ok(load < 0.5, 'drawing is light enough');
if (android) adb('shell', 'input', 'keyevent', '4'); else await press('#pause');
await until(`window.__cascade.state === 'paused'`, 'pause', 5000);
const frozen = await run('window.__cascade.game.time');
await sleep(700);
assert.equal(await run('window.__cascade.game.time'), frozen);
await shot('3-paused');
step(`${android ? 'back button' : 'pause button'} freezes the game`);

await press('#resume');
await until(`window.__cascade.state === 'playing'`, 'resume', 20_000);
const hits = await run('window.__cascade.game.hits');
await until(`window.__cascade.game.hits >= ${hits + 4}`, 'playing after resume');
step('resume continues the song');

if (android) {
  adb('shell', 'input', 'keyevent', '3');
  await sleep(2500);
  adb('shell', 'am', 'start', '-n', 'com.melodycascade.game/.MainActivity');
  await until(`window.__cascade.state === 'paused'`, 'paused after leaving the app', 10_000);
  await press('#resume');
  await until(`window.__cascade.state === 'playing'`, 'resume after leaving', 20_000);
  step('leaving the app pauses the game');
} else {
  await until('window.__cascade.game.round === 1', 'round 2', 60_000);
  await sleep(700);
  await shot('2-round-2');
  await until(`window.__cascade.state === 'result'`, 'whole song', 180_000);
  assert.equal(await run('window.__cascade.game.over'), 'won');
  await shot('4-complete');
  step('whole song can be completed');
  await press('#again');
  await until('window.__cascade.game.hits >= 5', 'second game');
}

await run('clearInterval(window.__bot)');
if (!android) {
  // A real touch on an empty lane, then a new game that ends by missing a tile.
  await run(`window.__botHolds = true`);
  const empty = await run(`(() => { const { game } = window.__cascade; for (let l = 0; l < 4; l++) if (game.isEmpty(l, 0.9)) return { x: (l + 0.5) * innerWidth / 4, y: innerHeight * 0.9 }; })()`);
  await touch(empty.x, empty.y);
  assert.equal(await run('window.__cascade.game.reason'), 'empty', 'empty spot ends the game');
  await shot('5-empty-spot');
  await until(`window.__cascade.state === 'result'`, 'result after an empty spot', 5000);
  step('a real touch on an empty spot ends the game');
  await press('#again');
  await until(`window.__cascade.state === 'playing'`, 'third game', 5000);
}
await until(`window.__cascade.state === 'result'`, 'game over', 20_000);
assert.equal(await run('window.__cascade.game.over'), 'lost');
assert.ok(Number(await run(`localStorage.getItem('cascade.best.twinkle.normal')`)) > 0, 'best score saved');
await shot('5-game-over');
step('a missed tile ends the game and the best score is saved');

await press('#home');
await until(`window.__cascade.state === 'menu'`, 'back to song list', 5000);
assert.deepEqual(errors, []);
step('no script errors');
process.exit(0);
