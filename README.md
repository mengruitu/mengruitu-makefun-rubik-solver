# Rubik's Cube solver — make.fun bounty, 6 December 2026

A 3×3 Rubik's Cube solver that answers 10 scrambled cubes in one run
(`node main.ts`, Node 22, no network, no install step), as short as it can
in the half-turn metric.

## How it works

The search engine is Herbert Kociemba's two-phase algorithm as make.fun's own
two-phase 1.0.0 implements it (`twophase.mjs`, `cube.mjs`, MIT — see `NOTICE`),
with its move and pruning tables built at run time. The driver in `main.ts`
is original, and it searches far harder than the house baseline, which stops
at its first solution of at most 22 moves in a single view:

- **Six views of every cube.** The three choices of phase-2 axis (U/D, R/L,
  F/B), each solved directly and via the inverse cube. A view is reached by
  conjugating the cube by a whole-cube rotation (`R * cube * R^-1`), a symmetry
  of the cube group, so the conjugate is a valid cube and its solution maps
  back through the rotation's face map. A solution of the inverse cube gives a
  solution of the original by reversing it and inverting each move. The
  shortest solution over all six views wins.
- **Node-budgeted search, never the clock.** Each view gets a fixed 8,000,000
  search nodes and keeps every shorter solution it finds until the budget is
  spent, so two runs write the same bytes. A fast first-solution fallback
  guarantees every instance is answered.

Practice set (kit): average solution 19.1 moves, score **700,906** of 1,000,000,
against the house baseline's 585,405 (average 21.7 moves). About 29 seconds
for the set of 10, inside the 60-second wall.

## Layout

- `main.ts` — the driver: reads `/input/<id>/cube.txt`, writes
  `/output/<id>/solution.txt`.
- `twophase.mjs`, `cube.mjs` — the two-phase engine and cube model (MIT,
  vendored from the competition kit; see `NOTICE`).
- `LICENSE` (MIT), `NOTICE` — licences and attribution.

## Run it

```
MAKEFUN_INPUT_DIR=<kit>/practice/input MAKEFUN_OUTPUT_DIR=<out> node main.ts
```
