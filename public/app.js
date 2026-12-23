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
  const resultScreen = document.getElementById('result-screen');
  const resultKicker = document.getElementById('result-kicker');
  const resultTitle = document.getElementById('result-title');
  const resultDetail = document.getElementById('result-detail');
  const muteBtn = document.getElementById('mute-btn');
  const connectionEl = document.getElementById('connection-status');
  const pauseBanner = document.getElementById('pause-banner');
  const board = window.LiarsBoard.createBoard(canvas);
  const sound = window.LiarsSound;
  let lastSoundKey = null;
  let hadDisconnect = false;
  let pauseEndsAt = null;
  let connectionClear = null;

  const socket = io();
  const STORE_KEY = 'liars-tide-seat';
  let view = null;
  let timerTick = null;

  function setConnection(message, clearAfterMs) {
    if (connectionClear) {
      clearTimeout(connectionClear);
      connectionClear = null;
    }
    connectionEl.hidden = !message;
    connectionEl.textContent = message || '';
    if (message && clearAfterMs) {
      connectionClear = setTimeout(() => {
        connectionClear = null;
        connectionEl.hidden = true;
        connectionEl.textContent = '';
      }, clearAfterMs);
    }
  }

  function syncMuteButton() {
    const muted = sound.isMuted();
    muteBtn.textContent = muted ? 'Sound off' : 'Sound on';
    muteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
  }

  function playViewSound(next) {
    const reveal = next.lastReveal;
    const key = reveal
      ? [reveal.sunkNow.join(','), reveal.roundWinner, reveal.matchWinner, reveal.replay, next.scores.join('-')].join('|')
      : null;
    if (key && key !== lastSoundKey) {
      lastSoundKey = key;
      if (reveal.matchWinner != null) {
        sound.play(reveal.matchWinner === next.you.seat ? 'win' : 'lose');
      } else if (reveal.roundWinner != null) {
        sound.play(reveal.roundWinner === next.you.seat ? 'win' : 'lose');
      } else {
        sound.play('sink');
      }
    }
    if (!reveal) {
      lastSoundKey = null;
    }
  }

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
    board.stop();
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
      const seconds = pauseSecondsLeft();
      timerEl.textContent = `${seconds}s to rejoin`;
      pauseBanner.hidden = false;
      pauseBanner.textContent = `Match paused. ${seconds}s for the other player to rejoin.`;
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
    timerTick = setInterval(() => {
      renderTimer();
      if (view) {
        renderResult(view);
      }
    }, 250);
  }

  function pauseSecondsLeft() {
    if (pauseEndsAt) {
      return Math.max(0, Math.ceil((pauseEndsAt - Date.now()) / 1000));
    }
    if (!view) {
      return 0;
    }
    return view.pauseSeconds == null ? view.timerSeconds : view.pauseSeconds;
  }

  function warningText(value) {
    return value == null ? 'No warning' : value;
  }

  function resultText(result) {
    if (result === 'truth') return 'true';
    if (result === 'lie') return 'lie';
    return 'no warning';
  }

  function renderResult(current) {
    const reveal = current.lastReveal;
    const show =
      reveal &&
      document.body.dataset.revealBusy !== '1' &&
      (current.phase === 'roundResult' || current.phase === 'matchOver');
    resultScreen.hidden = !show;
    if (!show) {
      return;
    }
    const you = current.you.seat;
    if (current.phase === 'matchOver') {
      const won = current.matchWinner === you;
      resultKicker.textContent = 'Match over';
      resultTitle.textContent = won ? 'You won the match' : 'You lost the match';
      resultDetail.textContent = `Score: you ${current.scores[you]}, opponent ${current.scores[current.opponent.seat]}.`;
      resultScreen.dataset.outcome = won ? 'win' : 'loss';
      return;
    }
    if (reveal.replay) {
      resultKicker.textContent = 'Round replay';
      resultTitle.textContent = 'Both players sank';
      resultDetail.textContent = 'The round will be replayed.';
      resultScreen.dataset.outcome = 'replay';
      return;
    }
    const won = reveal.roundWinner === you;
    const seconds = current.deadline
      ? Math.max(0, Math.ceil((current.deadline - Date.now()) / 1000))
      : current.timerSeconds;
    resultKicker.textContent = 'Round over';
    resultTitle.textContent = won ? 'You won the round' : 'You lost the round';
    resultDetail.textContent = `Score: you ${current.scores[you]}, opponent ${current.scores[current.opponent.seat]}. Next round in ${seconds}s.`;
    resultScreen.dataset.outcome = won ? 'win' : 'loss';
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
          sound.play('warn');
          socket.emit('sendWarning', { tile }, onAction);
        } else {
          sound.play('move');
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

  function renderView(next) {
    view = next;
    showRoom();
    roomCodeEl.textContent = next.code || '';
    phaseEl.textContent = next.phaseLabel || next.phase;
    scoreEl.textContent = `You ${next.scores[next.you.seat]} – Opponent ${next.scores[next.opponent.seat]}`;
    instructionEl.textContent = next.instruction || '';
    if (next.paused) {
      const seconds = next.pauseSeconds == null ? next.timerSeconds : next.pauseSeconds;
      pauseEndsAt = Date.now() + seconds * 1000;
      pauseBanner.hidden = false;
      pauseBanner.textContent = `Match paused. ${seconds}s for the other player to rejoin.`;
    } else {
      pauseEndsAt = null;
      pauseBanner.hidden = true;
      pauseBanner.textContent = '';
    }
    playViewSound(next);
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
    board.setView(next);
    renderResult(next);
    startTimer();
  }

  function enterRoom(result) {
    saveSeat(result.code, result.token);
    showRoom();
    showError('');
  }

  muteBtn.addEventListener('click', () => {
    sound.unlock();
    sound.setMuted(!sound.isMuted());
    syncMuteButton();
  });

  createBtn.addEventListener('click', () => {
    sound.unlock();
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
    sound.unlock();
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
    sound.play('move');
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

  canvas.parentElement.addEventListener('click', (event) => {
    if (!view) {
      return;
    }
    const active = board.canvas ? board.canvas() : canvas;
    const rect = active.getBoundingClientRect();
    const tile = board.tileAt(event.clientX - rect.left, event.clientY - rect.top);
    if (!tile) {
      return;
    }
    if (view.phase === 'warning' && !view.you.warningSent && view.warningTiles.includes(tile)) {
      sound.play('warn');
      socket.emit('sendWarning', { tile }, onAction);
    } else if (view.phase === 'move' && !view.you.moveSent && view.moveTiles.includes(tile)) {
      sound.play('move');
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
    setConnection(hadDisconnect ? 'Reconnected.' : '');
    const saved = loadSeat();
    if (!saved || !saved.code || !saved.token) {
      hadDisconnect = false;
      return;
    }
    setConnection('Rejoining your match…');
    socket.emit('rejoinRoom', saved, (result) => {
      hadDisconnect = false;
      if (!result || !result.ok) {
        clearSeat();
        showLobby();
        setConnection('');
        showError((result && result.error) || 'Could not rejoin that room.');
        return;
      }
      enterRoom(result);
      setConnection('Reconnected to your match.', 4000);
    });
  });

  socket.on('disconnect', () => {
    hadDisconnect = true;
    setConnection('Connection lost. Reconnecting…');
  });

  socket.on('connect_error', () => {
    showError('Could not connect to the server.');
    setConnection('Connection lost. Reconnecting…');
  });

  window.addEventListener('resize', () => {
    if (view) {
      board.resize();
    }
  });

  window.addEventListener('liars-reveal', () => {
    if (view) {
      renderResult(view);
    }
  });

  syncMuteButton();
  showLobby();
})();
