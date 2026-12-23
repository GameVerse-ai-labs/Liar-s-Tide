'use strict';

const FILES = ['A', 'B', 'C', 'D', 'E'];
const START_TILES = ['A1', 'E5'];
const WARNING_MS = 30000;
const MOVE_MS = 20000;
const DISCONNECT_MS = 60000;
const RESULT_MS = 12000;
const WINS_NEEDED = 2;

function allTiles() {
  const tiles = [];
  for (let row = 0; row < 5; row += 1) {
    for (let col = 0; col < 5; col += 1) {
      tiles.push(formatTile(col, row));
    }
  }
  return tiles;
}

function formatTile(col, row) {
  return `${FILES[col]}${row + 1}`;
}

function parseTile(tile) {
  if (typeof tile !== 'string' || tile.length !== 2) {
    return null;
  }
  const col = FILES.indexOf(tile[0]);
  const row = Number(tile[1]) - 1;
  if (col < 0 || row < 0 || row > 4) {
    return null;
  }
  return { col, row };
}

function isTile(tile) {
  return parseTile(tile) !== null;
}

function neighbors(tile) {
  const parsed = parseTile(tile);
  if (!parsed) {
    return [];
  }
  const out = [];
  for (let row = parsed.row - 1; row <= parsed.row + 1; row += 1) {
    for (let col = parsed.col - 1; col <= parsed.col + 1; col += 1) {
      if (col >= 0 && col < 5 && row >= 0 && row < 5) {
        out.push(formatTile(col, row));
      }
    }
  }
  return out;
}

function reach(tile, sunk) {
  const sunkSet = sunk instanceof Set ? sunk : new Set(sunk || []);
  return neighbors(tile).filter((candidate) => !sunkSet.has(candidate));
}

module.exports = {
  FILES,
  START_TILES,
  WARNING_MS,
  MOVE_MS,
  DISCONNECT_MS,
  RESULT_MS,
  WINS_NEEDED,
  allTiles,
  formatTile,
  parseTile,
  isTile,
  neighbors,
  reach,
};
