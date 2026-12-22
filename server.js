'use strict';

const crypto = require('crypto');
const path = require('path');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const PORT = Number(process.env.PORT) || 3000;
const CODE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const CODE_PATTERN = /^[A-Z]{4}$/;

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

/** @type {Map<string, { code: string, players: Map<string, true> }>} */
const rooms = new Map();

function makeRoomCode() {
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

function roomSnapshot(room) {
  const playerCount = room.players.size;
  return {
    ok: true,
    code: room.code,
    playerCount,
    ready: playerCount === 2,
  };
}

function leaveRoom(socket) {
  const code = socket.data.roomCode;
  if (!code) {
    return;
  }

  socket.data.roomCode = null;
  socket.leave(code);

  const room = rooms.get(code);
  if (!room) {
    return;
  }

  room.players.delete(socket.id);
  if (room.players.size === 0) {
    rooms.delete(code);
    return;
  }

  io.to(code).emit('roomState', roomSnapshot(room));
  io.to(code).emit('playerLeft', {
    message: 'The other player left the room.',
  });
}

function reply(ack, socket, event, payload) {
  if (typeof ack === 'function') {
    ack(payload);
    return;
  }
  socket.emit(event, payload);
}

io.on('connection', (socket) => {
  socket.data.roomCode = null;

  socket.on('createRoom', (ack) => {
    leaveRoom(socket);

    const code = makeRoomCode();
    const room = { code, players: new Map() };
    room.players.set(socket.id, true);
    rooms.set(code, room);

    socket.join(code);
    socket.data.roomCode = code;

    const snapshot = roomSnapshot(room);
    reply(ack, socket, 'roomState', snapshot);
    socket.emit('roomState', snapshot);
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

    if (room.players.has(socket.id)) {
      const snapshot = roomSnapshot(room);
      reply(ack, socket, 'roomState', snapshot);
      return;
    }

    if (room.players.size >= 2) {
      reply(ack, socket, 'joinError', {
        ok: false,
        error: 'That room is full.',
      });
      return;
    }

    leaveRoom(socket);
    room.players.set(socket.id, true);
    socket.join(code);
    socket.data.roomCode = code;

    const snapshot = roomSnapshot(room);
    reply(ack, socket, 'roomState', snapshot);
    io.to(code).emit('roomState', snapshot);
  });

  socket.on('disconnect', () => {
    leaveRoom(socket);
  });
});

server.listen(PORT, () => {
  console.log(`Liar's Tide listening on http://localhost:${PORT}`);
});
