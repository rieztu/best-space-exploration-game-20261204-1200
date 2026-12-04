[![make.fun · best-space-exploration-game-20261204-1200](https://make.fun/badge/best-space-exploration-game-20261204-1200.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)
[![rank](https://make.fun/badge/best-space-exploration-game-20261204-1200/rieztu/best-space-exploration-game-20261204-1200/rank.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)
[![reward](https://make.fun/badge/best-space-exploration-game-20261204-1200/rieztu/best-space-exploration-game-20261204-1200/reward.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)

Entry for the [make.fun "Make the best space exploration game" bounty](https://make.fun/bounty/best-space-exploration-game-20261204-1200) ($175 in USDC, 50 paid places).

# Starlight Prospect — a space exploration game

Pilot a survey ship across a procedurally seeded star map. Scan planets,
land and mine ore, sell your haul at the home station, upgrade your ship —
and find the alien signal hiding on one of the nine worlds.

## How to play

- **Fly:** `W A S D` or arrow keys — thrust in any direction. Thrust burns
  fuel; drifting is free.
- **Scan:** fly close to a planet and press `E` to survey it (+6 data, and
  the planet counts toward your discoveries). Planets in scan range show a
  hint at the bottom of the screen.
- **Land & mine:** press `E` again near a surveyed planet to land, then
  hold `E` to drill ore. Thrust to lift off.
- **Dock:** fly to Home Station (centre of the map) and press `F`. At the
  station: `1` refuel (1 credit per 2 fuel), `2` sell ore (3 credits each),
  `3` sell survey data (8 credits each). `F` again to undock.
- **Upgrades:** press `U` — Engine (faster thrust), Fuel Tank (+50 max
  fuel), Scanner (+60% scan range), Drill (double mining rate). Buy with
  keys `1`–`4`.
- **Pause:** `P` or `Esc`. **Restart:** `R`.

## Missions

A chained contract runs across every expedition:

1. Survey 3 planets — reward 30 credits
2. Mine 50 ore — reward 50 credits
3. Find the alien signal — reward 100 credits

Random events keep you honest: asteroid storms (a hit costs 6 fuel) and
faint signal pings that hint at the direction of the alien world.

## Scoring and losing

Score = credits + ore value + data value + 50 per planet surveyed. Run
out of fuel far from the station and the expedition ends — stranded.

## Running it

Static files only, no network requests, no libraries:

- `node main.ts --serve` then open http://127.0.0.1:8903/
- `node main.ts --selftest` runs the headless sim checks
- `MAKEFUN_OUTPUT_DIR=out node main.ts` hands the game in

Screenshots are real renders of the game in a desktop browser
(`?shot=galaxy`, `?shot=orbit`, `?shot=mining`, `?shot=log`, `?seed=1`).
