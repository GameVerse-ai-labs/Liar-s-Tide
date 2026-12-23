'use strict';

const {
  START_TILES,
  WARNING_MS,
  MOVE_MS,
  RESULT_MS,
  WINS_NEEDED,
  reach,
  isTile,
} = require('./tiles');

function defaultRng(max) {
  return Math.floor(Math.random() * max);
}

function fail(error) {
  return { ok: false, error };
}

function ok() {
  return { ok: true };
}

function otherSeat(seat) {
  return seat === 0 ? 1 : 0;
}

function cloneSunk(sunk) {
  return new Set(sunk);
}

function resetRoundBoard(match) {
  match.sunk = new Set();
  match.turn = 1;
  match.players.forEach((player, seat) => {
    player.tile = START_TILES[seat];
    player.out = false;
    player.warning = undefined;
    player.warningSent = false;
    player.move = undefined;
    player.moveSent = false;
  });
}

function pickThreat(match, seat) {
  const options = reach(match.players[seat].tile, match.sunk);
  if (options.length === 0) {
    return match.players[seat].tile;
  }
  return options[match.rng(options.length)];
}

function startTurn(match) {
  match.phase = 'warning';
  match.roundWinner = null;
  match.players.forEach((player) => {
    player.warning = undefined;
    player.warningSent = false;
    player.move = undefined;
    player.moveSent = false;
  });
  match.threats = [pickThreat(match, 0), pickThreat(match, 1)];
  match.deadline = match.now() + match.warningMs;
}

function startRound(match) {
  resetRoundBoard(match);
  startTurn(match);
}

function beginMovePhase(match) {
  match.phase = 'move';
  match.deadline = match.now() + match.moveMs;
}

function warningResult(warning, threat) {
  if (warning == null) {
    return 'none';
  }
  return warning === threat ? 'truth' : 'lie';
}

function resolveTurn(match) {
  match.players.forEach((player) => {
    player.tile = player.move;
  });

  const sinking = [...new Set(match.threats)];
  sinking.forEach((tile) => match.sunk.add(tile));

  match.players.forEach((player) => {
    player.out = match.sunk.has(player.tile) && sinking.includes(player.tile);
  });

  const out = match.players.map((player) => player.out);
  const bothOut = out[0] && out[1];
  const oneOut = out[0] !== out[1];

  const reveal = {
    moves: match.players.map((player) => player.tile),
    threats: match.threats.slice(),
    warnings: match.players.map((player) =>
      player.warningSent ? player.warning : null
    ),
    warningResults: [
      warningResult(
        match.players[0].warningSent ? match.players[0].warning : null,
        match.threats[1]
      ),
      warningResult(
        match.players[1].warningSent ? match.players[1].warning : null,
        match.threats[0]
      ),
    ],
    sunkNow: sinking,
    out,
    replay: bothOut,
    roundWinner: null,
    matchWinner: null,
  };

  if (bothOut || oneOut) {
    if (oneOut) {
      const winner = out[0] ? 1 : 0;
      match.scores[winner] += 1;
      reveal.roundWinner = winner;
      match.roundWinner = winner;
      if (match.scores[winner] >= WINS_NEEDED) {
        match.phase = 'matchOver';
        match.matchWinner = winner;
        match.deadline = 0;
        reveal.matchWinner = winner;
        match.lastReveal = reveal;
        return;
      }
    }
    match.phase = 'roundResult';
    match.deadline = match.now() + match.resultMs;
    match.lastReveal = reveal;
    return;
  }

  match.turn += 1;
  match.lastReveal = reveal;
  startTurn(match);
  match.lastReveal = reveal;
}

function createMatch(options = {}) {
  const match = {
    rng: options.rng || defaultRng,
    now: options.now || (() => Date.now()),
    warningMs: options.warningMs || WARNING_MS,
    moveMs: options.moveMs || MOVE_MS,
    resultMs: options.resultMs || RESULT_MS,
    scores: [0, 0],
    round: 1,
    turn: 1,
    phase: 'warning',
    sunk: new Set(),
    players: [
      {
        tile: START_TILES[0],
        warning: undefined,
        warningSent: false,
        move: undefined,
        moveSent: false,
        out: false,
        rematch: false,
      },
      {
        tile: START_TILES[1],
        warning: undefined,
        warningSent: false,
        move: undefined,
        moveSent: false,
        out: false,
        rematch: false,
      },
    ],
    threats: [null, null],
    deadline: 0,
    paused: false,
    pauseRemaining: null,
    lastReveal: null,
    matchWinner: null,
    roundWinner: null,
  };
  startTurn(match);
  return match;
}

