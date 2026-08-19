# Breakout — Powerup Edition

An HTML5 Canvas Breakout clone with a full powerup system, brick variety, juice, and a local 2-player versus mode (including a CPU opponent). No build step, no dependencies — just open `index.html` in a browser.

## Play

Open `index.html` directly, or serve the folder locally:

```bash
python3 -m http.server 5173
```

then visit `http://localhost:5173`.

## Project structure

```
index.html    markup only
css/style.css all styling
js/game.js    all game logic, organized into commented sections
              (config, state, input, physics, powerups, rendering, game loop, UI)
```

Plain `<script src>`/`<link>` includes, not ES modules — so `index.html` still works opened straight from disk, no server or build step required.

## Modes

- **1 Player** — classic Breakout: clear the brick grid, don't lose all your lives.
- **vs CPU** — versus rules, but P2 is a bot opponent.
- **2 Player** — local split-keyboard versus. P1 (bottom paddle): `←`/`→` + `Space`. P2 (top paddle): `A`/`D` + `W`. Both players share one brick grid in the middle and score by getting the ball past the other's paddle — first to 500 wins.

## Controls

- **Move**: mouse, arrow keys, or drag (touch)
- **Launch / release sticky ball / fire laser**: click, tap, or `Space`
- **Pause / menu**: `P` or `Esc`
- **Mute**: `M`

## Features

- Paddle bounce angle driven by hit position plus paddle velocity, with a ball-speed cap and dt clamping to avoid tunneling
- Multi-hit and explosive (chain-reacting) bricks
- Powerups: multi-ball, paddle grow/shrink, slow/fast ball, sticky paddle, laser paddle, extra life, fireball (piercing), score×2
- Combo multiplier that climbs with every hit and resets only on death (or a conceded point in versus)
- Particles, screen shake, ball trails, and Web Audio sound — all synthesized, no external assets
- High score saved to `localStorage`
