(() => {
  const lobby = document.getElementById('lobby');
  const roomPanel = document.getElementById('room');
  const createBtn = document.getElementById('create-btn');
  const joinForm = document.getElementById('join-form');
  const joinBtn = document.getElementById('join-btn');
  const codeInput = document.getElementById('code-input');
  const errorEl = document.getElementById('error');
  const roomCodeEl = document.getElementById('room-code');
  const roomStatusEl = document.getElementById('room-status');
  const leaveBtn = document.getElementById('leave-btn');
  const canvas = document.getElementById('board');

  const socket = io();
  let inRoom = false;

  function showError(message) {
    errorEl.hidden = !message;
    errorEl.textContent = message || '';
  }

  function setBusy(busy) {
    createBtn.disabled = busy;
    joinBtn.disabled = busy;
  }

  function showLobby() {
    inRoom = false;
    lobby.hidden = false;
    roomPanel.hidden = true;
    roomCodeEl.textContent = '';
    roomStatusEl.textContent = '';
  }

  function showRoom(state) {
    inRoom = true;
    lobby.hidden = true;
    roomPanel.hidden = false;
    roomCodeEl.textContent = state.code;
    if (state.ready) {
      roomStatusEl.textContent = 'Both players are in the room.';
    } else {
      roomStatusEl.textContent = 'Waiting for the other player to join.';
    }
    showError('');
    drawBoard();
  }

  function drawBoard() {
    const wrap = canvas.parentElement;
    const cssSize = Math.max(240, Math.floor(wrap.clientWidth));
    const dpr = window.devicePixelRatio || 1;
    canvas.style.width = `${cssSize}px`;
    canvas.style.height = `${cssSize}px`;
    canvas.width = Math.floor(cssSize * dpr);
    canvas.height = Math.floor(cssSize * dpr);

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssSize, cssSize);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, cssSize, cssSize);

    const label = Math.max(22, Math.round(cssSize * 0.1));
    const grid = cssSize - label;
    const cell = grid / 5;
    const files = ['A', 'B', 'C', 'D', 'E'];

    ctx.strokeStyle = '#222222';
    ctx.fillStyle = '#1a1a1a';
    ctx.lineWidth = 1;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.font = `${Math.max(12, Math.round(cell * 0.28))}px system-ui, sans-serif`;
    for (let col = 0; col < 5; col += 1) {
      const x = label + col * cell + cell / 2;
      ctx.fillText(files[col], x, label / 2);
    }
    for (let row = 0; row < 5; row += 1) {
      const y = label + row * cell + cell / 2;
      ctx.fillText(String(row + 1), label / 2, y);
    }

    ctx.font = `${Math.max(11, Math.round(cell * 0.26))}px system-ui, sans-serif`;
    for (let row = 0; row < 5; row += 1) {
      for (let col = 0; col < 5; col += 1) {
        const x = label + col * cell;
        const y = label + row * cell;
        ctx.strokeRect(x + 0.5, y + 0.5, cell, cell);
        ctx.fillText(`${files[col]}${row + 1}`, x + cell / 2, y + cell / 2);
      }
    }
  }

  createBtn.addEventListener('click', () => {
    showError('');
    setBusy(true);
    socket.emit('createRoom', (result) => {
      setBusy(false);
      if (!result || !result.ok) {
        showError('Could not create a room. Try again.');
        return;
      }
      showRoom(result);
    });
  });

  joinForm.addEventListener('submit', (event) => {
    event.preventDefault();
    showError('');
    const code = codeInput.value.trim().toUpperCase();
    codeInput.value = code;
    setBusy(true);
    socket.emit('joinRoom', { code }, (result) => {
      setBusy(false);
      if (!result || !result.ok) {
        showError((result && result.error) || 'Could not join that room.');
        return;
      }
      showRoom(result);
    });
  });

  codeInput.addEventListener('input', () => {
    codeInput.value = codeInput.value.replace(/[^a-zA-Z]/g, '').slice(0, 4).toUpperCase();
  });

  leaveBtn.addEventListener('click', () => {
    window.location.reload();
  });

  socket.on('roomState', (state) => {
    if (!state || !state.ok) {
      return;
    }
    if (inRoom) {
      showRoom(state);
    }
  });

  socket.on('playerLeft', (payload) => {
    if (!inRoom) {
      return;
    }
    roomStatusEl.textContent =
      (payload && payload.message) || 'The other player left the room.';
  });

  socket.on('connect_error', () => {
    showError('Could not connect to the server.');
  });

  window.addEventListener('resize', () => {
    if (inRoom) {
      drawBoard();
    }
  });

  showLobby();
})();
