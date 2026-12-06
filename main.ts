// Rubik's Cube solver: Herbert Kociemba's two-phase algorithm, implemented from
// scratch in this file (Node 22, plain JavaScript in a .ts file, no dependencies).
//
// Phase 1 drives a cube into the subgroup G1 (corners and edges oriented, the
// four middle-slice edges back in the slice) using the coordinates
//   twist (3^7 = 2187), flip (2^11 = 2048), slice (C(12,4) = 495)
// with pruning tables (twist,slice) and (flip,slice) built by BFS at startup.
// Phase 2 solves inside G1 using the coordinates
//   corner permutation (8! = 40320), U/D-edge permutation (8! = 40320),
//   slice-edge permutation (4! = 24)
// with pruning tables (corner perm, slice perm) and (edge perm, slice perm).
// For each cube we enumerate many phase-1 solutions (at the minimal phase-1
// depth and a few depths above it) and keep the shortest total solution.
//
// Determinism: every budget is a fixed node count. The program never reads
// the wall clock, the environment (other than the input/output directories
// the harness sets, which do not affect the solutions), or any file outside
// /bot, /input, /output, /tmp. Two runs produce byte-identical outputs.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------------------
// Tunable budgets (all node counts, never wall-clock)
// ---------------------------------------------------------------------------
const P1_FIND_NODES = 400000;   // per depth level while finding minimal phase-1 depth
const P1_ENUM_NODES = 5000000;  // per phase-1 enumeration at one depth
const P1_SOLUTIONS = [100, 1500, 1500, 500]; // phase-1 solutions tried at d1min+0..+3
const P1_EXTRA_DEPTHS = 3;      // also try minimal depth + 1 .. + 3
const P2_NODES_PER_ATTEMPT = 50000;   // phase-2 nodes per attempt (tight limits)
const P2_FIRST_GAP = 3;         // first attempts: search up to h2 + this
const P2_MAX_GAP = 3;           // later attempts: skip when limit - h2 exceeds this (rarely pays)
const P2_FIRST_BUDGET = 150000; // nodes for attempts before any best exists
const P2_TOTAL_NODES = 12000000;     // phase-1 + phase-2 nodes per cube (wall safety cap)
const P2_MAX_DEPTH = 18;        // absolute phase-2 depth cap
const P2_FALLBACK_BUDGET = 3000000;   // nodes for the guaranteed-solution fallback

// ---------------------------------------------------------------------------
// Cube model. Faces 0..5 = U R F D L B. A move is face*3 + power (0 = quarter,
// 1 = half, 2 = counter-quarter). The six basic turns below are the kit's
// cube definition (the same permutations the checker replays): applying a
// move m to a cube gives newCp[to] = cp[m.cp[to]],
// newCo[to] = (co[m.cp[to]] + m.co[to]) % 3, and likewise for the edges.
// ---------------------------------------------------------------------------
const FACES = 'URFDLB';
const MOVE_NAMES = ['U', "U2", "U'", 'R', 'R2', "R'", 'F', 'F2', "F'", 'D', 'D2', "D'", 'L', 'L2', "L'", 'B', 'B2', "B'"];
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// Compose "apply A, then apply B" into one move (same multiply convention).
function composeMove(A, B) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let to = 0; to < 8; to++) { cp[to] = A.cp[B.cp[to]]; co[to] = (A.co[B.cp[to]] + B.co[to]) % 3; }
  for (let to = 0; to < 12; to++) { ep[to] = A.ep[B.ep[to]]; eo[to] = (A.eo[B.ep[to]] + B.eo[to]) % 2; }
  return { cp, co, ep, eo };
}
const IDENTITY = { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
// All 18 moves, in the order U U2 U' R R2 R' F F2 F' D D2 D' L L2 L' B B2 B'.
const MOVES = [];
for (let f = 0; f < 6; f++) for (let p = 0; p < 3; p++) {
  let m = IDENTITY;
  for (let k = 0; k <= p; k++) m = composeMove(m, BASIC[f]);
  MOVES.push(m);
}
// The 10 moves that stay inside G1: U U2 U' D D2 D' R2 L2 F2 B2.
const P2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];

// ---------------------------------------------------------------------------
// Facelet parsing (Kociemba order U R F D L B, 9 facelets each).
// ---------------------------------------------------------------------------
const CORNER_FACELET = [[8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11], [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51]];
const EDGE_FACELET = [[5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25], [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14]];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function parseCube(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  const seenC = new Set(), seenE = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const c0 = s[CORNER_FACELET[i][ori]], c1 = s[CORNER_FACELET[i][(ori + 1) % 3]], c2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === c0 && cc[1] === c1 && cc[2] === c2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j); cp[i] = j; co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j); ep[i] = j; eo[i] = o;
  }
  return { cp, co, ep, eo };
}