function sendWarning(match, seat, tile) {
  if (match.paused) {
    return fail('The match is paused.');
  }
  if (match.phase === 'matchOver') {
    return fail('The match is over.');
  }
  if (match.phase === 'roundResult') {
    return fail('Wait for the next round.');
  }
  if (match.phase !== 'warning') {
    return fail('Wait for the warning phase.');
  }
  const player = match.players[seat];
  if (!player) {
    return fail('Unknown player.');
  }
  if (player.warningSent) {
    return fail('Warning already sent.');
  }
  if (!isTile(tile)) {
    return fail('Name a tile in your opponent\'s reach.');
  }
  const allowed = reach(match.players[otherSeat(seat)].tile, match.sunk);
  if (!allowed.includes(tile)) {
    return fail('Name a tile in your opponent\'s reach.');
  }
  player.warning = tile;
  player.warningSent = true;
  if (match.players[0].warningSent && match.players[1].warningSent) {
    beginMovePhase(match);
  }
  return ok();
}

function sendMove(match, seat, tile) {
  if (match.paused) {
    return fail('The match is paused.');
  }
  if (match.phase === 'matchOver') {
    return fail('The match is over.');
  }
  if (match.phase === 'roundResult') {
    return fail('Wait for the next round.');
  }
  if (match.phase !== 'move') {
    return fail('Wait for the move phase.');
  }
  const player = match.players[seat];
  if (!player) {
    return fail('Unknown player.');
  }
  if (player.moveSent) {
    return fail('Move already sent.');
  }
  const dest = tile == null || tile === '' ? player.tile : tile;
  if (!isTile(dest)) {
    return fail('Move to a tile in your reach, or stay.');
  }
  const allowed = reach(player.tile, match.sunk);
  if (!allowed.includes(dest)) {
    return fail('Move to a tile in your reach, or stay.');
  }
  player.move = dest;
  player.moveSent = true;
  if (match.players[0].moveSent && match.players[1].moveSent) {
    resolveTurn(match);
  }
  return ok();
}

function timeoutPhase(match) {
  if (match.paused || match.phase === 'matchOver') {
    return ok();
  }
  if (match.phase === 'warning') {
    match.players.forEach((player) => {
      if (!player.warningSent) {
        player.warning = null;
        player.warningSent = true;
      }
    });
    beginMovePhase(match);
    return ok();
  }
  if (match.phase === 'move') {
    match.players.forEach((player) => {
      if (!player.moveSent) {
        player.move = player.tile;
        player.moveSent = true;
      }
    });
    resolveTurn(match);
    return ok();
  }
  if (match.phase === 'roundResult') {
    return continueAfterResult(match);
  }
  return ok();
}

function continueAfterResult(match) {
  if (match.phase !== 'roundResult') {
    return fail('The round result is not waiting.');
  }
  const replay = Boolean(match.lastReveal && match.lastReveal.replay);
  if (!replay) {
    match.round += 1;
  }
  startRound(match);
  return ok();
}

function requestRematch(match, seat) {
  if (match.phase !== 'matchOver') {
    return fail('A rematch is only offered after the match.');
  }
  const player = match.players[seat];
  if (!player) {
    return fail('Unknown player.');
  }
  player.rematch = true;
  if (match.players[0].rematch && match.players[1].rematch) {
    match.scores = [0, 0];
    match.round = 1;
    match.matchWinner = null;
    match.roundWinner = null;
    match.lastReveal = null;
    match.players.forEach((entry) => {
      entry.rematch = false;
    });
    startRound(match);
  }
  return ok();
}

function pauseMatch(match) {
  if (match.phase === 'matchOver' || match.paused) {
    return;
  }
  match.paused = true;
  match.pauseRemaining = Math.max(0, match.deadline - match.now());
}

function resumeMatch(match) {
  if (!match.paused) {
    return;
  }
  match.paused = false;
  if (match.phase === 'warning' || match.phase === 'move' || match.phase === 'roundResult') {
    match.deadline = match.now() + (match.pauseRemaining || 0);
  }
  match.pauseRemaining = null;
}

function forfeit(match, seat) {
  match.paused = false;
  match.pauseRemaining = null;
  match.phase = 'matchOver';
  match.matchWinner = otherSeat(seat);
  match.deadline = 0;
}

function publicSunk(match) {
  return [...match.sunk].sort();
}

module.exports = {
  createMatch,
  sendWarning,
  sendMove,
  timeoutPhase,
  continueAfterResult,
  requestRematch,
  pauseMatch,
  resumeMatch,
  forfeit,
  publicSunk,
  otherSeat,
  cloneSunk,
};
