'use strict';

const crypto = require('crypto');
const path = require('path');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const {
  createMatch,
  sendWarning,
  sendMove,
  timeoutPhase,
  continueAfterResult,
  requestRematch,
  pauseMatch,
  resumeMatch,
  forfeit,
} = require('./game/engine');
const { viewFor, waitingView } = require('./game/view');
const { DISCONNECT_MS } = require('./game/tiles');
const { createReportStore } = require('./game/reports');

const PORT = Number(process.env.PORT) || 3000;
const CODE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const CODE_PATTERN = /^[A-Z]{4}$/;

function makeRoomCode(rooms) {
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    let code = '';
    for (let i = 0; i < 4; i += 1) {
      code += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
    }
    if (!rooms.has(code)) {
      return code;
    }
  }
  throw new Error('Could not allocate a room code');
}

function normalizeCode(raw) {
  return String(raw || '')
    .trim()
    .toUpperCase();
}

function makeToken() {
  return crypto.randomBytes(16).toString('hex');
}

function createGameServer(options = {}) {
  const rooms = new Map();
  const app = express();
  const server = http.createServer(app);
  const io = new Server(server);
  const matchOptions = options.matchOptions || {};
  const disconnectMs = options.disconnectMs || DISCONNECT_MS;
  const reports = createReportStore(
    options.reportsPath || path.join(__dirname, 'data', 'reports.json')
  );

  app.use(express.json({ limit: '32kb' }));
  app.use(express.static(path.join(__dirname, 'public')));

  app.get('/api/reports', (_req, res) => {
    res.json({ ok: true, reports: reports.list() });
  });

  app.post('/api/reports', (req, res) => {
    const result = reports.create(req.body || {});
    res.status(result.ok ? 201 : 400).json(result);
  });

  app.post('/api/reports/:id/progress', (req, res) => {
    const result = reports.markInProgress(req.params.id);
    res.status(result.ok ? 200 : 400).json(result);
  });

  app.post('/api/reports/:id/close', (req, res) => {
    const result = reports.close(req.params.id, req.body || {});
    res.status(result.ok ? 200 : 400).json(result);
  });

  function reply(ack, socket, event, payload) {
    if (typeof ack === 'function') {
      ack(payload);
      return;
    }
    socket.emit(event, payload);
  }

  function clearTimer(room, key) {
    if (room[key]) {
      clearTimeout(room[key]);
      room[key] = null;
    }
  }

  function connectedFlags(room) {
    return room.seats.map((seat) => Boolean(seat && seat.connected));
  }

  function pauseSeconds(room) {
    if (!room.pauseDeadline) {
      return null;
    }
    return Math.max(0, Math.ceil((room.pauseDeadline - Date.now()) / 1000));
  }

  function emitViews(room) {
    room.seats.forEach((seat, index) => {
      if (!seat || !seat.connected || !seat.socketId) {
        return;
      }
      const extras = {
        code: room.code,
        connected: connectedFlags(room),
        pauseSeconds: pauseSeconds(room),
      };
      if (!room.game) {
        io.to(seat.socketId).emit(
          'view',
          waitingView(room.code, {
            seat: index,
            connected: extras.connected,
            paused: Boolean(room.pauseDeadline),
            pauseSeconds: extras.pauseSeconds,
            instruction:
              room.seats.filter(Boolean).length < 2
                ? 'Waiting for the other player to join.'
                : 'Starting the match.',
          })
        );
        return;
      }
      io.to(seat.socketId).emit('view', viewFor(room.game, index, extras));
    });
  }

  function schedulePhaseTimer(room) {
    clearTimer(room, 'phaseTimer');
    if (!room.game || room.game.paused || room.game.phase === 'matchOver') {
      return;
    }
    const wait = Math.max(0, room.game.deadline - Date.now());
    room.phaseTimer = setTimeout(() => {
      if (!room.game || room.game.paused) {
        return;
      }
      if (room.game.phase === 'roundResult') {
        continueAfterResult(room.game);
      } else {
        timeoutPhase(room.game);
      }
      emitViews(room);
      schedulePhaseTimer(room);
    }, wait);
  }

  function bothConnected(room) {
    return room.seats[0] && room.seats[1] && room.seats[0].connected && room.seats[1].connected;
  }

  function startMatch(room) {
    room.game = createMatch(matchOptions);
    room.pauseDeadline = null;
    clearTimer(room, 'pauseTimer');
    emitViews(room);
    schedulePhaseTimer(room);
  }

  function schedulePauseTimeout(room) {
    clearTimer(room, 'pauseTimer');
    room.pauseDeadline = Date.now() + disconnectMs;
    room.pauseTimer = setTimeout(() => {
      const missing = room.seats
        .map((seat, index) => (seat && !seat.connected ? index : null))
        .filter((index) => index !== null);
      if (missing.length === 0) {
        return;
      }
      if (room.game && missing.length === 1 && room.seats[1 - missing[0]] && room.seats[1 - missing[0]].connected) {
        forfeit(room.game, missing[0]);
        room.pauseDeadline = null;
        emitViews(room);
        return;
      }
      rooms.delete(room.code);
    }, disconnectMs);
  }

  function findSeat(room, token) {
    return room.seats.findIndex((seat) => seat && seat.token === token);
  }

  function attachSeat(room, socket, seatIndex) {
    const seat = room.seats[seatIndex];
    seat.socketId = socket.id;
    seat.connected = true;
    socket.data.roomCode = room.code;
    socket.data.token = seat.token;
    socket.data.seat = seatIndex;
    socket.join(room.code);
  }

  function handleDisconnect(socket) {
    const code = socket.data.roomCode;
    if (!code) {
      return;
    }
    const room = rooms.get(code);
    socket.data.roomCode = null;
    if (!room) {
      return;
    }
    const seatIndex = room.seats.findIndex(
      (seat) => seat && seat.socketId === socket.id
    );
    if (seatIndex < 0) {
      return;
    }
    room.seats[seatIndex].connected = false;
    room.seats[seatIndex].socketId = null;

    const anyoneConnected = room.seats.some((seat) => seat && seat.connected);
    if (!anyoneConnected && !room.game) {
      rooms.delete(code);
      return;
    }

    if (room.game && room.game.phase !== 'matchOver') {
      pauseMatch(room.game);
      clearTimer(room, 'phaseTimer');
    }
    schedulePauseTimeout(room);
    emitViews(room);
  }

  function resumeIfReady(room) {
    if (!bothConnected(room)) {
      emitViews(room);
      return;
    }
    clearTimer(room, 'pauseTimer');
    room.pauseDeadline = null;
    if (!room.game) {
      startMatch(room);
      return;
    }
    if (room.game.paused) {
      resumeMatch(room.game);
      schedulePhaseTimer(room);
    }
    emitViews(room);
  }

  io.on('connection', (socket) => {
    socket.data.roomCode = null;
    socket.data.token = null;
    socket.data.seat = null;

    socket.on('createRoom', (ack) => {
      if (socket.data.roomCode) {
        handleDisconnect(socket);
      }
      const code = makeRoomCode(rooms);
      const token = makeToken();
      const room = {
        code,
        seats: [
          { token, socketId: socket.id, connected: true },
          null,
        ],
        game: null,
        phaseTimer: null,
        pauseTimer: null,
        pauseDeadline: null,
      };
      rooms.set(code, room);
      attachSeat(room, socket, 0);
      const payload = {
        ok: true,
        code,
        token,
        seat: 0,
      };
      reply(ack, socket, 'joined', payload);
      emitViews(room);
    });

    socket.on('joinRoom', (payload, ack) => {
      const code = normalizeCode(payload && payload.code);
      if (!CODE_PATTERN.test(code)) {
        reply(ack, socket, 'joinError', {
          ok: false,
          error: 'Enter a 4-letter room code.',
        });
        return;
      }
      const room = rooms.get(code);
      if (!room) {
        reply(ack, socket, 'joinError', {
          ok: false,
          error: 'No room found with that code.',
        });
        return;
      }
      if (room.seats[1]) {
        reply(ack, socket, 'joinError', {
          ok: false,
          error: 'That room is full.',
        });
        return;
      }
      if (socket.data.roomCode) {
        handleDisconnect(socket);
      }
      const token = makeToken();
      room.seats[1] = { token, socketId: socket.id, connected: true };
      attachSeat(room, socket, 1);
      reply(ack, socket, 'joined', {
        ok: true,
        code,
        token,
        seat: 1,
      });
      resumeIfReady(room);
    });

    socket.on('rejoinRoom', (payload, ack) => {
      const code = normalizeCode(payload && payload.code);
      const token = payload && payload.token;
      const room = rooms.get(code);
      if (!room || !token) {
        reply(ack, socket, 'joinError', {
          ok: false,
          error: 'No room found with that code.',
        });
        return;
      }
      const seatIndex = findSeat(room, token);
      if (seatIndex < 0) {
        reply(ack, socket, 'joinError', {
          ok: false,
          error: 'Could not rejoin that room.',
        });
        return;
      }
      const seat = room.seats[seatIndex];
      if (seat.connected && seat.socketId && seat.socketId !== socket.id) {
        const old = io.sockets.sockets.get(seat.socketId);
        if (old) {
          old.data.roomCode = null;
          old.disconnect(true);
        }
      }
      attachSeat(room, socket, seatIndex);
      reply(ack, socket, 'joined', {
        ok: true,
        code,
        token,
        seat: seatIndex,
      });
      resumeIfReady(room);
    });

    socket.on('sendWarning', (payload, ack) => {
      const room = rooms.get(socket.data.roomCode);
      if (!room || !room.game || socket.data.seat == null) {
        reply(ack, socket, 'actionError', { ok: false, error: 'You are not in a match.' });
        return;
      }
      const result = sendWarning(room.game, socket.data.seat, payload && payload.tile);
      reply(ack, socket, result.ok ? 'actionOk' : 'actionError', result);
      if (result.ok) {
        emitViews(room);
        schedulePhaseTimer(room);
      }
    });

    socket.on('sendMove', (payload, ack) => {
      const room = rooms.get(socket.data.roomCode);
      if (!room || !room.game || socket.data.seat == null) {
        reply(ack, socket, 'actionError', { ok: false, error: 'You are not in a match.' });
        return;
      }
      const tile = payload && Object.prototype.hasOwnProperty.call(payload, 'tile')
        ? payload.tile
        : undefined;
      const result = sendMove(room.game, socket.data.seat, tile);
      reply(ack, socket, result.ok ? 'actionOk' : 'actionError', result);
      if (result.ok) {
        emitViews(room);
        schedulePhaseTimer(room);
      }
    });

    socket.on('requestRematch', (ack) => {
      const room = rooms.get(socket.data.roomCode);
      if (!room || !room.game || socket.data.seat == null) {
        reply(ack, socket, 'actionError', { ok: false, error: 'You are not in a match.' });
        return;
      }
      const result = requestRematch(room.game, socket.data.seat);
      reply(ack, socket, result.ok ? 'actionOk' : 'actionError', result);
      if (result.ok) {
        emitViews(room);
        schedulePhaseTimer(room);
      }
    });

    socket.on('leaveRoom', (ack) => {
      const code = socket.data.roomCode;
      const room = code ? rooms.get(code) : null;
      if (room && room.game && room.game.phase !== 'matchOver' && socket.data.seat != null) {
        const other = room.seats[1 - socket.data.seat];
        forfeit(room.game, socket.data.seat);
        room.seats[socket.data.seat] = null;
        socket.data.roomCode = null;
        socket.leave(code);
        if (other && other.connected) {
          clearTimer(room, 'phaseTimer');
          clearTimer(room, 'pauseTimer');
          emitViews(room);
        } else {
          rooms.delete(code);
        }
      } else if (room) {
        const seatIndex = socket.data.seat;
        if (seatIndex != null) {
          room.seats[seatIndex] = null;
        }
        socket.data.roomCode = null;
        socket.leave(code);
        if (!room.seats[0] && !room.seats[1]) {
          rooms.delete(code);
        } else {
          emitViews(room);
        }
      }
      reply(ack, socket, 'left', { ok: true });
    });

    socket.on('disconnect', () => {
      handleDisconnect(socket);
    });
  });

  function close() {
    rooms.forEach((room) => {
      clearTimer(room, 'phaseTimer');
      clearTimer(room, 'pauseTimer');
    });
    rooms.clear();
    io.close();
    return new Promise((resolve) => {
      server.close(() => resolve());
    });
  }

  return { app, server, io, rooms, reports, close };
}

if (require.main === module) {
  const { server } = createGameServer();
  server.listen(PORT, () => {
    console.log(`Liar's Tide listening on http://localhost:${PORT}`);
  });
}

module.exports = {
  createGameServer,
  PORT,
};
