// Pure game rules: no DOM and no audio, so it can be tested on its own.
export const LANES = 4;
export const ROUNDS = 3;
export const EARLY = 0.35;
export const LATE = 0.28;
export const LEVELS = {
  easy: { speed: 0.75, approach: 2.0 },
  normal: { speed: 1, approach: 1.6 },
  hard: { speed: 1.3, approach: 1.25 },
};
const LEAD_IN = 2;
const NAMES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export function midi(name) {
  const m = /^([A-G])(#?)(\d)$/.exec(name);
  if (!m) throw new Error(`Bad note: ${name}`);
  return 12 * (Number(m[3]) + 1) + NAMES[m[1]] + (m[2] ? 1 : 0);
}

export function parse(track) {
  let at = 0;
  const notes = [];
  for (const token of track.trim().split(/\s+/)) {
    const [name, len] = token.split(':');
    const units = len === undefined ? 1 : Number(len);
    if (!(units > 0)) throw new Error(`Bad length: ${token}`);
    if (name !== '-') notes.push({ at, units, pitch: midi(name) });
    at += units;
  }
  return { notes, length: at };
}

// Tiles follow the tune up and down; two tiles in a row never share a lane.
function nextLane(lane, step) {
  let next = lane + (step >= 0 ? 1 : -1) * (Math.abs(step) > 4 ? 2 : 1);
  if (next < 0 || next >= LANES) next = lane + (step >= 0 ? -1 : 1);
  return next;
}

export function buildChart(song, level) {
  const { speed, approach } = LEVELS[level];
  const melody = parse(song.melody);
  const bass = parse(song.bass);
  const tiles = [];
  const backing = [];
  let start = LEAD_IN;
  let lane = 1;
  let prev = null;
  for (let round = 0; round < ROUNDS; round++) {
    const unit = song.unit / (speed * (1 + 0.15 * round));
    for (const n of melody.notes) {
      if (prev !== null) lane = nextLane(lane, n.pitch - prev);
      prev = n.pitch;
      tiles.push({
        t: start + n.at * unit, lane, pitch: n.pitch, round,
        hold: n.units >= song.hold ? n.units * unit * 0.75 : 0,
        state: 'wait', // wait | holding | done | missed
      });
    }
    for (const n of bass.notes) backing.push({ t: start + n.at * unit, pitch: n.pitch });
    start += (Math.max(melody.length, bass.length) + 2) * unit;
  }
  return { tiles, backing, approach };
}

export class Game {
  constructor(chart, on = {}) {
    Object.assign(this, chart);
    this.on = on;
    this.time = 0;
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.hits = 0;
    this.first = 0; // tiles before this index are finished
    this.nextBacking = 0;
    this.over = null; // null | 'lost' | 'won'
  }

  get round() {
    return this.tiles[Math.min(this.first, this.tiles.length - 1)].round;
  }

  update(dt) {
    if (this.over) return;
    this.time += dt;
    while (this.nextBacking < this.backing.length && this.backing[this.nextBacking].t <= this.time) {
      const note = this.backing[this.nextBacking++];
      this.on.backing?.(note);
    }
    for (let i = this.first; i < this.tiles.length; i++) {
      const tile = this.tiles[i];
      if (tile.t > this.time) break;
      if (tile.state === 'holding' && this.time >= tile.t + tile.hold) {
        tile.state = 'done';
        this.score += 50;
        this.on.held?.(tile);
      } else if (tile.state === 'wait' && this.time > tile.t + LATE) {
        tile.state = 'missed';
        this.finish('lost', tile);
        return;
      }
    }
    while (this.first < this.tiles.length && this.tiles[this.first].state === 'done') this.first++;
    if (this.first === this.tiles.length) this.finish('won');
  }

  tap(lane) {
    if (this.over) return null;
    for (let i = this.first; i < this.tiles.length; i++) {
      const tile = this.tiles[i];
      if (tile.t - this.time > EARLY) break;
      if (tile.lane !== lane || tile.state !== 'wait') continue;
      const off = Math.abs(tile.t - this.time);
      const [grade, points] = off <= 0.08 ? ['PERFECT', 100] : off <= 0.17 ? ['GREAT', 70] : ['GOOD', 40];
      this.combo++;
      this.hits++;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      this.score += points + Math.min(this.combo, 50);
      tile.state = tile.hold ? 'holding' : 'done';
      this.on.hit?.(tile, grade);
      return tile;
    }
    this.combo = 0; // tapping an empty lane only breaks the combo
    return null;
  }

  // Letting go early keeps the hit but gives no hold bonus.
  release(tile) {
    if (tile?.state === 'holding') tile.state = 'done';
  }

  finish(result, tile) {
    this.over = result;
    this.on.over?.(result, tile);
  }
}
