'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { reach } = require('../game/tiles');
const {
  createMatch,
  sendWarning,
  sendMove,
  timeoutPhase,
  continueAfterResult,
  requestRematch,
} = require('../game/engine');

function matchWithPicks(indexes) {
  let i = 0;
  return createMatch({
    rng: () => {
      const value = indexes[i] == null ? 0 : indexes[i];
      i += 1;
      return value;
    },
    now: (() => {
      let t = 1_000_000;
      return () => t;
    })(),
  });
}

function playTurn(match, warning0, warning1, move0, move1) {
  assert.equal(sendWarning(match, 0, warning0).ok, true);
  assert.equal(sendWarning(match, 1, warning1).ok, true);
  assert.equal(sendMove(match, 0, move0).ok, true);
  assert.equal(sendMove(match, 1, move1).ok, true);
}

describe('rules', () => {
  it('starts each round on a full board at A1 and E5', () => {
    const match = matchWithPicks([0, 0]);
    assert.equal(match.players[0].tile, 'A1');
    assert.equal(match.players[1].tile, 'E5');
    assert.equal(match.sunk.size, 0);
    assert.equal(match.phase, 'warning');
  });

  it('reach includes the current tile and unsunk neighbors, including diagonals', () => {
    assert.deepEqual(reach('A1', new Set()), ['A1', 'B1', 'A2', 'B2']);
    assert.deepEqual(reach('C3', new Set()), [
      'B2',
      'C2',
      'D2',
      'B3',
      'C3',
      'D3',
      'B4',
      'C4',
      'D4',
    ]);
    assert.deepEqual(reach('A1', new Set(['B1'])), ['A1', 'A2', 'B2']);
  });

  it('picks one threat from each player reach and allows the same tile', () => {
    const match = matchWithPicks([0, 0]);
    assert.equal(match.threats[0], 'A1');
    assert.equal(match.threats[1], 'D4');

    match.players[0].tile = 'C3';
    match.players[1].tile = 'C3';
    match.rng = () => 4;
    const { createMatch: create } = require('../game/engine');
    const shared = create({
      rng: () => 4,
    });
    shared.players[0].tile = 'C3';
    shared.players[1].tile = 'C3';
    shared.threats = [
      reach('C3', shared.sunk)[4],
      reach('C3', shared.sunk)[4],
    ];
    assert.equal(shared.threats[0], shared.threats[1]);
    assert.equal(shared.threats[0], 'C3');
  });

  it('rejects warnings outside the opponent reach and hides them until both are sent', () => {
    const match = matchWithPicks([0, 0]);
    const bad = sendWarning(match, 0, 'A1');
    assert.equal(bad.ok, false);
    assert.equal(sendWarning(match, 0, 'D4').ok, true);
    assert.equal(match.phase, 'warning');
    assert.equal(match.players[0].warning, 'D4');
    assert.equal(match.players[1].warningSent, false);
    assert.equal(sendWarning(match, 1, 'B2').ok, true);
    assert.equal(match.phase, 'move');
  });

  it('lets players stay, move within reach, or share a tile', () => {
    const match = matchWithPicks([1, 1]);
    sendWarning(match, 0, 'E4');
    sendWarning(match, 1, 'B1');
    assert.equal(sendMove(match, 0, 'E5').ok, false);
    assert.equal(sendMove(match, 0, 'B2').ok, true);
    assert.equal(match.players[0].tile, 'A1');
    assert.equal(sendMove(match, 1, 'D4').ok, true);
    assert.equal(match.players[0].tile, 'B2');
    assert.equal(match.players[1].tile, 'D4');

    const shared = matchWithPicks([1, 1, 0, 0]);
    playTurn(shared, 'E4', 'B1', 'B2', 'D4');
    playTurn(shared, shared.players[1].tile, shared.players[0].tile, 'C3', 'C3');
    assert.equal(shared.lastReveal.moves[0], 'C3');
    assert.equal(shared.lastReveal.moves[1], 'C3');
  });

  it('sinks chosen tiles after both moves and marks warnings true or lies', () => {
    const match = matchWithPicks([0, 0]);
    playTurn(match, 'D4', 'B1', 'B2', 'E5');
    assert.deepEqual(match.lastReveal.threats, ['A1', 'D4']);
    assert.equal(match.lastReveal.warningResults[0], 'truth');
    assert.equal(match.lastReveal.warningResults[1], 'lie');
    assert.equal(match.sunk.has('A1'), true);
    assert.equal(match.sunk.has('D4'), true);
    assert.equal(match.players[0].tile, 'B2');
    assert.equal(match.players[0].out, false);
  });

  it('eliminates a player standing on a sinking tile and awards the round', () => {
    const match = matchWithPicks([0, 0]);
    playTurn(match, 'D4', 'A1', 'A1', 'E5');
    assert.equal(match.lastReveal.out[0], true);
    assert.equal(match.lastReveal.out[1], false);
    assert.equal(match.scores[1], 1);
    assert.equal(match.phase, 'roundResult');
    assert.equal(match.round, 1);
    assert.equal(match.players[0].tile, 'A1');
    assert.equal(match.sunk.has('A1'), true);
    assert.equal(continueAfterResult(match).ok, true);
    assert.equal(match.phase, 'warning');
    assert.equal(match.round, 2);
    assert.equal(match.players[0].tile, 'A1');
    assert.equal(match.players[1].tile, 'E5');
    assert.equal(match.sunk.size, 0);
  });

  it('replays the round if both players sink', () => {
    const match = matchWithPicks([0, 3, 0, 0]);
    playTurn(match, 'E5', 'A1', 'A1', 'E5');
    assert.equal(match.lastReveal.replay, true);
    assert.deepEqual(match.scores, [0, 0]);
    assert.equal(match.phase, 'roundResult');
    assert.equal(match.round, 1);
    assert.equal(continueAfterResult(match).ok, true);
    assert.equal(match.players[0].tile, 'A1');
    assert.equal(match.sunk.size, 0);
  });

  it('ends the match at 2 round wins and starts a rematch when both agree', () => {
    const match = matchWithPicks([0, 0, 0, 0, 0, 0]);
    playTurn(match, 'D4', 'A1', 'A1', 'E5');
    assert.equal(match.phase, 'roundResult');
    continueAfterResult(match);
    playTurn(match, 'D4', 'A1', 'A1', 'E5');
    assert.equal(match.scores[1], 2);
    assert.equal(match.phase, 'matchOver');
    assert.equal(match.matchWinner, 1);
    assert.equal(requestRematch(match, 0).ok, true);
    assert.equal(match.phase, 'matchOver');
    assert.equal(requestRematch(match, 1).ok, true);
    assert.equal(match.phase, 'warning');
    assert.deepEqual(match.scores, [0, 0]);
    assert.equal(match.round, 1);
  });

  it('treats a warning timeout as no warning and a move timeout as staying put', () => {
    const match = matchWithPicks([0, 0]);
    timeoutPhase(match);
    assert.equal(match.phase, 'move');
    assert.equal(match.players[0].warning, null);
    assert.equal(match.players[1].warning, null);
    timeoutPhase(match);
    assert.equal(match.lastReveal.warnings[0], null);
    assert.equal(match.lastReveal.warningResults[0], 'none');
    assert.equal(match.lastReveal.moves[0], 'A1');
    assert.equal(match.lastReveal.moves[1], 'E5');
    assert.equal(match.lastReveal.out[0], true);
  });
});
