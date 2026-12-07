// Rubik's Cube solver for make.fun's "Build the best Rubik's Cube solver, 6 December 2026".
//
// Strategy: Herbert Kociemba's two-phase algorithm (the vendored engine in twophase.mjs,
// make.fun's two-phase 1.0.0, MIT — see NOTICE), searched far harder than the house
// baseline, which stops at its FIRST solution of at most 22 moves in a single view:
//
//   - Six views of every cube: the three choices of phase-2 axis (U/D, R/L, F/B),
//     each solved directly and via the inverse cube. A view is reached by conjugating
//     the cube by a whole-cube rotation (R * cube * R^-1), which is a symmetry of the
//     cube group, so the conjugate is a valid cube and its solution maps back through
//     the rotation's face map. The inverse cube is solved too: a solution S of the
//     inverse cube gives a solution of the original by reversing S and inverting
//     each move. The shortest solution over all six views wins.
//   - Each view is searched with a fixed NODE budget (never the clock), so two runs
//     of the program write the same bytes. The search keeps every shorter solution
//     it finds until the budget is spent, instead of stopping at the first one.
//   - A fast first-solution fallback guarantees every instance is answered even if
//     a view's budget runs out before it finds anything.
//
// Deterministic: node budgets only, no wall clock, no randomness, no network, no
// reads outside /input and /bot. One run over the set's 10 instances.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, moveName } from './cube.mjs';
import { initTables, solve } from './twophase.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Search nodes spent on each of the six views of one cube. At ~18M nodes a second
// this is about 3 seconds a cube, ~29 seconds for the set, inside the 60 second wall
// with room for a slower sandbox and a harder final draw.
const NODES_PER_VIEW = 8000000;

// Whole-cube rotations, as cubie data (cp/co/ep/eo) with the face map each rotation
// applies (old face -> new face). Derived from the cube's 3D facelet geometry and
// verified: rotating a cube and rotating it back returns the original, and a
// solution of the conjugate R * cube * R^-1 maps back through faceMap to a solution
// of the cube. UD is the identity (the solver's own axis); RL turns the R/L pair
// into the phase-2 axis; FB turns the F/B pair into it.
const ROTATIONS = [
  {
    name: 'UD',
    cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    faceMap: [0, 1, 2, 3, 4, 5],
  },
  {
    name: 'RL',
    cp: [4, 0, 3, 7, 5, 1, 2, 6], co: [1, 2, 1, 2, 2, 1, 2, 1],
    ep: [4, 8, 0, 11, 6, 9, 2, 10, 5, 1, 3, 7], eo: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    faceMap: [4, 0, 2, 1, 3, 5],
  },
  {
    name: 'FB',
    cp: [3, 2, 6, 7, 0, 1, 5, 4], co: [2, 1, 2, 1, 1, 2, 1, 2],
    ep: [11, 3, 10, 7, 8, 1, 9, 5, 0, 2, 6, 4], eo: [0, 1, 0, 1, 0, 1, 0, 1, 0, 0, 0, 0],
    faceMap: [2, 1, 3, 5, 4, 0],
  },
];

function cubeFrom(o) {
  const c = new Cube();
  c.cp = o.cp.slice(); c.co = o.co.slice();
  c.ep = o.ep.slice(); c.eo = o.eo.slice();
  return c;
}

// The inverse of a cube state: inv * cube is solved.
function invertCube(c) {
  const inv = new Cube();
  for (let i = 0; i < 8; i++) { inv.cp[c.cp[i]] = i; inv.co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { inv.ep[c.ep[i]] = i; inv.eo[c.ep[i]] = c.eo[i]; }
  return inv;
}

// The conjugate R * cube * R^-1: the cube seen with another pair of faces as U/D.
function conjugate(cube, r, ri) {
  return r.clone().cornerMultiply(cube).edgeMultiply(cube).cornerMultiply(ri).edgeMultiply(ri);
}

// A move of the conjugate, back in the original cube's frame: face f -> faceMap[f].
function mapMoves(moves, faceMap) {
  return moves.map((m) => faceMap[(m / 3) | 0] * 3 + (m % 3));
}

function invertMove(m) {
  const p = m % 3;
  return ((m / 3) | 0) * 3 + (p === 0 ? 2 : p === 2 ? 0 : 1);
}

const ROT = ROTATIONS.map((o) => ({ name: o.name, r: cubeFrom(o), ri: invertCube(cubeFrom(o)), faceMap: o.faceMap }));

initTables();

for (const id of readdirSync(I).sort()) {
  let best = null;
  try {
    const cube = Cube.fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
    if (cube !== null) {
      // Fallback: a first solution of at most 22 moves, so the instance is always answered.
      const fb = solve(cube, { maxLength: 22, first: true });
      if (fb.moves) best = fb.moves;
      if (best === null) {
        const fb2 = solve(cube, { maxLength: 30, first: true });
        if (fb2.moves) best = fb2.moves;
      }
      // Six views: three axes, each direct and via the inverse cube.
      for (const rot of ROT) {
        for (const inv of [false, true]) {
          const base = inv ? invertCube(cube) : cube;
          const target = conjugate(base, rot.r, rot.ri);
          const found = solve(target, { maxLength: 22, nodes: NODES_PER_VIEW });
          if (found.moves) {
            let cand = mapMoves(found.moves, rot.faceMap);
            if (inv) cand = cand.reverse().map(invertMove);
            if (cube.clone().apply(cand).isSolved() && (best === null || cand.length < best.length)) best = cand;
          }
        }
      }
    }
  } catch {
    // Never let one instance fail the run; an empty answer scores 0 for it alone.
    best = best ?? null;
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), (best ?? []).map(moveName).join(' ') + '\n');
}
