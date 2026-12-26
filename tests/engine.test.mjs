import test from 'node:test';
import assert from 'node:assert/strict';
import { SONGS } from '../www/songs.js';
import { Game, LANES, LATE, LEVELS, ROUNDS, buildChart, midi, parse } from '../www/engine.js';

const chart = () => buildChart(SONGS[0], 'normal');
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
          if (tile.state === 'wait') assert.equal(game.tap(tile.lane), tile);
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
  assert.ok(game.time >= game.tiles[0].t + LATE);
});

test('tapping an empty lane breaks the combo only', () => {
  const game = new Game(chart());
  runTo(game, game.tiles[0].t);
  game.tap(game.tiles[0].lane);
  assert.equal(game.combo, 1);
  assert.equal(game.tap((game.tiles[0].lane + 2) % LANES), null);
  assert.equal(game.combo, 0);
  assert.equal(game.over, null);
});

test('a full hold earns a bonus, an early release does not', () => {
  const play = (letGo) => {
    const game = new Game(chart());
    const i = game.tiles.findIndex((t) => t.hold);
    for (let n = 0; n <= i; n++) { runTo(game, game.tiles[n].t); game.tap(game.tiles[n].lane); }
    if (letGo) game.release(game.tiles[i]);
    const before = game.score;
    runTo(game, game.tiles[i].t + game.tiles[i].hold + 0.05);
    return game.score - before;
  };
  assert.equal(play(false), 50);
  assert.equal(play(true), 0);
});

test('later rounds are faster', () => {
  const { tiles } = chart();
  const gap = (round) => { const r = tiles.filter((t) => t.round === round); return r[1].t - r[0].t; };
  assert.ok(gap(0) > gap(1) && gap(1) > gap(2));
});
