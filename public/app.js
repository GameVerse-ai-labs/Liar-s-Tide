(() => {
  const howTo = document.getElementById('how-to');
  const lobby = document.getElementById('lobby');
  const roomPanel = document.getElementById('room');
  const createBtn = document.getElementById('create-btn');
  const joinForm = document.getElementById('join-form');
  const joinBtn = document.getElementById('join-btn');
  const codeInput = document.getElementById('code-input');
  const errorEl = document.getElementById('error');
  const roomCodeEl = document.getElementById('room-code');
  const phaseEl = document.getElementById('phase-label');
  const timerEl = document.getElementById('timer-label');
  const scoreEl = document.getElementById('score-label');
  const instructionEl = document.getElementById('instruction');
  const seenThreatEl = document.getElementById('seen-threat');
  const revealEl = document.getElementById('reveal-line');
  const actionErrorEl = document.getElementById('action-error');
  const tileActions = document.getElementById('tile-actions');
  const stayBtn = document.getElementById('stay-btn');
  const rematchBtn = document.getElementById('rematch-btn');
  const leaveBtn = document.getElementById('leave-btn');
  const canvas = document.getElementById('board');

  const socket = io();
  const STORE_KEY = 'liars-tide-seat';
  let view = null;
  let timerTick = null;
  let layout = null;

  function showError(message) {
    errorEl.hidden = !message;
    errorEl.textContent = message || '';
  }

  function showActionError(message) {
    actionErrorEl.hidden = !message;
    actionErrorEl.textContent = message || '';
  }

  function setBusy(busy) {
    createBtn.disabled = busy;
    joinBtn.disabled = busy;
  }

  function saveSeat(code, token) {
    sessionStorage.setItem(STORE_KEY, JSON.stringify({ code, token }));
  }

  function loadSeat() {
    try {
      return JSON.parse(sessionStorage.getItem(STORE_KEY) || 'null');
    } catch (err) {
      return null;
    }
  }

  function clearSeat() {
    sessionStorage.removeItem(STORE_KEY);
  }

  function showLobby() {
    view = null;
    lobby.hidden = false;
    howTo.hidden = false;
    roomPanel.hidden = true;
    stopTimer();
  }

  function showRoom() {
    lobby.hidden = true;
    howTo.hidden = true;
    roomPanel.hidden = false;
  }

  function stopTimer() {
    if (timerTick) {
      clearInterval(timerTick);
      timerTick = null;
    }
  }

  function renderTimer() {
    if (!view) {
      timerEl.textContent = '';
      return;
    }
    if (view.paused) {
      timerEl.textContent = `${view.pauseSeconds == null ? view.timerSeconds : view.pauseSeconds}s to rejoin`;
      return;
    }
    if (view.phase === 'waiting' || view.phase === 'matchOver') {
      timerEl.textContent = '—';
      return;
    }
    let seconds = view.timerSeconds;
    if (view.deadline) {
      seconds = Math.max(0, Math.ceil((view.deadline - Date.now()) / 1000));
    }
    timerEl.textContent = `${seconds}s`;
  }

  function startTimer() {
    stopTimer();
    renderTimer();
    timerTick = setInterval(renderTimer, 250);
  }

  function warningText(value) {
    return value == null ? 'No warning' : value;
  }

  function resultText(result) {
    if (result === 'truth') return 'true';
    if (result === 'lie') return 'lie';
    return 'no warning';
  }

  function renderReveal(current) {
    const reveal = current.lastReveal;
    if (!reveal) {
      revealEl.textContent = '';
      return;
    }
    const you = current.you.seat;
    const opp = current.opponent.seat;
    const parts = [
      `Moves: you ${reveal.moves[you]}, opponent ${reveal.moves[opp]}.`,
      `Sank: ${reveal.sunkNow.join(', ')}.`,
      `Your warning was ${resultText(reveal.warningResults[you])}.`,
      `Opponent warning was ${resultText(reveal.warningResults[opp])}.`,
    ];
    if (reveal.replay) {
      parts.push('Both players sank. The round is replayed.');
    } else if (reveal.matchWinner != null) {
      parts.push(reveal.matchWinner === you ? 'You won the match.' : 'You lost the match.');
    } else if (reveal.roundWinner != null) {
      parts.push(reveal.roundWinner === you ? 'You won the round.' : 'You lost the round.');
    }
    revealEl.textContent = parts.join(' ');
  }

  function renderActions(current) {
    tileActions.innerHTML = '';
    stayBtn.hidden = true;
    rematchBtn.hidden = current.phase !== 'matchOver' || current.you.rematch;
    rematchBtn.disabled = current.you.rematch;

    const canWarn =
      current.phase === 'warning' && !current.you.warningSent && !current.paused;
    const canMove =
      current.phase === 'move' && !current.you.moveSent && !current.paused;

    const tiles = canWarn ? current.warningTiles : canMove ? current.moveTiles : [];
    tiles.forEach((tile) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = canWarn ? `Warn ${tile}` : tile === current.you.tile ? `Stay ${tile}` : `Move ${tile}`;
      button.addEventListener('click', () => {
        if (canWarn) {
          socket.emit('sendWarning', { tile }, onAction);
        } else {
          socket.emit('sendMove', { tile }, onAction);
        }
      });
      tileActions.appendChild(button);
    });

    if (canMove) {
      stayBtn.hidden = false;
    }
  }

  function onAction(result) {
    if (!result || !result.ok) {
      showActionError((result && result.error) || 'That action was rejected.');
      return;
    }
    showActionError('');
  }

  function tileAtPoint(cssX, cssY) {
    if (!layout) {
      return null;
    }
    const col = Math.floor((cssX - layout.label) / layout.cell);
    const row = Math.floor((cssY - layout.label) / layout.cell);
    if (col < 0 || col > 4 || row < 0 || row > 4) {
      return null;
    }
    return `${['A', 'B', 'C', 'D', 'E'][col]}${row + 1}`;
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
    layout = { label, cell, cssSize };

    const sunk = new Set((view && view.sunk) || []);
    const warningTiles = new Set((view && view.phase === 'warning' && view.warningTiles) || []);
    const moveTiles = new Set((view && view.phase === 'move' && view.moveTiles) || []);

    ctx.strokeStyle = '#222222';
    ctx.fillStyle = '#1a1a1a';
    ctx.lineWidth = 1;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${Math.max(12, Math.round(cell * 0.28))}px system-ui, sans-serif`;
    for (let col = 0; col < 5; col += 1) {
      ctx.fillText(files[col], label + col * cell + cell / 2, label / 2);
    }
    for (let row = 0; row < 5; row += 1) {
      ctx.fillText(String(row + 1), label / 2, label + row * cell + cell / 2);
    }

    ctx.font = `${Math.max(11, Math.round(cell * 0.24))}px system-ui, sans-serif`;
    for (let row = 0; row < 5; row += 1) {
      for (let col = 0; col < 5; col += 1) {
        const tile = `${files[col]}${row + 1}`;
        const x = label + col * cell;
        const y = label + row * cell;
        if (sunk.has(tile)) {
          ctx.fillStyle = '#cfcfcf';
        } else if (view && view.seenThreat === tile) {
          ctx.fillStyle = '#f3d27a';
        } else if (moveTiles.has(tile) || warningTiles.has(tile)) {
          ctx.fillStyle = '#e8eef8';
        } else {
          ctx.fillStyle = '#ffffff';
        }
        ctx.fillRect(x, y, cell, cell);
        ctx.strokeRect(x + 0.5, y + 0.5, cell, cell);
        ctx.fillStyle = '#1a1a1a';
        ctx.fillText(tile, x + cell / 2, y + cell / 2 - 6);

        const marks = [];
        if (view && view.you.tile === tile) marks.push('You');
        if (view && view.opponent.tile === tile) marks.push('Them');
        if (marks.length) {
          ctx.font = `${Math.max(10, Math.round(cell * 0.18))}px system-ui, sans-serif`;
          ctx.fillText(marks.join('/'), x + cell / 2, y + cell / 2 + 10);
          ctx.font = `${Math.max(11, Math.round(cell * 0.24))}px system-ui, sans-serif`;
        }
      }
    }
  }

  function renderView(next) {
    view = next;
    showRoom();
    roomCodeEl.textContent = next.code || '';
    phaseEl.textContent = next.phaseLabel || next.phase;
    scoreEl.textContent = `You ${next.scores[next.you.seat]} – Opponent ${next.scores[next.opponent.seat]}`;
    instructionEl.textContent = next.instruction || '';
    if (next.seenThreat) {
      seenThreatEl.textContent = `Tile threatening your opponent: ${next.seenThreat}`;
    } else if (next.phase === 'waiting') {
      seenThreatEl.textContent = '';
    } else {
      seenThreatEl.textContent = '';
    }
    if (next.warnings) {
      seenThreatEl.textContent = `Warnings: you ${warningText(next.warnings.you)}, opponent ${warningText(next.warnings.opponent)}.`;
    }
    renderReveal(next);
    renderActions(next);
    drawBoard();
    startTimer();
  }

  function enterRoom(result) {
    saveSeat(result.code, result.token);
    showRoom();
    showError('');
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
      enterRoom(result);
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
      enterRoom(result);
    });
  });

  codeInput.addEventListener('input', () => {
    codeInput.value = codeInput.value.replace(/[^a-zA-Z]/g, '').slice(0, 4).toUpperCase();
  });

  stayBtn.addEventListener('click', () => {
    socket.emit('sendMove', { tile: view && view.you.tile }, onAction);
  });

  rematchBtn.addEventListener('click', () => {
    socket.emit('requestRematch', onAction);
  });

  leaveBtn.addEventListener('click', () => {
    socket.emit('leaveRoom', () => {
      clearSeat();
      window.location.reload();
    });
  });

  canvas.addEventListener('click', (event) => {
    if (!view) {
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const tile = tileAtPoint(event.clientX - rect.left, event.clientY - rect.top);
    if (!tile) {
      return;
    }
    if (view.phase === 'warning' && !view.you.warningSent && view.warningTiles.includes(tile)) {
      socket.emit('sendWarning', { tile }, onAction);
    } else if (view.phase === 'move' && !view.you.moveSent && view.moveTiles.includes(tile)) {
      socket.emit('sendMove', { tile }, onAction);
    }
  });

  socket.on('view', (next) => {
    if (next) {
      renderView(next);
    }
  });

  socket.on('actionError', (payload) => {
    showActionError((payload && payload.error) || 'That action was rejected.');
  });

  socket.on('connect', () => {
    const saved = loadSeat();
    if (!saved || !saved.code || !saved.token) {
      return;
    }
    socket.emit('rejoinRoom', saved, (result) => {
      if (!result || !result.ok) {
        clearSeat();
        showLobby();
        return;
      }
      enterRoom(result);
    });
  });

  socket.on('connect_error', () => {
    showError('Could not connect to the server.');
  });

  window.addEventListener('resize', () => {
    if (view) {
      drawBoard();
    }
  });

  showLobby();
})();
