# Tangerine Turbo GP

A complete original kart racer in the browser: line up on the grid against
7 rivals, race **3 laps** through sunset coast, pine highlands and plum
dusk, grab item boxes, drift for boost, and take the chequered flag.

![Title and starting grid](screenshots/1-title-grid.jpg)

## How it plays

- **Three circuits**, unlocked in order: Tangerine Coast (gentle seafront
  bends), Mint Highlands (big climbs and hairpin drops), Plum Dusk Circuit
  (tight twilight S-bends). Best total times persist between visits.
- **A full race weekend in miniature**: starting grid with your kart 5th,
  countdown lights (hold accelerate for a launch boost), live position,
  lap counter, current/total/best-lap timing, standings with gaps, a
  minimap with every kart, and a results table with projected rival times.
- **Items from floating boxes** (eight rows per lap, weighted by position):
  Citrus Turbo, Triple Turbo, Bubble Shield and Peel Trap. Rivals pick up
  turbos and shields too, dodge your peels — or spin on them.
- **Driving feel**: centrifugal pull in bends, off-road slowdown and dust,
  kart-to-kart bumps, boost pads, and drift charging — hold Shift through
  a bend, release for a mini-turbo.
- **Rivals with intent**: each has a skill level, a wandering racing line,
  bend braking, overtaking moves and mild rubber-banding so the pack stays
  in sight without deciding the result.
- **Sound**: synthesised WebAudio engine and wind tied to speed, countdown
  beeps, item chimes, boost whooshes and a finish fanfare. `M` mutes.

![Item pickup on Tangerine Coast](screenshots/2-item-boost.jpg)
![Lap 2 on Mint Highlands, shield up](screenshots/3-highlands-lap2.jpg)
![Chequered flag and results](screenshots/4-finish-results.jpg)

## Controls

| Input | Action |
|---|---|
| W / ↑ | accelerate (hold at GO for a launch boost) |
| S / ↓ | brake |
| A D / ← → | steer |
| Space | use item |
| Shift | drift (release for boost) |
| Mouse | hold button to accelerate, move to steer; click item slot to use |
| Touch / pen | press and hold to accelerate, drag left/right to steer; tap item slot to use |
| Enter / click | to the grid, race again |
| P | pause · Esc title · M mute |

## Run it

Static files, fully offline, no network requests, no build step, no
dependencies:

```sh
node serve.ts
# then open http://localhost:8080
```

Or open `game/index.html` through any static file server. Node 22.18+ runs
the hand-in program:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

That copies `game/` and `screenshots/` to `out/` and writes
`out/dossier.json` with the vendored make.fun library.

## Layout

- `game/index.html` — the page; loads `game/src/main.js`
- `game/src/track.js` — circuits, segment tracks, scenery, minimap outlines
- `game/src/race.js` — pure race model (grid, laps, rivals, items, drift),
  plus an autopilot used for staged frames and tests
- `game/src/render.js` — builds a draw list per frame; the browser paints
  it on Canvas2D
- `game/src/audio.js` — WebAudio engine, wind and chimes
- `game/src/main.js` — input, loop, persistence, `?shot=` staged frames
- `tools/shots.mjs` + `tools/raster.py` — export staged frames from the
  game's own renderer and rasterise the screenshots
- `tools/test.mjs` — headless checks: the autopilot finishes all 3 laps on
  every circuit, items, countdown and renderer invariants hold
- `main.ts`, `vendor/makefun-game.ts` — the make.fun hand-in program and
  its vendored library

All art is drawn procedurally in code; the name, circuits, racers and items
are original.

[![make.fun · best-kart-racer-game-20261222-1600](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/1249800192/best-kart-racer-game/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/1249800192/best-kart-racer-game/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