function isSolved(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// Apply one move number to a cubie (in place on copies).
function applyMove(c, m) {
  const mv = MOVES[m];
  const ncp = new Array(8), nco = new Array(8), nep = new Array(12), neo = new Array(12);
  for (let to = 0; to < 8; to++) { ncp[to] = c.cp[mv.cp[to]]; nco[to] = (c.co[mv.cp[to]] + mv.co[to]) % 3; }
  for (let to = 0; to < 12; to++) { nep[to] = c.ep[mv.ep[to]]; neo[to] = (c.eo[mv.ep[to]] + mv.eo[to]) % 2; }
  return { cp: ncp, co: nco, ep: nep, eo: neo };
}

// ---------------------------------------------------------------------------
// Coordinates: factorials, binomials, rank / unrank.
// ---------------------------------------------------------------------------
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const POW3 = [1, 3, 9, 27, 81, 243, 729];
const BINOM = [];
for (let n = 0; n <= 12; n++) {
  BINOM[n] = new Array(13).fill(0);
  BINOM[n][0] = 1;
  if (n <= 12) BINOM[n][n] = 1;
  for (let k = 1; k < n; k++) BINOM[n][k] = BINOM[n - 1][k - 1] + BINOM[n - 1][k];
}

function twistOf(co) { let t = 0; for (let i = 0; i < 7; i++) t += co[i] * POW3[i]; return t; }
function twistToCo(t) {
  const co = new Array(8);
  let sum = 0;
  for (let i = 0; i < 7; i++) { co[i] = (t / POW3[i] | 0) % 3; sum += co[i]; }
  co[7] = (3 - (sum % 3)) % 3;
  return co;
}
function flipOf(eo) { let f = 0; for (let i = 0; i < 11; i++) f += eo[i] << i; return f; }
function flipToEo(f) {
  const eo = new Array(12);
  let sum = 0;
  for (let i = 0; i < 11; i++) { eo[i] = (f >> i) & 1; sum += eo[i]; }
  eo[11] = (2 - (sum % 2)) % 2;
  return eo;
}
// Slice coordinate: colex rank of the set of the 4 slice-edge positions,
// positions counted from the top (11 - i) so the solved cube has slice 0.
function sliceOf(ep) {
  let mask = 0;
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) mask |= 1 << i;
  return sliceRank(mask);
}
function sliceRank(mask) {
  let s = 0, j = 0;
  for (let i = 11; i >= 0; i--) if (mask & (1 << i)) { j++; s += BINOM[11 - i][j]; }
  return s;
}
function sliceUnrankMask(s) {
  let mask = 0, rem = s;
  for (let j = 4; j >= 1; j--) {
    let p = j - 1;
    while (BINOM[p + 1][j] <= rem) p++;
    mask |= 1 << (11 - p);
    rem -= BINOM[p][j];
  }
  return mask;
}
// Lehmer code of a permutation array (values 0..n-1).
function permOf(a) {
  const n = a.length;
  let r = 0;
  for (let i = 0; i < n; i++) {
    let cnt = 0;
    for (let j = i + 1; j < n; j++) if (a[j] < a[i]) cnt++;
    r += cnt * FACT[n - 1 - i];
  }
  return r;
}
function permToArray(r, n) {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const a = new Array(n);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const idx = (r / f) | 0;
    a[i] = avail.splice(idx, 1)[0];
    r -= idx * f;
  }
  return a;
}
const cpOf = (cp) => permOf(cp);
const ep8Of = (e) => permOf(e);       // permutation of the 8 U/D edges
const slice2Of = (a) => permOf(a);    // permutation of the 4 slice edges

// ---------------------------------------------------------------------------
// Move tables (built once at startup).
// ---------------------------------------------------------------------------
const N_TWIST = 2187, N_FLIP = 2048, N_SLICE = 495, N_CP = 40320, N_EP = 40320, N_SLICE2 = 24;
const twistMove = new Uint16Array(N_TWIST * 18);
const flipMove = new Uint16Array(N_FLIP * 18);
const sliceMove = new Uint16Array(N_SLICE * 18);
const cpMove = new Uint16Array(N_CP * 10);
const epMove = new Uint16Array(N_EP * 10);
const slice2Move = new Uint8Array(N_SLICE2 * 10);

