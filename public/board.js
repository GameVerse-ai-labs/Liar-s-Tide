import { createBoard as createVisualBoard } from './board3d.js';

function createBoard(canvas) {
  let inner = null;
  let pendingView = null;
  let stopped = false;

  const ready = createVisualBoard(canvas).then((board) => {
    inner = board;
    if (stopped) {
      board.stop();
      return board;
    }
    if (pendingView) {
      board.setView(pendingView);
    }
    return board;
  });

  return {
    ready,
    setView(next) {
      pendingView = next;
      if (inner) {
        inner.setView(next);
      }
    },
    resize() {
      if (inner) {
        inner.resize();
      }
    },
    tileAt(cssX, cssY) {
      return inner ? inner.tileAt(cssX, cssY) : null;
    },
    start() {
      if (inner) {
        inner.start();
      }
    },
    stop() {
      stopped = true;
      if (inner) {
        inner.stop();
      }
    },
    canvas() {
      return inner && inner.canvas ? inner.canvas : canvas;
    },
  };
}

window.LiarsBoard = { createBoard };
