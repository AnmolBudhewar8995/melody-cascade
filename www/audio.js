// Small synthesised piano, so the app ships no recordings.
// Each note is computed once and then replayed, which keeps slower phones smooth.
const RATE = 24000;
const SECONDS = 1.8;
const PARTIALS = [[1, 0.62, 2.6], [2, 0.24, 3.6], [3, 0.1, 5], [4, 0.04, 7]]; // multiple, level, decay
const notes = new Map();
let ctx, queue = [], timer = 0;

export function unlock() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  if (!ctx) ctx = new AC({ latencyHint: 'interactive' });
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
}

export function suspend() {
  if (ctx?.state === 'running') ctx.suspend().catch(() => {});
}

function render(pitch) {
  const buffer = ctx.createBuffer(1, RATE * SECONDS, RATE);
  const data = buffer.getChannelData(0);
  const step = (2 * Math.PI * 440 * 2 ** ((pitch - 69) / 12)) / RATE;
  for (const [mult, level, decay] of PARTIALS) {
    const fade = Math.exp(-decay / RATE);
    let amp = level;
    for (let i = 0; i < data.length; i++) {
      data[i] += amp * Math.sin(step * mult * i);
      amp *= fade;
    }
  }
  const attack = RATE * 0.004;
  const release = RATE * 0.1;
  for (let i = 0; i < attack; i++) data[i] *= i / attack;
  for (let i = 0; i < release; i++) data[data.length - 1 - i] *= i / release;
  notes.set(pitch, buffer);
  return buffer;
}

function work() {
  timer = 0;
  const pitch = queue.shift();
  if (pitch === undefined) return;
  if (!notes.has(pitch)) render(pitch);
  timer = setTimeout(work, 25);
}

// Computes the notes of a song one by one before they are needed.
export function prepare(pitches) {
  if (!ctx) return;
  queue = [...new Set([...pitches, 40])].filter((p) => !notes.has(p));
  if (!timer) timer = setTimeout(work, 25);
}

export function play(pitch, volume = 0.4) {
  if (!ctx) return;
  const source = ctx.createBufferSource();
  const gain = ctx.createGain();
  source.buffer = notes.get(pitch) || render(pitch);
  gain.gain.value = volume;
  source.connect(gain).connect(ctx.destination);
  source.onended = () => gain.disconnect();
  source.start();
}