function buildMoveTables() {
  for (let t = 0; t < N_TWIST; t++) {
    const co = twistToCo(t);
    for (let m = 0; m < 18; m++) {
      const mv = MOVES[m];
      const nco = new Array(8);
      for (let to = 0; to < 8; to++) nco[to] = (co[mv.cp[to]] + mv.co[to]) % 3;
      twistMove[t * 18 + m] = twistOf(nco);
    }
  }
  for (let f = 0; f < N_FLIP; f++) {
    const eo = flipToEo(f);
    for (let m = 0; m < 18; m++) {
      const mv = MOVES[m];
      const neo = new Array(12);
      for (let to = 0; to < 12; to++) neo[to] = (eo[mv.ep[to]] + mv.eo[to]) % 2;
      flipMove[f * 18 + m] = flipOf(neo);
    }
  }
  for (let s = 0; s < N_SLICE; s++) {
    const mask = sliceUnrankMask(s);
    for (let m = 0; m < 18; m++) {
      const mv = MOVES[m];
      let nmask = 0;
      for (let to = 0; to < 12; to++) if (mask & (1 << mv.ep[to])) nmask |= 1 << to;
      sliceMove[s * 18 + m] = sliceRank(nmask);
    }
  }
  for (let c = 0; c < N_CP; c++) {
    const cp = permToArray(c, 8);
    for (let k = 0; k < 10; k++) {
      const mv = MOVES[P2_MOVES[k]];
      const ncp = new Array(8);
      for (let to = 0; to < 8; to++) ncp[to] = cp[mv.cp[to]];
      cpMove[c * 10 + k] = permOf(ncp);
    }
  }
  for (let e = 0; e < N_EP; e++) {
    const ep = permToArray(e, 8);
    for (let k = 0; k < 10; k++) {
      const mv = MOVES[P2_MOVES[k]];
      const nep = new Array(8);
      for (let to = 0; to < 8; to++) nep[to] = ep[mv.ep[to]];
      epMove[e * 10 + k] = permOf(nep);
    }
  }
  for (let s = 0; s < N_SLICE2; s++) {
    const a = permToArray(s, 4);
    for (let k = 0; k < 10; k++) {
      const mv = MOVES[P2_MOVES[k]];
      const na = new Array(4);
      for (let j = 0; j < 4; j++) na[j] = a[mv.ep[8 + j] - 8];
      slice2Move[s * 10 + k] = permOf(na);
    }
  }
}

// ---------------------------------------------------------------------------
// Pruning tables by BFS from the solved state (depth = moves to solved).
// ---------------------------------------------------------------------------
function bfsPair(nA, nB, nMoves, moveA, moveB) {
  const size = nA * nB;
  const prun = new Uint8Array(size).fill(255);
  const qA = new Int32Array(size), qB = new Int32Array(size);
  prun[0] = 0; qA[0] = 0; qB[0] = 0;
  let head = 0, tail = 1;
  while (head < tail) {
    const a = qA[head], b = qB[head], d = prun[a * nB + b];
    head++;
    for (let m = 0; m < nMoves; m++) {
      const na = moveA[a * nMoves + m], nb = moveB[b * nMoves + m];
      const idx = na * nB + nb;
      if (prun[idx] === 255) { prun[idx] = d + 1; qA[tail] = na; qB[tail] = nb; tail++; }
    }
  }
  return { prun, reached: tail };
}

let twistSlicePrun, flipSlicePrun, cpSlice2Prun, epSlice2Prun;
function buildPruningTables() {
  twistSlicePrun = bfsPair(N_TWIST, N_SLICE, 18, twistMove, sliceMove).prun;
  flipSlicePrun = bfsPair(N_FLIP, N_SLICE, 18, flipMove, sliceMove).prun;
  cpSlice2Prun = bfsPair(N_CP, N_SLICE2, 10, cpMove, slice2Move).prun;
  epSlice2Prun = bfsPair(N_EP, N_SLICE2, 10, epMove, slice2Move).prun;
}

// ---------------------------------------------------------------------------
// Phase-1 search: IDA* enumerating phase-1 solutions of exactly `target`
// moves (first arrival in G1; branches that reach G1 earlier are pruned).
// ---------------------------------------------------------------------------
const seq1 = new Int8Array(48);
let p1Nodes = 0, p1NodeLimit = 0, p1Found = 0, p1MaxFound = 0;
let p1Callback = null;

