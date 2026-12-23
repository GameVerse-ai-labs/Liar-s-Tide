'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { io } = require('socket.io-client');
const { createMatch, sendWarning, sendMove } = require('../game/engine');
const { viewFor } = require('../game/view');
const { createGameServer } = require('../server');

function collectKeys(value, keys = []) {
  if (!value || typeof value !== 'object') {
    return keys;
  }
  if (Array.isArray(value)) {
    value.forEach((entry) => collectKeys(entry, keys));
    return keys;
  }
  Object.keys(value).forEach((key) => {
    keys.push(key);
    collectKeys(value[key], keys);
  });
  return keys;
}

function assertNoSecretFields(view, seat, match) {
  const keys = collectKeys(view);
  assert.equal(keys.includes('threats'), false);
  assert.equal(keys.includes('threat'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(view, 'yourThreat'), false);
  if (view.phase === 'warning' || view.phase === 'paused') {
    assert.equal(view.opponent.warning, undefined);
    assert.equal(view.warnings, undefined);
    assert.equal(view.opponent.move, undefined);
    assert.equal(view.you.move, undefined);
  }
  if (view.phase === 'move') {
    assert.equal(view.opponent.move, undefined);
    if (!match.players[seat].moveSent) {
      assert.equal(view.you.move, undefined);
    }
  }
  if (view.seenThreat) {
    assert.equal(view.seenThreat, match.threats[seat === 0 ? 1 : 0]);
  }
}

describe('hidden information views', () => {
  it('never puts a player own threat or the opponent pending action in that player view', () => {
    const match = createMatch({ rng: () => 0 });
    const view0 = viewFor(match, 0);
    const view1 = viewFor(match, 1);
    assert.equal(view0.seenThreat, match.threats[1]);
    assert.equal(view1.seenThreat, match.threats[0]);
    assertNoSecretFields(view0, 0, match);
    assertNoSecretFields(view1, 1, match);

    sendWarning(match, 0, match.threats[1]);
    const afterOne = viewFor(match, 1);
    assert.equal(afterOne.opponent.warning, undefined);
    assert.equal(afterOne.warnings, undefined);
    assert.equal(viewFor(match, 0).you.warning, match.threats[1]);

    sendWarning(match, 1, 'B1');
    const moveView = viewFor(match, 0);
    assert.equal(moveView.phase, 'move');
    assert.deepEqual(moveView.warnings, { you: match.threats[1], opponent: 'B1' });
    assert.equal(moveView.seenThreat, match.threats[1]);
    sendMove(match, 0, 'B1');
    const waitingMove = viewFor(match, 1);
    assert.equal(waitingMove.opponent.move, undefined);
    assert.equal(waitingMove.you.move, undefined);
    assertNoSecretFields(waitingMove, 1, match);
  });

  it('holds the finished round without sending the next threat', () => {
    const match = createMatch({ rng: () => 0 });
    sendWarning(match, 0, match.threats[1]);
    sendWarning(match, 1, 'A1');
    sendMove(match, 0, 'A1');
    sendMove(match, 1, 'E5');
    assert.equal(match.phase, 'roundResult');
    const view0 = viewFor(match, 0);
    const view1 = viewFor(match, 1);
    assert.equal(view0.seenThreat, null);
    assert.equal(view1.seenThreat, null);
    assert.deepEqual(view0.warningTiles, []);
    assert.deepEqual(view1.moveTiles, []);
    assert.equal(view0.lastReveal.roundWinner, 1);
    assert.equal(view1.lastReveal.roundWinner, 1);
    assert.equal(view0.opponent.warning, undefined);
    assert.equal(view1.you.warning, undefined);
  });
});

describe('hidden information sockets', () => {
  let game;
  let port;
  let rooms;

  before(async () => {
    game = createGameServer({
      matchOptions: { rng: () => 0 },
    });
    rooms = game.rooms;
    await new Promise((resolve) => {
      game.server.listen(0, () => {
        port = game.server.address().port;
        resolve();
      });
    });
  });

  after(async () => {
    await game.close();
  });

  function connect() {
    return new Promise((resolve, reject) => {
      const socket = io(`http://127.0.0.1:${port}`, {
        transports: ['websocket'],
        forceNew: true,
      });
      const views = [];
      socket.on('view', (view) => views.push(view));
      socket.on('connect', () => resolve({ socket, views }));
      socket.on('connect_error', reject);
    });
  }

  function emitAck(socket, event, payload) {
    return new Promise((resolve) => {
      if (payload === undefined) {
        socket.emit(event, resolve);
      } else {
        socket.emit(event, payload, resolve);
      }
    });
  }

  function waitFor(predicate, timeout = 1000) {
    return new Promise((resolve, reject) => {
      const start = Date.now();
      const tick = () => {
        if (predicate()) {
          resolve();
          return;
        }
        if (Date.now() - start > timeout) {
          reject(new Error('timed out waiting for views'));
          return;
        }
        setTimeout(tick, 20);
      };
      tick();
    });
  }

  it('keeps wrong-code and full-room errors, and never emits hidden match data', async () => {
    const a = await connect();
    const b = await connect();
    const c = await connect();
    const d = await connect();

    const created = await emitAck(a.socket, 'createRoom');
    assert.equal(created.ok, true);
    assert.match(created.code, /^[A-Z]{4}$/);

    const missing = await emitAck(c.socket, 'joinRoom', { code: 'ZZZZ' });
    assert.equal(missing.ok, false);
    assert.equal(missing.error, 'No room found with that code.');

    const joined = await emitAck(b.socket, 'joinRoom', { code: created.code });
    assert.equal(joined.ok, true);

    const full = await emitAck(d.socket, 'joinRoom', { code: created.code });
    assert.equal(full.ok, false);
    assert.equal(full.error, 'That room is full.');

    await waitFor(() => a.views.some((view) => view.phase === 'warning'));
    await waitFor(() => b.views.some((view) => view.phase === 'warning'));

    const room = rooms.get(created.code);
    const warnA = await emitAck(a.socket, 'sendWarning', { tile: room.game.threats[1] });
    assert.equal(warnA.ok, true);
    await waitFor(() => b.views.some((view) => view.opponent && view.opponent.warningSent));

    const hidden = b.views[b.views.length - 1];
    assert.equal(hidden.phase, 'warning');
    assert.equal(hidden.opponent.warning, undefined);
    assert.equal(hidden.warnings, undefined);
    assert.equal(hidden.seenThreat, room.game.threats[0]);
    assert.notEqual(hidden.seenThreat === room.game.threats[1] && room.game.threats[0] !== room.game.threats[1], true);

    a.views.concat(b.views).forEach((view) => {
      const keys = collectKeys(view);
      assert.equal(keys.includes('threats'), false);
    });

    a.socket.close();
    b.socket.close();
    c.socket.close();
    d.socket.close();
  });
});
