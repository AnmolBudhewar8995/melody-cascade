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
  throw new Error(`${what}: not reached, state is ${await run('window.__surtap?.state')}`);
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
  const fire = (type, target, pointerId, lane) => target.dispatchEvent(new PointerEvent(type,
    { pointerId, bubbles: true, cancelable: true, clientX: (lane + 0.5) * canvas.clientWidth / 4, clientY: canvas.clientHeight * 0.8 }));
  window.__bot = setInterval(() => {
    const { game, state } = window.__surtap;
    if (state !== 'playing') return;
    for (const [tile, pid] of down) if (tile.state !== 'holding') { fire('pointerup', window, pid, tile.lane); down.delete(tile); }
    for (let i = game.first; i < game.tiles.length; i++) {
      const tile = game.tiles[i];
      if (tile.t - game.time > 0.03) break;
      if (tile.state === 'wait') { fire('pointerdown', canvas, ++next, tile.lane); down.set(tile, next); }
    }
  }, 8);
})()`;

await until(`window.__surtap?.state === 'menu'`, 'song list');
await sleep(1000);
await shot('1-menu');
step('song list opens');

await press('[data-level=normal]');
await until(`document.querySelector('[data-level=normal]').getAttribute('aria-pressed') === 'true'`, 'level change', 5000);
await press('[data-song=twinkle]');
await until(`window.__surtap.state === 'playing'`, 'game start', 5000);
step('a touch starts a song');

await until('(({ tiles, time }) => tiles[0].t - time < 0.2)(window.__surtap.game)', 'first tile', 20_000);
const spot = await run('({ x: (window.__surtap.game.tiles[0].lane + 0.5) * innerWidth / 4, y: innerHeight * 0.8 })');
await touch(spot.x, spot.y);
assert.equal(await run('window.__surtap.game.hits'), 1, 'touch on first tile');
await run(BOT);
step('a real touch hits a tile');

await until('window.__surtap.game.hits >= 8', 'playing');
await shot('2-playing');
if (android) adb('shell', 'input', 'keyevent', '4'); else await press('#pause');
await until(`window.__surtap.state === 'paused'`, 'pause', 5000);
const frozen = await run('window.__surtap.game.time');
await sleep(700);
assert.equal(await run('window.__surtap.game.time'), frozen);
await shot('3-paused');
step(`${android ? 'back button' : 'pause button'} freezes the game`);

await press('#resume');
await until(`window.__surtap.state === 'playing'`, 'resume', 20_000);
const hits = await run('window.__surtap.game.hits');
await until(`window.__surtap.game.hits >= ${hits + 4}`, 'playing after resume');
step('resume continues the song');

if (android) {
  adb('shell', 'input', 'keyevent', '3');
  await sleep(2500);
  adb('shell', 'am', 'start', '-n', 'com.surtap.game/.MainActivity');
  await until(`window.__surtap.state === 'paused'`, 'paused after leaving the app', 10_000);
  await press('#resume');
  await until(`window.__surtap.state === 'playing'`, 'resume after leaving', 20_000);
  step('leaving the app pauses the game');
} else {
  await until(`window.__surtap.state === 'result'`, 'whole song', 180_000);
  assert.equal(await run('window.__surtap.game.over'), 'won');
  await shot('4-complete');
  step('whole song can be completed');
  await press('#again');
  await until('window.__surtap.game.hits >= 5', 'second game');
}

await run('clearInterval(window.__bot)');
await until(`window.__surtap.state === 'result'`, 'game over', 20_000);
assert.equal(await run('window.__surtap.game.over'), 'lost');
assert.ok(Number(await run(`localStorage.getItem('surtap.best.twinkle.normal')`)) > 0, 'best score saved');
await shot('5-game-over');
step('a missed tile ends the game and the best score is saved');

await press('#home');
await until(`window.__surtap.state === 'menu'`, 'back to song list', 5000);
assert.deepEqual(errors, []);
step('no script errors');
process.exit(0);
