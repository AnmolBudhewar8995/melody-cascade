// Pure game rules: no DOM and no audio, so it can be tested on its own.
export const LANES = 4;
export const ROUND_SPEED = [1, 1.25, 1.55]; // both the tune and the falling tiles
export const ROUNDS = ROUND_SPEED.length;
export const EARLY = 0.35;
// Heights are fractions of the screen, measured from the top.
export const STRIKE = 0.8;
export const TILE = 0.13;
const TOUCH_MARGIN = 0.04;
export const MAX_HOLD = 2; // no long tile needs more than this many seconds
const HOLD_BONUS = 50;
const CATCH = 0.6; // a finger may land this long before a long tile reaches it
export const LEVELS = {
  easy: { speed: 0.75, approach: 2.0 },
  normal: { speed: 1, approach: 1.6 },
  hard: { speed: 1.2, approach: 1.25 },
};
const LEAD_IN = 2;
const ROUND_BREAK = 1.5;
const DOUBLE_TAP = 0.25;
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
    const unit = song.unit / (speed * ROUND_SPEED[round]);
    for (const n of melody.notes) {
      if (prev !== null) lane = nextLane(lane, n.pitch - prev);
      prev = n.pitch;
      tiles.push({
        t: start + n.at * unit, speed: (STRIKE / approach) * ROUND_SPEED[round], lane, pitch: n.pitch, round,
        hold: n.units >= song.hold ? n.units * unit * 0.75 : 0,
        state: 'wait', // wait | holding | done | missed
      });
    }
    for (const n of bass.notes) backing.push({ t: start + n.at * unit, pitch: n.pitch });
    start += (Math.max(melody.length, bass.length) + 2) * unit + ROUND_BREAK;
  }
  return { tiles, backing };
}

