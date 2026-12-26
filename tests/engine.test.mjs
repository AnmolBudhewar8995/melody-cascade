import test from 'node:test';
import assert from 'node:assert/strict';
import { SONGS } from '../www/songs.js';
import { Game, LANES, LEVELS, ROUNDS, TILE, buildChart, buildPractice, midi, parse } from '../www/engine.js';

const chart = () => buildChart(SONGS[0], 'normal');
const touch = (game, tile) => game.tap(tile.lane, game.place(tile).bottom - TILE / 2);
function runTo(game, time) { while (!game.over && game.time < time) game.update(1 / 60); }

test('note names map to MIDI', () => {
  assert.equal(midi('A4'), 69);
  assert.equal(midi('C4'), 60);
  assert.equal(midi('D#5'), 75);
  assert.throws(() => midi('H2'));
});

for (const song of SONGS) {
  test(`${song.title}: melody and bass have equal length`, () => {
    assert.equal(parse(song.melody).length, parse(song.bass).length);
  });
  for (const level of Object.keys(LEVELS)) {
    test(`${song.title} ${level}: playable from start to finish`, () => {
      const c = buildChart(song, level);
      c.tiles.forEach((tile, i) => {
        assert.ok(tile.lane >= 0 && tile.lane < LANES);
        const next = c.tiles[i + 1];
        if (!next) return;
        assert.notEqual(tile.lane, next.lane);
        assert.ok(tile.t + tile.hold < next.t);
      });
      const game = new Game(c);
      while (!game.over) {
        game.update(1 / 60);
        for (const tile of game.tiles) {
          if (tile.t > game.time) break;
          if (tile.state === 'wait') assert.equal(touch(game, tile), tile);
        }
      }
      assert.equal(game.over, 'won');
      assert.equal(game.hits, c.tiles.length);
      assert.equal(game.maxCombo, c.tiles.length);
      assert.equal(game.nextBacking, c.backing.length);
      assert.equal(game.round, ROUNDS - 1);
    });
  }
}

test('a missed tile ends the game', () => {
  const game = new Game(chart());
  runTo(game, 60);
  assert.equal(game.over, 'lost');
  assert.ok(game.time >= game.deadline(game.tiles[0]));
});

test('touching an empty spot ends the game', () => {
  const game = new Game(chart());
  const [tile] = game.tiles;
  runTo(game, tile.t - 1);
  assert.equal(game.tap((tile.lane + 2) % LANES, 0.8), null);
  assert.equal(game.over, null, 'nothing counts before the first tile');
  runTo(game, tile.t);
  touch(game, tile);
  game.tap(tile.lane, 0.8);
  assert.equal(game.over, null, 'a double tap is forgiven');
  game.tap((tile.lane + 2) % LANES, 0.95);
  assert.equal(game.over, 'lost');
  assert.equal(game.reason, 'empty');
});

test('touching a visible tile too soon is not an empty spot', () => {
  const game = new Game(chart());
  runTo(game, game.tiles[0].t);
  touch(game, game.tiles[0]);
  assert.equal(touch(game, game.tiles[2]), null);
  assert.equal(game.over, null);
});

test('the finger has to be on the tile, not just in its lane', () => {
  const game = new Game(chart());
  const tile = game.tiles[0];
  runTo(game, tile.t - 0.8);
  const { top, bottom } = game.place(tile);
  assert.equal(game.tap(tile.lane, bottom + 0.1), null);
  assert.equal(game.tap(tile.lane, top - 0.1), null);
  assert.equal(tile.state, 'wait');
  assert.equal(touch(game, tile), tile);
});

test('a later tile cannot be taken far ahead of the next one', () => {
  const game = new Game(chart());
  runTo(game, game.tiles[0].t - 0.1);
  assert.equal(touch(game, game.tiles[1]), null);
});

function holdFirstLong() {
  const game = new Game(chart());
  const i = game.tiles.findIndex((t) => t.hold);
  for (let n = 0; n <= i; n++) { runTo(game, game.tiles[n].t); touch(game, game.tiles[n]); }
  return { game, tile: game.tiles[i], before: game.score };
}

test('a long tile held to the end earns the full bonus', () => {
  const { game, tile, before } = holdFirstLong();
  runTo(game, tile.end + 0.05);
  assert.equal(tile.state, 'done');
  assert.equal(game.score - before, 50);
});

test('letting go early earns less but never ends the game', () => {
  const { game, tile, before } = holdFirstLong();
  runTo(game, tile.pressed + tile.hold * 0.4);
  game.release(tile);
  assert.equal(tile.state, 'done');
  assert.equal(game.over, null);
  assert.ok(game.score > before && game.score - before < 50);
});

for (const song of SONGS) {
  test(`${song.title}: two seconds always completes a long tile`, () => {
    for (const level of Object.keys(LEVELS)) {
      const c = buildChart(song, level);
      const long = c.tiles.find((t) => t.hold);
      for (const offset of [-0.9, -0.3, 0, 0.3, long.hold]) {
        const tile = { ...long };
        const game = new Game({ ...c, backing: [], tiles: [tile] });
        runTo(game, tile.t + offset);
        const { top, bottom } = game.place(tile);
        assert.equal(game.tap(tile.lane, Math.min(0.99, (top + bottom) / 2)), tile, `${level} ${offset}`);
        for (let i = 0; i < 122; i++) game.update(1 / 60);
        assert.equal(tile.state, 'done');
        assert.equal(game.over, 'won');
      }
    }
  });
}

test('a finger resting just ahead of a long tile picks it up', () => {
  const { tiles } = chart();
  const tile = { ...tiles.find((t) => t.hold) };
  const game = new Game({ ...chart(), backing: [], tiles: [tile] });
  runTo(game, tile.t - 0.5);
  const landed = game.time;
  assert.equal(game.tap(tile.lane, 0.85), null);
  let caught = null;
  while (!caught && game.time < tile.t + 0.2) { game.update(1 / 60); caught = game.catchLong(tile.lane, 0.85, landed); }
  assert.equal(caught, tile);
});

test('an empty touch in practice does not end it', () => {
  const game = new Game(buildPractice());
  runTo(game, 2.6);
  for (let i = 0; i < 300; i++) game.update(1 / 60);
  touch(game, game.tiles[0]);
  for (let i = 0; i < 30; i++) game.update(1 / 60);
  game.tap(3, 0.95);
  assert.equal(game.over, null);
});

test('practice waits for the player and lasts at least 10 seconds', () => {
  const game = new Game(buildPractice());
  for (let i = 0; i < 1200; i++) game.update(1 / 60);
  assert.equal(game.over, null);
  assert.equal(game.time, game.tiles[0].t);
  for (let i = 0; i < 3000 && !game.over; i++) {
    game.update(1 / 60);
    const next = game.nextTile();
    if (next && game.time >= next.t) touch(game, next);
  }
  assert.equal(game.over, 'won');
  assert.ok(game.time >= 10);
});

test('each round is clearly faster, in the tune and on the screen', () => {
  const { tiles } = chart();
  const first = (round) => tiles.filter((t) => t.round === round);
  const gap = (round) => first(round)[1].t - first(round)[0].t;
  for (const round of [1, 2]) {
    assert.ok(gap(round - 1) / gap(round) > 1.2);
    assert.ok(first(round)[0].speed / first(round - 1)[0].speed > 1.2);
  }
});
