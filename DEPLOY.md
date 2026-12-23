# Put Liar's Tide online

These notes are for running the game on a server that other computers and phones can reach. They do not deploy the game by themselves.

The game is one Node.js process. It serves the page, the match, and Socket.IO on the same port. Rooms live in that process memory. Player reports are saved in `data/reports.json`.

## What the server needs

- Node.js 18 or newer
- A writable disk for the `data/` folder
- One running copy of the game. Two copies do not share rooms.
- A public HTTP address. HTTPS is better when phones open the game.
- WebSocket traffic passed through to the Node process. The browser uses Socket.IO on the same host as the page.

## Start it

On the server:

```bash
npm install
npm start
```

The process listens on port 3000 unless `PORT` is set:

```bash
PORT=8080 npm start
```

Open the server address in a browser. One player creates a room. The other player opens the same address and joins with the 4-letter code.

`?webgl=0` still uses the 2D board.

## Keep reports across restarts

Reports are written to `data/reports.json` in the game folder. The folder is created when the first report is saved.

- Keep `data/` on persistent disk. A restart should reuse the same folder.
- The Node process must be allowed to write there.
- Do not run two game processes against two separate disks if you want one report list.
- Rooms are not saved. A restart clears open rooms and matches. Reports stay if `data/reports.json` is still there.

Open `/reports.html` on the same server to mark a report in progress, or to close it with the pull request link, merge commit, feature commit, and changed files.

## If a reverse proxy sits in front

Point the proxy at the Node port. Forward both normal HTTP requests and WebSocket upgrades for `/socket.io/`. If upgrades are blocked, the page may load and then fail to create or join a room.

## Check the online game

1. Open the public address on two devices, or in two browsers.
2. Create a room on one and join with the code on the other.
3. Play a warning and a move.
4. Send a feedback report, restart the server, and confirm the report is still on `/reports.html`.
5. Open the same address with `?webgl=0` and confirm the 2D board still loads.
