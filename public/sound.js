(() => {
  const STORE_KEY = 'liars-tide-muted';
  let ctx = null;
  let muted = localStorage.getItem(STORE_KEY) === '1';

  function context() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
      return null;
    }
    if (!ctx) {
      ctx = new AudioCtx();
    }
    if (ctx.state === 'suspended') {
      ctx.resume();
    }
    return ctx;
  }

  function tone(freq, duration, type, gainValue, delay) {
    const audio = context();
    if (!audio || muted) {
      return;
    }
    const start = audio.currentTime + (delay || 0);
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(gainValue || 0.05, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  const sounds = {
    unlock() {
      context();
    },
    warn() {
      tone(520, 0.12, 'triangle', 0.04);
    },
    move() {
      tone(340, 0.14, 'sine', 0.045);
    },
    sink() {
      tone(180, 0.28, 'sawtooth', 0.03);
      tone(120, 0.36, 'sine', 0.035, 0.08);
    },
    win() {
      tone(523, 0.16, 'triangle', 0.05);
      tone(659, 0.18, 'triangle', 0.05, 0.14);
      tone(784, 0.24, 'triangle', 0.05, 0.28);
    },
    lose() {
      tone(330, 0.2, 'sine', 0.045);
      tone(247, 0.28, 'sine', 0.04, 0.16);
    },
  };

  function play(name) {
    if (sounds[name]) {
      sounds[name]();
    }
  }

  function setMuted(next) {
    muted = Boolean(next);
    localStorage.setItem(STORE_KEY, muted ? '1' : '0');
  }

  window.LiarsSound = {
    unlock() {
      context();
    },
    play,
    setMuted,
    isMuted() {
      return muted;
    },
  };
})();
