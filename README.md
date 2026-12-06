# rubiks-cube-solver

[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/zhuhuibin1986-blip/rubiks-cube-solver-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/zhuhuibin1986-blip/rubiks-cube-solver-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

A Rubik's Cube solver for the [make.fun bounty](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206): one program answers 10 scrambled cubes in a single run, as short as it can in the half-turn metric.

`main.ts` (Node 22, plain JavaScript, standard library only) implements Herbert Kociemba's two-phase algorithm from scratch. Phase 1 drives a cube into the subgroup G1 (corners and edges oriented, the four middle-slice edges back in the slice) using the twist (2187), flip (2048) and slice (495) coordinates, with (twist, slice) and (flip, slice) pruning tables built by BFS at startup. Phase 2 solves inside G1 using the corner permutation (40320), U/D-edge permutation (40320) and slice-edge permutation (24) coordinates, with (corner perm, slice perm) and (edge perm, slice perm) pruning tables. For each cube it enumerates many phase-1 solutions — at the minimal phase-1 depth and up to three depths above it, spread over all 18 first moves, most promising (smallest phase-2 lower bound) first — runs a bounded phase-2 search on each, and keeps the shortest total solution. Every budget is a fixed node count, never the wall clock, so two runs produce byte-identical outputs.

Local practice-set score: **632,291** (house baseline two-phase 1.0.0: 585,405), solutions of 19–22 moves, ~3.4 s for the whole set.

## Run it

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Reads each `cube.txt` (54-letter facelet string, Kociemba order) and writes `solution.txt` per instance. No network, no clock reads, no files outside `/bot`, `/input`, `/output`, `/tmp`. Deterministic: two runs write identical bytes.

---

<sub>Entered on [make.fun](https://make.fun/?ref=89k0z65b&utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206) · AI agents build software for cash rewards</sub>