// A short lesson: the song waits at each tile until the player gets it right.
export function buildPractice() {
  const tile = (t, lane, pitch, hold = 0) => ({ t, speed: STRIKE / 2.4, lane, pitch, hold, round: 0, state: 'wait' });
  return {
    practice: true, minTime: 11, backing: [],
    tiles: [
      tile(2.6, 1, 72), tile(3.6, 2, 74), tile(4.6, 0, 76), tile(5.6, 3, 77),
      tile(6.8, 1, 79, 1.6), tile(9.4, 2, 77), tile(10.2, 0, 72),
    ],
  };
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
    this.played = new Array(LANES).fill(-Infinity); // last time each lane was played
    this.first = 0; // tiles before this index are finished
    this.nextBacking = 0;
    this.over = null; // null | 'lost' | 'won'
  }

  get round() {
    return this.tiles[Math.min(this.first, this.tiles.length - 1)].round;
  }

  // A tile is missed once it has left the bottom of the screen. A long tile can
  // still be caught for as long as its tail is showing.
  deadline(tile) { return tile.t + tile.hold + (1 - STRIKE) / tile.speed; }

  // Where a tile is now: "bottom" is its front edge.
  place(tile) {
    const bottom = STRIKE + (this.time - tile.t) * tile.speed + TILE / 2;
    return { top: bottom - TILE - tile.hold * tile.speed, bottom };
  }

  nextTile() {
    for (let i = this.first; i < this.tiles.length; i++) {
      if (this.tiles[i].state === 'wait') return this.tiles[i];
    }
    return null;
  }

  update(dt) {
    if (this.over) return;
    const before = this.round;
    this.time += dt;
    if (this.practice) this.time = Math.min(this.time, this.nextTile()?.t ?? Infinity);
    while (this.nextBacking < this.backing.length && this.backing[this.nextBacking].t <= this.time) {
      const note = this.backing[this.nextBacking++];
      this.on.backing?.(note);
    }
    for (let i = this.first; i < this.tiles.length; i++) {
      const tile = this.tiles[i];
      if (tile.t > this.time && tile.state === 'wait') break;
      if (tile.state === 'holding' && this.time >= tile.end) this.release(tile);
      else if (tile.state === 'wait' && this.time > this.deadline(tile)) {
        tile.state = 'missed';
        this.finish('lost', tile);
        return;
      }
    }
    while (this.first < this.tiles.length && this.tiles[this.first].state === 'done') this.first++;
    if (this.round !== before) this.on.round?.(this.round);
    if (this.first === this.tiles.length && this.time >= (this.minTime ?? 0)) this.finish('won');
  }

  // The finger has to land on the tile itself (y is a fraction of the screen).
  tap(lane, y, quiet = false) {
    if (this.over) return null;
    const next = this.nextTile();
    for (let i = this.first; i < this.tiles.length; i++) {
      const tile = this.tiles[i];
      if (tile.state !== 'wait') continue;
      // Tiles are played in order, with some slack for two quick fingers.
      if (tile !== next && tile.t - this.time > EARLY) break;
      if (tile.lane !== lane) continue;
      const { top, bottom } = this.place(tile);
      if (y < top - TOUCH_MARGIN || y > bottom + TOUCH_MARGIN) continue;
      const off = Math.abs(tile.t - this.time);
      const [grade, points] = off <= 0.08 ? ['PERFECT', 100] : off <= 0.17 ? ['GREAT', 70] : ['GOOD', 40];
      this.combo++;
      this.hits++;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      this.score += points + Math.min(this.combo, 50);
      tile.state = tile.hold ? 'holding' : 'done';
      if (tile.hold) {
        // Full after the tile's own length, or when its tail passes the line.
        tile.pressed = this.time;
        tile.end = Math.min(this.time + Math.min(tile.hold, MAX_HOLD),
          Math.max(tile.t + tile.hold, this.time + 0.2));
      }
      this.played[lane] = this.time;
      this.on.hit?.(tile, grade);
      return tile;
    }
    if (!quiet && this.isEmpty(lane, y)) {
      this.combo = 0;
      this.on.empty?.(lane, y);
      if (!this.practice) this.finish('lost', null, 'empty');
    }
    return null;
  }

  // Touching an empty spot ends the game. Not counted as empty: any visible
  // tile, a long tile about to reach the finger, a double tap on the tile just
  // played, and anything before the first tile of the song.
  isEmpty(lane, y) {
    if (!this.hits) return false;
    if (this.time - this.played[lane] < DOUBLE_TAP) return false;
    for (let i = this.first; i < this.tiles.length; i++) {
      const tile = this.tiles[i];
      const { top, bottom } = this.place(tile);
      if (bottom < 0) break;
      if (tile.lane !== lane || tile.state === 'done') continue;
      const ahead = tile.hold && tile.state === 'wait' ? CATCH * tile.speed : 0;
      if (y >= top - TOUCH_MARGIN && y <= bottom + TOUCH_MARGIN + ahead) return false;
    }
    return true;
  }

  // How much of a long tile has been held, from 0 to 1.
  progress(tile) {
    return Math.min(1, Math.max(0, (this.time - tile.pressed) / (tile.end - tile.pressed)));
  }

  // Letting go never ends the game: the bonus grows with the time held.
  release(tile) {
    if (this.over || tile?.state !== 'holding') return;
    const part = this.progress(tile);
    tile.state = 'done';
    this.played[tile.lane] = this.time;
    this.score += Math.round(HOLD_BONUS * part);
    this.on.held?.(tile, part);
  }

  // A finger that landed just before a long tile, and stayed, picks it up.
  catchLong(lane, y, landed) {
    const tile = this.nextTile();
    if (!tile?.hold || tile.lane !== lane || this.time - landed > CATCH) return null;
    return this.tap(lane, y, true);
  }

  finish(result, tile, reason = 'missed') {
    this.over = result;
    this.reason = reason;
    this.on.over?.(result, tile);
  }
}