function dfs1(depth, target, twist, flip, slice, prevFace, prevPrevFace) {
  if (p1Found >= p1MaxFound) return;
  if (++p1Nodes > p1NodeLimit) return;
  if (twist === 0 && flip === 0 && slice === 0) {
    if (depth === target) { p1Found++; p1Callback(Array.from(seq1.subarray(0, depth))); }
    return;
  }
  const hT = twistSlicePrun[twist * N_SLICE + slice];
  const hF = flipSlicePrun[flip * N_SLICE + slice];
  if (depth + (hT > hF ? hT : hF) > target) return;
  if (depth === target) return;
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (face === prevFace) continue;
    if (prevFace >= 0 && face === ((prevFace + 3) % 6) && face === prevPrevFace) continue;
    seq1[depth] = m;
    dfs1(depth + 1, target, twistMove[twist * 18 + m], flipMove[flip * 18 + m], sliceMove[slice * 18 + m], face, prevFace);
    if (p1Found >= p1MaxFound || p1Nodes > p1NodeLimit) return;
  }
}

// Enumerate phase-1 solutions of exactly `target` moves, spread evenly over
// the 18 possible first moves so the G1 states reached are diverse.
function enumeratePhase1(twist, flip, slice, target, maxSolutions, nodeLimit) {
  const sols = [];
  p1Nodes = 0; p1NodeLimit = nodeLimit;
  const perFirst = Math.max(1, Math.ceil(maxSolutions / 18));
  for (let m0 = 0; m0 < 18 && sols.length < maxSolutions && p1Nodes <= p1NodeLimit; m0++) {
    p1Found = 0; p1MaxFound = perFirst;
    p1Callback = (s) => sols.push(s);
    seq1[0] = m0;
    dfs1(1, target, twistMove[twist * 18 + m0], flipMove[flip * 18 + m0], sliceMove[slice * 18 + m0], (m0 / 3) | 0, -1);
  }
  return { sols, nodes: p1Nodes };
}

// ---------------------------------------------------------------------------
// Phase-2 search: IDA* inside G1, minimal solution up to `maxDepth`.
// ---------------------------------------------------------------------------
const seq2 = new Int8Array(48);
let p2Nodes = 0, p2NodeLimit = 0, p2FoundLen = -1;

function dfs2(depth, limit, cp, ep, s2, prevFace, prevPrevFace) {
  if (p2FoundLen >= 0) return;
  if (++p2Nodes > p2NodeLimit) return;
  if (cp === 0 && ep === 0 && s2 === 0) { p2FoundLen = depth; return; }
  const hC = cpSlice2Prun[cp * N_SLICE2 + s2];
  const hE = epSlice2Prun[ep * N_SLICE2 + s2];
  if (depth + (hC > hE ? hC : hE) > limit) return;
  if (depth === limit) return;
  for (let k = 0; k < 10; k++) {
    const m = P2_MOVES[k];
    const face = (m / 3) | 0;
    if (face === prevFace) continue;
    if (prevFace >= 0 && face === ((prevFace + 3) % 6) && face === prevPrevFace) continue;
    seq2[depth] = m;
    dfs2(depth + 1, limit, cpMove[cp * 10 + k], epMove[ep * 10 + k], slice2Move[s2 * 10 + k], face, prevFace);
    if (p2FoundLen >= 0 || p2Nodes > p2NodeLimit) return;
  }
}

function phase2(cp, ep, s2, maxDepth, nodeLimit) {
  p2Nodes = 0; p2NodeLimit = nodeLimit; p2FoundLen = -1;
  const h0 = cpSlice2Prun[cp * N_SLICE2 + s2] > epSlice2Prun[ep * N_SLICE2 + s2]
    ? cpSlice2Prun[cp * N_SLICE2 + s2] : epSlice2Prun[ep * N_SLICE2 + s2];
  for (let limit = h0; limit <= maxDepth; limit++) {
    p2FoundLen = -1;
    dfs2(0, limit, cp, ep, s2, -1, -1);
    if (p2FoundLen >= 0) return p2FoundLen;
    if (p2Nodes > p2NodeLimit) return -1;
  }
  return -1;
}

// The G1 coordinates a phase-1 solution reaches.
function g1Of(cub, sol) {
  let c = cub;
  for (const m of sol) c = applyMove(c, m);
  const cp = cpOf(c.cp);
  const ep = ep8Of([c.ep[0], c.ep[1], c.ep[2], c.ep[3], c.ep[4], c.ep[5], c.ep[6], c.ep[7]]);
  const s2 = slice2Of([c.ep[8] - 8, c.ep[9] - 8, c.ep[10] - 8, c.ep[11] - 8]);
  const h2 = cpSlice2Prun[cp * N_SLICE2 + s2] > epSlice2Prun[ep * N_SLICE2 + s2]
    ? cpSlice2Prun[cp * N_SLICE2 + s2] : epSlice2Prun[ep * N_SLICE2 + s2];
  return { cp, ep, s2, h2 };
}

