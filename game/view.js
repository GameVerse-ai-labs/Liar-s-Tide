'use strict';

const { reach } = require('./tiles');
const { publicSunk, otherSeat } = require('./engine');

function remainingSeconds(match) {
  if (match.paused) {
    return Math.ceil((match.pauseRemaining || 0) / 1000);
  }
  if (!match.deadline) {
    return 0;
  }
  return Math.max(0, Math.ceil((match.deadline - match.now()) / 1000));
}

function instructionFor(match, seat) {
  if (match.paused) {
    return 'The match is paused. Waiting for the other player to rejoin.';
  }
  if (match.phase === 'matchOver') {
    if (match.matchWinner === seat) {
      return 'You won the match. Offer a rematch if you want to play again.';
    }
    return 'You lost the match. Offer a rematch if you want to play again.';
  }
  if (match.phase === 'roundResult') {
    if (match.lastReveal && match.lastReveal.replay) {
      return 'Both players sank. The round will be replayed.';
    }
    if (match.roundWinner === seat) {
      return 'You won the round. The next round starts shortly.';
    }
    return 'You lost the round. The next round starts shortly.';
  }
  if (match.phase === 'warning') {
    if (match.players[seat].warningSent) {
      return 'Warning sent. Waiting for the other player.';
    }
    return 'Warn your opponent. Name a tile in their reach. You may tell the truth or lie.';
  }
  if (match.phase === 'move') {
    if (match.players[seat].moveSent) {
      return 'Move locked in. Waiting for the other player.';
    }
    return 'Move to a tile in your reach, or stay.';
  }
  return 'Wait for the next step.';
}

function phaseLabel(match) {
  if (match.paused) {
    return 'Paused';
  }
  if (match.phase === 'warning') {
    return 'Warnings';
  }
  if (match.phase === 'move') {
    return 'Moves';
  }
  if (match.phase === 'matchOver') {
    return 'Match over';
  }
  if (match.phase === 'roundResult') {
    return match.lastReveal && match.lastReveal.replay ? 'Replay' : 'Round over';
  }
  return match.phase;
}

function viewFor(match, seat, extras = {}) {
  const you = match.players[seat];
  const opponentSeat = otherSeat(seat);
  const opponent = match.players[opponentSeat];
  const warningsPublic =
    match.phase === 'move' || match.phase === 'matchOver' || match.phase === 'roundResult';
  const resultHold = match.phase === 'roundResult' || match.phase === 'matchOver';

  const view = {
    code: extras.code || null,
    phase: match.paused ? 'paused' : match.phase,
    phaseLabel: phaseLabel(match),
    instruction: instructionFor(match, seat),
    timerSeconds: remainingSeconds(match),
    deadline: match.paused ? null : match.deadline || null,
    scores: match.scores.slice(),
    round: match.round,
    turn: match.turn,
    sunk: publicSunk(match),
    you: {
      seat,
      tile: you.tile,
      warningSent: you.warningSent,
      moveSent: you.moveSent,
      rematch: you.rematch,
    },
    opponent: {
      seat: opponentSeat,
      tile: opponent.tile,
      warningSent: opponent.warningSent,
      moveSent: opponent.moveSent,
      rematch: opponent.rematch,
    },
    seenThreat: resultHold ? null : match.threats[opponentSeat],
    warningTiles: resultHold ? [] : reach(opponent.tile, match.sunk),
    moveTiles: resultHold ? [] : reach(you.tile, match.sunk),
    lastReveal: match.lastReveal,
    matchWinner: match.matchWinner,
    paused: match.paused,
    pauseSeconds: extras.pauseSeconds == null ? null : extras.pauseSeconds,
    connected: extras.connected || [true, true],
  };

  if (you.warningSent && match.phase === 'warning') {
    view.you.warning = you.warning;
  }

  if (warningsPublic) {
    view.warnings = {
      you: you.warningSent ? you.warning : null,
      opponent: opponent.warningSent ? opponent.warning : null,
    };
  }

  if (you.moveSent && match.phase === 'move') {
    view.you.move = you.move;
  }

  return view;
}

function waitingView(code, extras = {}) {
  return {
    code,
    phase: extras.phase || 'waiting',
    phaseLabel: extras.phaseLabel || 'Waiting',
    instruction: extras.instruction || 'Waiting for the other player to join.',
    timerSeconds: extras.timerSeconds || 0,
    deadline: null,
    scores: [0, 0],
    round: 0,
    turn: 0,
    sunk: [],
    you: {
      seat: extras.seat || 0,
      tile: null,
      warningSent: false,
      moveSent: false,
      rematch: false,
    },
    opponent: {
      seat: extras.seat === 1 ? 0 : 1,
      tile: null,
      warningSent: false,
      moveSent: false,
      rematch: false,
    },
    seenThreat: null,
    warningTiles: [],
    moveTiles: [],
    lastReveal: null,
    matchWinner: null,
    paused: Boolean(extras.paused),
    pauseSeconds: extras.pauseSeconds == null ? null : extras.pauseSeconds,
    connected: extras.connected || [true, false],
  };
}

module.exports = {
  viewFor,
  waitingView,
  remainingSeconds,
};
