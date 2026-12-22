# Liar's Tide

Stage 1 is a private two-player room and a plain 5x5 board labeled A1 to E5.

## Run locally

```bash
npm install
npm start
```

Open [http://localhost:3000](http://localhost:3000).

## Test in two browser tabs

1. Start the server and open two tabs at [http://localhost:3000](http://localhost:3000).
2. In tab 1, click **Create room**. Note the 4-letter code. The board should appear, with a wait message.
3. In tab 2, enter that code and click **Join room**. Both tabs should show the same code, the 5x5 board, and that both players are in the room.
4. In a third tab, join the same code. You should see **That room is full.**
5. In another tab, join with a made-up code such as `ZZZZ`. You should see **No room found with that code.**

Rooms live in memory. Restarting the server clears them.