// ---------------------------------------------------------------------------
// Solve one cube: enumerate many phase-1 solutions (minimal depth and a few
// above it) and run a bounded phase-2 search on each, keeping the shortest
// total. All budgets are node counts.
// ---------------------------------------------------------------------------
function solveCube(cubeStr) {
  const cub = parseCube(cubeStr);
  if (!cub) return null;
  if (isSolved(cub)) return [];
  const twist = twistOf(cub.co), flip = flipOf(cub.eo), slice = sliceOf(cub.ep);

  // Minimal phase-1 depth, by increasing exact-depth search.
  let d1min = -1;
  const hRoot = Math.max(twistSlicePrun[twist * N_SLICE + slice], flipSlicePrun[flip * N_SLICE + slice]);
  for (let d = hRoot; d <= 13; d++) {
    p1Nodes = 0; p1NodeLimit = P1_FIND_NODES; p1Found = 0; p1MaxFound = 1;
    p1Callback = () => {};
    dfs1(0, d, twist, flip, slice, -1, -1);
    if (p1Found > 0) { d1min = d; break; }
    if (p1Nodes > p1NodeLimit) { d1min = d; break; } // budget out: use this depth
  }
  if (d1min < 0) d1min = 13;

  let best = null, bestLen = Infinity;
  let spent = 0; // nodes spent on this cube (phase 1 + phase 2)

  for (let di = 0; di <= P1_EXTRA_DEPTHS && spent < P2_TOTAL_NODES; di++) {
    const d1 = d1min + di;
    const { sols, nodes } = enumeratePhase1(twist, flip, slice, d1, P1_SOLUTIONS[di] ?? 40, Math.min(P1_ENUM_NODES, Math.max(0, P2_TOTAL_NODES - spent)));
    spent += nodes;
    // Try the most promising phase-1 solutions first: smallest lower bound
    // d1 + h2 on the total length, so a good best is found early and the
    // phase-2 searches that follow run under tight limits.
    const ranked = sols.map((sol) => ({ sol, g: g1Of(cub, sol) }));
    ranked.sort((a, b) => (a.g.h2 - b.g.h2) || (a.sol.length - b.sol.length));
    for (const { sol, g } of ranked) {
      if (spent >= P2_TOTAL_NODES) break;
      let limit, budget;
      if (bestLen === Infinity) {
        limit = Math.min(g.h2 + P2_FIRST_GAP, P2_MAX_DEPTH);
        budget = P2_FIRST_BUDGET;
      } else {
        limit = Math.min(bestLen - d1 - 1, P2_MAX_DEPTH);
        budget = P2_NODES_PER_ATTEMPT;
      }
      if (limit < g.h2) continue;
      if (bestLen !== Infinity && limit - g.h2 > P2_MAX_GAP) continue;
      const p2len = phase2(g.cp, g.ep, g.s2, limit, Math.min(budget, P2_TOTAL_NODES - spent));
      spent += p2Nodes;
      if (p2len >= 0) {
        const total = d1 + p2len;
        if (total < bestLen) {
          bestLen = total;
          best = sol.concat(Array.from(seq2.subarray(0, p2len)));
        }
      }
    }
  }

  // Fallback: if nothing was found (should not happen), retry the first few
  // phase-1 solutions with a large budget so a valid solution is produced.
  if (!best) {
    for (let di = 0; di <= 1 && !best; di++) {
      const d1 = d1min + di;
      const { sols } = enumeratePhase1(twist, flip, slice, d1, 6, P1_ENUM_NODES);
      for (const sol of sols) {
        const g = g1Of(cub, sol);
        const p2len = phase2(g.cp, g.ep, g.s2, P2_MAX_DEPTH, P2_FALLBACK_BUDGET);
        if (p2len >= 0) { best = sol.concat(Array.from(seq2.subarray(0, p2len))); break; }
      }
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Main: read every instance under the input dir, write solution.txt per id.
// ---------------------------------------------------------------------------
buildMoveTables();
buildPruningTables();

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
for (const id of readdirSync(I).sort()) {
  const cubeStr = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const moves = solveCube(cubeStr) ?? [];
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), moves.map((m) => MOVE_NAMES[m]).join(' ') + '\n');
}
