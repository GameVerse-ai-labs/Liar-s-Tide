(() => {
  const FILES = ['A', 'B', 'C', 'D', 'E'];
  const SHAKE_MS = 1100;
  const CRACK_MS = 700;
  const TILT_MS = 800;
  const SLIDE_MS = 1200;
  const SINK_MS = SHAKE_MS + CRACK_MS + TILT_MS + SLIDE_MS;

  function tileName(col, row) {
    return `${FILES[col]}${row + 1}`;
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function easeOut(t) {
    return 1 - (1 - t) * (1 - t);
  }

  function createBoard(canvas) {
    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reducedMotion = motionQuery.matches;
    let view = null;
    let committed = null;
    let layout = null;
    let raf = 0;
    let running = false;
    let lastRevealKey = null;
    let sinkAnims = [];
    let pendingView = null;

    function revealKey(next) {
      if (!next || !next.lastReveal) {
        return null;
      }
      const reveal = next.lastReveal;
      return [
        reveal.sunkNow.join(','),
        reveal.moves.join(','),
        reveal.roundWinner,
        reveal.matchWinner,
        reveal.replay,
        next.round,
        next.turn,
        next.scores.join('-'),
      ].join('|');
    }

    function snapshotFromView(next) {
      return {
        sunk: new Set((next && next.sunk) || []),
        youTile: next && next.you ? next.you.tile : null,
        opponentTile: next && next.opponent ? next.opponent.tile : null,
        seenThreat: next ? next.seenThreat : null,
        warningTiles: new Set((next && next.phase === 'warning' && next.warningTiles) || []),
        moveTiles: new Set((next && next.phase === 'move' && next.moveTiles) || []),
      };
    }

    function resizeCanvas() {
      const wrap = canvas.parentElement;
      const cssWidth = Math.max(260, Math.floor(wrap.clientWidth));
      const cssHeight = Math.round(cssWidth * 0.92);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.style.width = `${cssWidth}px`;
      canvas.style.height = `${cssHeight}px`;
      canvas.width = Math.floor(cssWidth * dpr);
      canvas.height = Math.floor(cssHeight * dpr);
      const tileW = Math.floor((cssWidth - 28) / 5.05);
      const tileH = Math.round(tileW * 0.52);
      const depth = Math.round(tileW * 0.42);
      const originX = cssWidth / 2;
      const originY = Math.round(cssHeight * 0.28);
      layout = { cssWidth, cssHeight, dpr, tileW, tileH, depth, originX, originY };
    }

    function isoCenter(col, row) {
      return {
        x: layout.originX + (col - row) * (layout.tileW / 2),
        y: layout.originY + (col + row) * (layout.tileH / 2),
      };
    }

    function pointInDiamond(px, py, cx, cy) {
      const dx = Math.abs(px - cx) / (layout.tileW / 2);
      const dy = Math.abs(py - cy) / (layout.tileH / 2);
      return dx + dy <= 1.02;
    }

    function tileAt(cssX, cssY) {
      if (!layout) {
        return null;
      }
      for (let sum = 8; sum >= 0; sum -= 1) {
        for (let col = 0; col < 5; col += 1) {
          const row = sum - col;
          if (row < 0 || row > 4) {
            continue;
          }
          const center = isoCenter(col, row);
          if (pointInDiamond(cssX, cssY, center.x, center.y)) {
            return tileName(col, row);
          }
        }
      }
      return null;
    }

    function drawSea(ctx, time) {
      const { cssWidth, cssHeight } = layout;
      const sky = ctx.createLinearGradient(0, 0, 0, cssHeight);
      sky.addColorStop(0, '#07111f');
      sky.addColorStop(0.45, '#0a1a33');
      sky.addColorStop(1, '#06101c');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, cssWidth, cssHeight);

      ctx.fillStyle = 'rgba(210, 224, 255, 0.55)';
      const stars = [
        [0.12, 0.1],
        [0.28, 0.07],
        [0.46, 0.12],
        [0.63, 0.06],
        [0.81, 0.11],
        [0.9, 0.18],
        [0.18, 0.2],
        [0.72, 0.16],
      ];
      stars.forEach(([sx, sy], index) => {
        const twinkle = reducedMotion ? 1 : 0.65 + 0.35 * Math.sin(time / 700 + index);
        ctx.globalAlpha = twinkle;
        ctx.beginPath();
        ctx.arc(sx * cssWidth, sy * cssHeight, 1.1, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.globalAlpha = 1;

      ctx.strokeStyle = 'rgba(86, 132, 184, 0.18)';
      ctx.lineWidth = 1.2;
      for (let i = 0; i < 5; i += 1) {
        const yBase = cssHeight * (0.62 + i * 0.07);
        ctx.beginPath();
        for (let x = 0; x <= cssWidth; x += 8) {
          const wave = reducedMotion ? 0 : Math.sin(x / 28 + time / 900 + i) * 3.2;
          const y = yBase + wave;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }

    function drawDiamond(ctx, cx, cy, fill) {
      ctx.beginPath();
      ctx.moveTo(cx, cy - layout.tileH / 2);
      ctx.lineTo(cx + layout.tileW / 2, cy);
      ctx.lineTo(cx, cy + layout.tileH / 2);
      ctx.lineTo(cx - layout.tileW / 2, cy);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    }

    function drawBlock(ctx, col, row, options) {
      const center = isoCenter(col, row);
      const shakeX = options.shakeX || 0;
      const tilt = options.tilt || 0;
      const sinkY = options.sinkY || 0;
      const alpha = options.alpha == null ? 1 : options.alpha;
      const cx = center.x + shakeX;
      const cy = center.y + sinkY;
      const tw = layout.tileW;
      const th = layout.tileH;
      const depth = layout.depth * (options.depthScale == null ? 1 : options.depthScale);

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(cx, cy);
      ctx.rotate(tilt);
      ctx.translate(-cx, -cy);

      ctx.beginPath();
      ctx.moveTo(cx - tw / 2, cy);
      ctx.lineTo(cx, cy + th / 2);
      ctx.lineTo(cx, cy + th / 2 + depth);
      ctx.lineTo(cx - tw / 2, cy + depth);
      ctx.closePath();
      ctx.fillStyle = options.left;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(cx + tw / 2, cy);
      ctx.lineTo(cx, cy + th / 2);
      ctx.lineTo(cx, cy + th / 2 + depth);
      ctx.lineTo(cx + tw / 2, cy + depth);
      ctx.closePath();
      ctx.fillStyle = options.right;
      ctx.fill();

      drawDiamond(ctx, cx, cy, options.top);
      ctx.strokeStyle = 'rgba(8, 16, 28, 0.45)';
      ctx.lineWidth = 1;
      ctx.stroke();

      if (options.cracks) {
        ctx.strokeStyle = 'rgba(255, 236, 196, 0.95)';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(cx - tw * 0.2, cy - th * 0.1);
        ctx.lineTo(cx - tw * 0.03, cy + th * 0.05);
        ctx.lineTo(cx + tw * 0.1, cy - th * 0.03);
        ctx.moveTo(cx + tw * 0.02, cy + th * 0.02);
        ctx.lineTo(cx + tw * 0.22, cy + th * 0.18);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(42, 24, 12, 0.9)';
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }

      ctx.restore();
      return { cx, cy };
    }

    function drawTileLabel(ctx, col, row, color) {
      const center = isoCenter(col, row);
      const label = tileName(col, row);
      ctx.save();
      ctx.font = `700 ${Math.max(13, Math.round(layout.tileW * 0.24))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = 'rgba(8, 16, 14, 0.7)';
      ctx.strokeText(label, center.x, center.y + layout.tileH * 0.34);
      ctx.fillStyle = color || '#132016';
      ctx.fillText(label, center.x, center.y + layout.tileH * 0.34);
      ctx.restore();
    }

    function drawRipples(ctx, col, row, progress) {
      const center = isoCenter(col, row);
      ctx.save();
      for (let i = 0; i < 3; i += 1) {
        const t = clamp(progress - i * 0.12, 0, 1);
        if (t <= 0) continue;
        ctx.strokeStyle = `rgba(164, 206, 232, ${0.45 * (1 - t)})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.ellipse(
          center.x,
          center.y + layout.tileH * 0.35,
          layout.tileW * (0.18 + t * 0.42),
          layout.tileH * (0.16 + t * 0.34),
          0,
          0,
          Math.PI * 2
        );
        ctx.stroke();
      }
      ctx.restore();
    }

    function drawHoodedFigure(ctx, col, row, lantern, sinkOffset) {
      if (col == null) {
        return;
      }
      const center = isoCenter(col, row);
      const x = center.x;
      const y = center.y - layout.tileH * 0.08 + (sinkOffset || 0);
      const scale = layout.tileW / 58;

      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, scale);

      ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
      ctx.beginPath();
      ctx.ellipse(0, 16, 10, 3.4, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#1a2233';
      ctx.beginPath();
      ctx.moveTo(0, -16);
      ctx.quadraticCurveTo(12, -10, 11, 12);
      ctx.lineTo(-11, 12);
      ctx.quadraticCurveTo(-12, -10, 0, -16);
      ctx.fill();

      ctx.fillStyle = '#121826';
      ctx.beginPath();
      ctx.arc(0, -12, 7.2, Math.PI, 0);
      ctx.quadraticCurveTo(7, -4, 0, -2);
      ctx.quadraticCurveTo(-7, -4, -7.2, -12);
      ctx.fill();

      ctx.fillStyle = '#0b1018';
      ctx.beginPath();
      ctx.ellipse(0, -9, 3.4, 3.8, 0, 0, Math.PI * 2);
      ctx.fill();

      const glow = ctx.createRadialGradient(11, 2, 1, 11, 2, 13);
      glow.addColorStop(0, lantern === 'amber' ? 'rgba(255, 196, 92, 0.95)' : 'rgba(255, 122, 112, 0.95)');
      glow.addColorStop(1, 'rgba(255, 160, 80, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(11, 2, 13, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = lantern === 'amber' ? '#f0b24a' : '#ef6f66';
      ctx.beginPath();
      if (ctx.roundRect) {
        ctx.roundRect(8.2, -1.5, 6.2, 8.2, 1.4);
      } else {
        ctx.rect(8.2, -1.5, 6.2, 8.2);
      }
      ctx.fill();
      ctx.strokeStyle = '#f6e2b8';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.restore();
    }

    function tileColors(tile, state, sinking) {
      if (sinking || state.sunk.has(tile)) {
        return {
          top: '#3d4d3a',
          left: '#243028',
          right: '#2d3b32',
          label: '#d5ddd0',
        };
      }
      if (state.seenThreat === tile) {
        return {
          top: '#d7b15a',
          left: '#8a6a2c',
          right: '#b0893d',
          label: '#2a1d08',
        };
      }
      if (state.moveTiles.has(tile) || state.warningTiles.has(tile)) {
        return {
          top: '#8fb7a0',
          left: '#3f6754',
          right: '#5b8770',
          label: '#102018',
        };
      }
      return {
        top: '#7d9a72',
        left: '#3d5340',
        right: '#547056',
        label: '#132016',
      };
    }

    function sinkStateFor(tile, now) {
      const anim = sinkAnims.find((entry) => entry.tile === tile);
      if (!anim) {
        return null;
      }
      if (reducedMotion) {
        return { done: true, shakeX: 0, tilt: 0, sinkY: 18, alpha: 0, cracks: true, depthScale: 0.2, ripple: 1 };
      }
      const elapsed = now - anim.start;
      if (elapsed < SHAKE_MS) {
        return {
          done: false,
          shakeX: Math.sin(elapsed / 28) * 3.4,
          tilt: 0,
          sinkY: 0,
          alpha: 1,
          cracks: false,
          depthScale: 1,
          ripple: 0,
        };
      }
      if (elapsed < SHAKE_MS + CRACK_MS) {
        return {
          done: false,
          shakeX: 0,
          tilt: 0,
          sinkY: 0,
          alpha: 1,
          cracks: true,
          depthScale: 1,
          ripple: 0,
        };
      }
      if (elapsed < SHAKE_MS + CRACK_MS + TILT_MS) {
        const t = (elapsed - SHAKE_MS - CRACK_MS) / TILT_MS;
        return {
          done: false,
          shakeX: 0,
          tilt: 0.28 * t,
          sinkY: 4 * t,
          alpha: 1,
          cracks: true,
          depthScale: 1,
          ripple: 0.2,
        };
      }
      const t = clamp((elapsed - SHAKE_MS - CRACK_MS - TILT_MS) / SLIDE_MS, 0, 1);
      return {
        done: t >= 1,
        shakeX: 0,
        tilt: 0.28 + 0.2 * t,
        sinkY: 4 + easeOut(t) * (layout.depth + 26),
        alpha: 1 - t * 0.85,
        cracks: true,
        depthScale: 1 - t * 0.55,
        ripple: t,
      };
    }

    function parseTile(tile) {
      if (!tile) return null;
      return { col: FILES.indexOf(tile[0]), row: Number(tile[1]) - 1 };
    }

    function drawScene(now) {
      if (!layout) {
        resizeCanvas();
      }
      const ctx = canvas.getContext('2d');
      ctx.setTransform(layout.dpr, 0, 0, layout.dpr, 0, 0);
      ctx.clearRect(0, 0, layout.cssWidth, layout.cssHeight);
      drawSea(ctx, now);

      const state = committed || snapshotFromView(view);
      const sinkingTiles = new Set(sinkAnims.map((entry) => entry.tile));

      for (let sum = 0; sum <= 8; sum += 1) {
        for (let col = 0; col < 5; col += 1) {
          const row = sum - col;
          if (row < 0 || row > 4) continue;
          const tile = tileName(col, row);
          const sinking = sinkStateFor(tile, now);
          if (state.sunk.has(tile) && !sinkingTiles.has(tile)) {
            const center = isoCenter(col, row);
            ctx.fillStyle = 'rgba(10, 28, 48, 0.55)';
            ctx.beginPath();
            ctx.ellipse(center.x, center.y + 6, layout.tileW * 0.28, layout.tileH * 0.22, 0, 0, Math.PI * 2);
            ctx.fill();
            continue;
          }
          const colors = tileColors(tile, state, Boolean(sinking));
          drawBlock(ctx, col, row, {
            ...colors,
            shakeX: sinking ? sinking.shakeX : 0,
            tilt: sinking ? sinking.tilt : 0,
            sinkY: sinking ? sinking.sinkY : 0,
            alpha: sinking ? sinking.alpha : 1,
            cracks: sinking ? sinking.cracks : false,
            depthScale: sinking ? sinking.depthScale : 1,
          });
          if (sinking && sinking.ripple > 0) {
            drawRipples(ctx, col, row, sinking.ripple);
          }
        }
      }

      const you = parseTile(state.youTile);
      const them = parseTile(state.opponentTile);
      const figures = [];
      if (you) figures.push({ ...you, lantern: 'amber', tile: state.youTile });
      if (them) figures.push({ ...them, lantern: 'coral', tile: state.opponentTile });
      figures.sort((a, b) => a.col + a.row - (b.col + b.row));
      figures.forEach((figure, index) => {
        const sinking = sinkStateFor(figure.tile, now);
        const offsetX = you && them && you.col === them.col && you.row === them.row ? (index === 0 ? -8 : 8) : 0;
        ctx.save();
        ctx.translate(offsetX, 0);
        drawHoodedFigure(
          ctx,
          figure.col,
          figure.row,
          figure.lantern,
          sinking ? sinking.sinkY * 0.35 : 0
        );
        ctx.restore();
      });

      for (let row = 0; row < 5; row += 1) {
        for (let col = 0; col < 5; col += 1) {
          const tile = tileName(col, row);
          const sinking = sinkStateFor(tile, now);
          if (state.sunk.has(tile) && !sinkAnims.some((entry) => entry.tile === tile)) {
            continue;
          }
          if (sinking && sinking.alpha < 0.35) {
            continue;
          }
          const colors = tileColors(tile, state, Boolean(sinking));
          drawTileLabel(ctx, col, row, colors.label);
        }
      }

      if (sinkAnims.length && sinkAnims.every((entry) => {
        const stateForTile = sinkStateFor(entry.tile, now);
        return stateForTile && stateForTile.done;
      })) {
        sinkAnims = [];
        document.body.dataset.revealBusy = '0';
        window.dispatchEvent(new Event('liars-reveal'));
        if (pendingView) {
          committed = snapshotFromView(pendingView);
          pendingView = null;
        }
      }
    }

    function loop(now) {
      if (!running) {
        return;
      }
      drawScene(now);
      const needsMotion = !reducedMotion || sinkAnims.length > 0;
      if (needsMotion) {
        raf = requestAnimationFrame(loop);
      } else {
        raf = 0;
      }
    }

    function start() {
      running = true;
      resizeCanvas();
      if (!raf) {
        raf = requestAnimationFrame(loop);
      }
    }

    function stop() {
      running = false;
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    }

    function setView(next) {
      view = next;
      const key = revealKey(next);
      if (!committed) {
        committed = snapshotFromView(next);
        lastRevealKey = key;
        start();
        return;
      }

      if (
        key &&
        key !== lastRevealKey &&
        next.lastReveal &&
        next.lastReveal.sunkNow.length &&
        next.lastReveal.sunkNow.every((tile) => (next.sunk || []).includes(tile))
      ) {
        lastRevealKey = key;
        const previous = committed;
        committed = {
          sunk: new Set(
            [...previous.sunk].filter((tile) => !next.lastReveal.sunkNow.includes(tile))
          ),
          youTile: next.lastReveal.moves[next.you.seat],
          opponentTile: next.lastReveal.moves[next.opponent.seat],
          seenThreat: null,
          warningTiles: new Set(),
          moveTiles: new Set(),
        };
        pendingView = next;
        const startAt = performance.now();
        sinkAnims = next.lastReveal.sunkNow.map((tile) => ({ tile, start: startAt }));
        document.body.dataset.revealBusy = '1';
        window.dispatchEvent(new Event('liars-reveal'));
        if (reducedMotion) {
          sinkAnims = [];
          committed = snapshotFromView(next);
          pendingView = null;
          document.body.dataset.revealBusy = '0';
          window.dispatchEvent(new Event('liars-reveal'));
        }
        start();
        return;
      }

      lastRevealKey = key;
      if (!sinkAnims.length) {
        committed = snapshotFromView(next);
      } else {
        pendingView = next;
      }
      start();
    }

    function resize() {
      resizeCanvas();
      if (running && !raf) {
        raf = requestAnimationFrame(loop);
      } else if (!running) {
        drawScene(performance.now());
      }
    }

    motionQuery.addEventListener('change', () => {
      reducedMotion = motionQuery.matches;
      if (reducedMotion && sinkAnims.length && pendingView) {
        sinkAnims = [];
        committed = snapshotFromView(pendingView);
        pendingView = null;
        document.body.dataset.revealBusy = '0';
        window.dispatchEvent(new Event('liars-reveal'));
      }
      start();
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (raf) {
          cancelAnimationFrame(raf);
          raf = 0;
        }
      } else if (running) {
        start();
      }
    });

    return {
      setView,
      resize,
      tileAt,
      start,
      stop,
    };
  }

  window.LiarsBoard2D = { createBoard };
})();
