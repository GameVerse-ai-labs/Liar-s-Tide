# Liar's Tide

A two-player browser game. Create a private room, share the 4-letter code, and play until one player wins 2 rounds.

## Run locally

On a Mac or on Linux, in a terminal:

```bash
npm install
npm start
```

Open [http://localhost:3000](http://localhost:3000).

On Windows, open Command Prompt and run:

```bat
cd Liar-s-Tide
git checkout main
git pull
npm.cmd install
npm.cmd start
```

Then open [http://localhost:3000](http://localhost:3000). Use a path to the `Liar-s-Tide` folder if Command Prompt is not already beside it.

To run the game on a server other computers can reach, follow [DEPLOY.md](DEPLOY.md).

## Run the tests

```bash
npm test
```

The tests cover the match rules and check that hidden information is not sent to the wrong player.

The board uses Three.js and the models in `public/models/` when WebGL is available. If WebGL is off, including `?webgl=0`, the same match uses the 2D board.

## Regenerate the Blender models

The models are loaded by the 3D board.

The stage 1 grass tile and hooded figure stay as they are:

```bash
sh blender/setup.sh
blender/.venv/bin/python blender/build_grass_tile.py
blender/.venv/bin/python blender/build_hooded_figure.py
```

The remaining tiles, cracked tiles, bottle, scroll, and props are rebuilt with:

```bash
blender/.venv/bin/python blender/build_all.py
```

If `blender/.venv` is missing, `setup.sh` tries an official Linux build, then apt, then the `bpy` package with Python 3.13. On this workspace the working runtime is `bpy` 5.3.1.

The scripts write models under `public/models/` and previews under `blender/previews/`, including `blender/previews/all-models.png`.

The figure uses materials named `Cloak` and `Lantern`, so those colors can be changed later. Its animations are `idle`, `hop`, and `sink`. The bottle and scroll are separate models. Props stay low and small so they do not cover a player or a tile label.

## See the 3D board in two browser tabs

1. Start the server and open two tabs at [http://localhost:3000](http://localhost:3000).
2. In tab 1, click **Create room**. In tab 2, join with the 4-letter code.
3. Both tabs should show a night island of sand, grass, and stone tiles, with hooded figures holding amber and coral lanterns. Labels read You and Opponent.
4. Highlighted tiles are the ones you can warn or move to. The tile threatening your opponent has a red glow.
5. After both warnings, a bottle and scroll appear with the warning text. After both moves, the screen dims, both figures hop, then pause. Sinking tiles shake, crack, tilt, and slide underwater with ripples and bubbles. A figure standing on a sinking tile sinks, and that lantern fades.
6. If a round ends, a winner screen says who won and who lost. It stays up for several seconds, then the next round starts. A tied sink says the round will be replayed.
7. As more tiles sink, the waves and sky get stormier.
8. Open [http://localhost:3000/?webgl=0](http://localhost:3000/?webgl=0) to use the 2D board.
9. If the device uses reduced motion, hops and sinking snap to the result without the long animation.

## Play a match in two browser tabs

1. Start the server and open two tabs at [http://localhost:3000](http://localhost:3000).
2. Read **How to play** if you want the short rules.
3. In tab 1, click **Create room**. Note the 4-letter code.
4. In tab 2, enter that code and click **Join room**. The match starts. Tab 1 is A1 and tab 2 is E5.
5. Each tab shows the phase, timer, score as You vs Opponent, and what to do next. You only see the tile threatening your opponent.
6. In each tab, send a warning by tapping a highlighted tile or a **Warn** button.
7. After both warnings appear, move or stay. Moves stay hidden until both players have chosen.
8. The tiles shake, crack, and sink into the night sea. Warnings are marked true or a lie. If the round ends, the winner screen stays up before the next round begins.
9. First to 2 round wins takes the match. Both players can offer a rematch.

Wrong codes still show **No room found with that code.** A third join still shows **That room is full.**

If a player disconnects, the match pauses for 60 seconds so they can rejoin the same tab. After that, the other player wins. The page shows when the connection drops, when it is rejoining, and how long the pause has left.

Use **Sound on** or **Sound off** to mute the warning, move, sink, and win or lose sounds. On a phone, the match buttons stay large enough to tap, and the board uses the screen width.

Rooms live in memory. Restarting the server clears them.

The **Feedback** button stays in the bottom left on every screen. A player can send a name, a kind (bug, feature idea, or other), and a short description. The page then says the report was received. Reports are saved in `data/reports.json`, so a server restart does not erase them. Each report has an id, player name, kind, description, status, and time. New reports start as open.

Open [http://localhost:3000/reports.html](http://localhost:3000/reports.html) to mark a report in progress, or to close it with the pull request link, merge commit, feature commit, and changed files.
