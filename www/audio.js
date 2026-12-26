// Small synthesised piano, so the app ships no recordings.
let ctx, out;

export function unlock() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  if (!ctx) {
    ctx = new AC({ latencyHint: 'interactive' });
    out = ctx.createDynamicsCompressor();
    out.connect(ctx.destination);
  }
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
}

export function suspend() {
  if (ctx?.state === 'running') ctx.suspend().catch(() => {});
}

export function play(pitch, { volume = 0.35, length = 1.1 } = {}) {
  if (!ctx) return;
  const now = ctx.currentTime;
  const freq = 440 * 2 ** ((pitch - 69) / 12);
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, now);
  env.gain.exponentialRampToValueAtTime(volume, now + 0.005);
  env.gain.exponentialRampToValueAtTime(volume * 0.35, now + 0.18);
  env.gain.exponentialRampToValueAtTime(0.0001, now + length);
  env.connect(out);
  [[1, 0.7, 'triangle'], [2, 0.22, 'sine'], [3, 0.1, 'sine'], [4, 0.05, 'sine']].forEach(([mult, level, type], i, all) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq * mult;
    gain.gain.value = level;
    osc.connect(gain).connect(env);
    osc.start(now);
    osc.stop(now + length + 0.02);
    if (i === all.length - 1) osc.onended = () => env.disconnect();
  });
}
