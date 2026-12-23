# Liar's Tide

A two-player browser game. Create a private room, share the 4-letter code, and play until one player wins 2 rounds.

## Run locally

```bash
npm install
npm start
```

Open [http://localhost:3000](http://localhost:3000).

## Run the tests

```bash
npm test
```

The tests cover the match rules and check that hidden information is not sent to the wrong player.

## See the restyled board in two browser tabs

1. Start the server and open two tabs at [http://localhost:3000](http://localhost:3000).
2. In tab 1, click **Create room**. In tab 2, join with the 4-letter code.
3. Both tabs should show an isometric island of chunky blocks in a dark navy sea, with hooded figures holding amber and coral lanterns.
4. Play a turn. After both moves, the sinking tiles shake for half a second, crack, tilt, and slide underwater with ripples.
5. If the device uses reduced motion, the sink animation is skipped and the tile is gone without shaking.

## Play a match in two browser tabs

1. Start the server and open two tabs at [http://localhost:3000](http://localhost:3000).
2. Read **How to play** if you want the short rules.
3. In tab 1, click **Create room**. Note the 4-letter code.
4. In tab 2, enter that code and click **Join room**. The match starts. Tab 1 is A1 and tab 2 is E5.
5. Each tab shows the phase, timer, score as You vs Opponent, and what to do next. You only see the tile threatening your opponent.
6. In each tab, send a warning by tapping a highlighted tile or a **Warn** button.
7. After both warnings appear, move or stay. Moves stay hidden until both players have chosen.
8. The tiles shake, crack, and sink into the night sea. Warnings are marked true or a lie, and the next turn or round begins.
9. First to 2 round wins takes the match. Both players can offer a rematch.

Wrong codes still show **No room found with that code.** A third join still shows **That room is full.**

If a player disconnects, the match pauses for 60 seconds so they can rejoin the same tab. After that, the other player wins.

Rooms live in memory. Restarting the server clears them.
