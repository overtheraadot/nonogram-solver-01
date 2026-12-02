// Nonogram solver: exact line DP propagation + batched probing + DFS on the best cell.
// Plain JavaScript in a .ts file (erasable syntax only). Deterministic: no clock, no randomness.
// Reads $MAKEFUN_INPUT_DIR/<id>/puzzle.txt, writes $MAKEFUN_OUTPUT_DIR/<id>/solution.txt.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNK = 0, FIL = 1, EMP = 2;

// Shared scratch for line DP (single-threaded, never re-entered).
// workUsed counts lineSolve calls: the deterministic proxy for time. A puzzle
// is abandoned when it exceeds WORK_BUDGET so the whole set always finishes
// well inside the 60 s wall, even on a slower machine or a harder draw.
let workUsed = 0;
const WORK_BUDGET = 80000;
const MAXN = 80, MAXK = 40, MAXW = MAXK + 1;
const pref = new Uint8Array((MAXN + 1) * MAXW);
const suff = new Uint8Array((MAXN + 1) * MAXW);
const empPre = new Int16Array(MAXN + 1);
const cntA = new Int32Array((MAXN + 1) * MAXW);
const lbuf = new Int8Array(MAXN);

// Solve one line: clue = block lengths, known[i] in {UNK,FIL,EMP}.
// Returns null if infeasible, else {fill, empty} = forced cells.
function lineSolve(clue, known, n) {
  workUsed++;
  const k = clue.length;
  const W = k + 1;
  empPre[0] = 0;
  for (let i = 0; i < n; i++) {
    empPre[i + 1] = empPre[i] + (known[i] === EMP ? 1 : 0);
  }
  pref[0] = 1;
  for (let j = 1; j <= k; j++) pref[j] = 0; // row 0 boundary (shared scratch: reset)
  for (let i = 1; i <= n; i++) pref[i * W] = (known[i - 1] !== FIL && pref[(i - 1) * W]) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const b = clue[j - 1];
    for (let i = 1; i <= n; i++) {
      let v = 0;
      if (known[i - 1] !== FIL && pref[(i - 1) * W + j]) v = 1;
      else if (i >= b && empPre[i] - empPre[i - b] === 0) {
        if (i - b === 0) { if (j === 1) v = 1; }
        else if (known[i - b - 1] !== FIL && pref[(i - b - 1) * W + j - 1]) v = 1;
      }
      pref[i * W + j] = v;
    }
  }
  if (!pref[n * W + k]) return null;
  suff[n * W + k] = 1;
  for (let j = 0; j < k; j++) suff[n * W + j] = 0; // row n boundary (shared scratch: reset)
  for (let i = n - 1; i >= 0; i--) suff[i * W + k] = (known[i] !== FIL && suff[(i + 1) * W + k]) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const b = clue[j];
    for (let i = n - 1; i >= 0; i--) {
      let v = 0;
      if (known[i] !== FIL && suff[(i + 1) * W + j]) v = 1;
      else if (i + b <= n && empPre[i + b] - empPre[i] === 0) {
        if (i + b === n) { if (j + 1 === k) v = 1; }
        else if (known[i + b] !== FIL && suff[(i + b + 1) * W + j + 1]) v = 1;
      }
      suff[i * W + j] = v;
    }
  }
  const fill = new Uint8Array(n), empty = new Uint8Array(n);
  for (let p = 0; p < n; p++) {
    if (known[p] === FIL) { fill[p] = 1; continue; }
    if (known[p] === EMP) { empty[p] = 1; continue; }
    let cf = 0, ce = 0;
    for (let j = 0; j < k && !cf; j++) {
      const b = clue[j];
      const s0 = Math.max(0, p - b + 1), s1 = Math.min(p, n - b);
      for (let s = s0; s <= s1; s++) {
        const e = s + b - 1;
        if (empPre[e + 1] - empPre[s] > 0) continue;
        if (s > 0) {
          if (known[s - 1] === FIL) continue;
          if (!pref[(s - 1) * W + j]) continue;
        } else if (j !== 0) continue;
        if (e < n - 1) {
          if (known[e + 1] === FIL) continue;
          if (!suff[(e + 2) * W + j + 1]) continue;
        } else if (j + 1 !== k) continue;
        cf = 1; break;
      }
    }
    for (let j = 0; j <= k; j++) {
      if (pref[p * W + j] && suff[(p + 1) * W + j]) { ce = 1; break; }
    }
    if (!cf && !ce) return null;
    if (cf && !ce) fill[p] = 1;
    else if (ce && !cf) empty[p] = 1;
  }
  return { fill, empty };
}

// Count placements of a line (capped at cap+1), consistent with known cells.
function lineCount(clue, known, n, cap) {
  const k = clue.length, W = k + 1;
  empPre[0] = 0;
  for (let i = 0; i < n; i++) empPre[i + 1] = empPre[i] + (known[i] === EMP ? 1 : 0);
  cntA[0] = 1;
  for (let j = 1; j <= k; j++) cntA[j] = 0; // row 0 boundary (shared scratch: reset)
  for (let i = 1; i <= n; i++) cntA[i * W] = (known[i - 1] !== FIL && cntA[(i - 1) * W]) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const b = clue[j - 1];
    for (let i = 1; i <= n; i++) {
      let v = 0;
      if (known[i - 1] !== FIL) v += cntA[(i - 1) * W + j];
      if (i >= b && empPre[i] - empPre[i - b] === 0) {
        if (i - b === 0) { if (j === 1) v += 1; }
        else if (known[i - b - 1] !== FIL) v += cntA[(i - b - 1) * W + j - 1];
      }
      cntA[i * W + j] = v > cap ? cap + 1 : v;
    }
  }
  return cntA[n * W + k];
}

function solvePuzzle(rows, cols, w, h, nodeBudget) {
  const n = w * h;
  const grid = new Int8Array(n);
  let nodes = 0;
  workUsed = 0;

  // State shared by the whole puzzle search: line versions (bumped when a cell
  // in the line is set) and probe stamps (row/col versions at last probe of
  // each cell, plus the probe's branch score). Versions only ever increase, so
  // a version equal to a stamp means that line's state is unchanged since.
  // A skipped probe can only miss an inference, never force wrongly: every
  // forcing comes from a fresh probe. The line-count cache, by contrast, is
  // per dfs invocation (a cache entry from a failed child must never be
  // reused by its parent after backtracking).
  const gst = {
    rowVer: new Int32Array(h), colVer: new Int32Array(w),
    probeR: new Int32Array(n).fill(-1), probeC: new Int32Array(n).fill(-1),
    probeScore: new Int32Array(n), probeFirst: new Int8Array(n),
  };
  function newState() {
    return { rowCache: new Array(h).fill(null), colCache: new Array(w).fill(null) };
  }

  // Propagate to a fixed point, solving only lines in the dirty queues.
  // Returns number of cells set, or -1 on contradiction. When st is given,
  // bump its line versions for every cell set (probes pass null: throwaway grids).
  function propagate(g, rq, cq, rIn, cIn, st) {
    let set = 0;
    while (rq.length || cq.length) {
      while (rq.length) {
        const y = rq.pop(); rIn[y] = 0;
        for (let x = 0; x < w; x++) lbuf[x] = g[y * w + x];
        const r = lineSolve(rows[y], lbuf.subarray(0, w), w);
        if (!r) return -1;
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          if (g[i] === UNK) {
            if (r.fill[x]) { g[i] = FIL; set++; if (st) { st.rowVer[y]++; st.colVer[x]++; } if (!cIn[x]) { cIn[x] = 1; cq.push(x); } }
            else if (r.empty[x]) { g[i] = EMP; set++; if (st) { st.rowVer[y]++; st.colVer[x]++; } if (!cIn[x]) { cIn[x] = 1; cq.push(x); } }
          }
        }
      }
      while (cq.length) {
        const x = cq.pop(); cIn[x] = 0;
        for (let y = 0; y < h; y++) lbuf[y] = g[y * w + x];
        const r = lineSolve(cols[x], lbuf.subarray(0, h), h);
        if (!r) return -1;
        for (let y = 0; y < h; y++) {
          const i = y * w + x;
          if (g[i] === UNK) {
            if (r.fill[y]) { g[i] = FIL; set++; if (st) { st.rowVer[y]++; st.colVer[x]++; } if (!rIn[y]) { rIn[y] = 1; rq.push(y); } }
            else if (r.empty[y]) { g[i] = EMP; set++; if (st) { st.rowVer[y]++; st.colVer[x]++; } if (!rIn[y]) { rIn[y] = 1; rq.push(y); } }
          }
        }
      }
    }
    return set;
  }

  function seedCell(rq, cq, rIn, cIn, cell) {
    const y = Math.floor(cell / w), x = cell % w;
    if (!rIn[y]) { rIn[y] = 1; rq.push(y); }
    if (!cIn[x]) { cIn[x] = 1; cq.push(x); }
  }

  function freshQueues() {
    const rq = [], cq = [], rIn = new Uint8Array(h), cIn = new Uint8Array(w);
    for (let y = 0; y < h; y++) { rq.push(y); rIn[y] = 1; }
    for (let x = 0; x < w; x++) { cq.push(x); cIn[x] = 1; }
    return { rq, cq, rIn, cIn };
  }

  function bumpCell(st, cell) {
    st.rowVer[Math.floor(cell / w)]++;
    st.colVer[cell % w]++;
  }

  // Lines with unknowns, sorted by placement count (most constrained first).
  // Counts are cached per line version: a line's count only changes when a
  // cell in it is set, which bumps its version.
  function rankedLines(g, st) {
    const out = [];
    for (let y = 0; y < h; y++) {
      const cached = st.rowCache[y];
      if (cached && cached.ver === st.rowVer[y]) { if (cached.count > 1) out.push(cached); continue; }
      let u = 0;
      for (let x = 0; x < w; x++) { lbuf[x] = g[y * w + x]; if (lbuf[x] === UNK) u++; }
      if (!u) { st.rowCache[y] = { ver: st.rowVer[y], count: 1, cells: [] }; continue; }
      const c = lineCount(rows[y], lbuf.subarray(0, w), w, 512);
      const cells = [];
      for (let x = 0; x < w; x++) if (lbuf[x] === UNK) cells.push(y * w + x);
      const ent = { ver: st.rowVer[y], count: c, cells };
      st.rowCache[y] = ent;
      if (c > 1) out.push(ent);
    }
    for (let x = 0; x < w; x++) {
      const cached = st.colCache[x];
      if (cached && cached.ver === st.colVer[x]) { if (cached.count > 1) out.push(cached); continue; }
      let u = 0;
      for (let y = 0; y < h; y++) { lbuf[y] = g[y * w + x]; if (lbuf[y] === UNK) u++; }
      if (!u) { st.colCache[x] = { ver: st.colVer[x], count: 1, cells: [] }; continue; }
      const c = lineCount(cols[x], lbuf.subarray(0, h), h, 512);
      const cells = [];
      for (let y = 0; y < h; y++) if (lbuf[y] === UNK) cells.push(y * w + x);
      const ent = { ver: st.colVer[x], count: c, cells };
      st.colCache[x] = ent;
      if (c > 1) out.push(ent);
    }
    out.sort((a, b) => a.count - b.count);
    return out;
  }

  function dfs(g, seed) {
    // Per-invocation line-count cache; versions and probe stamps are shared
    // (see gst above) so children reuse the parent's probe work.
    const st = newState();
    st.rowVer = gst.rowVer; st.colVer = gst.colVer;
    st.probeR = gst.probeR; st.probeC = gst.probeC;
    st.probeScore = gst.probeScore; st.probeFirst = gst.probeFirst;
    const q = seed || freshQueues();
    if (propagate(g, q.rq, q.cq, q.rIn, q.cIn, st) < 0) return false;
    for (;;) {
      if (workUsed > WORK_BUDGET) return false;
      let unk = -1;
      for (let i = 0; i < n; i++) if (g[i] === UNK) { unk = i; break; }
      if (unk === -1) return true;
      const lines = rankedLines(g, st);
      if (!lines.length) return false;
      // One probe round: probe candidate cells from the most-constrained
      // lines, collect every forcing, apply them all, re-propagate once.
      // A cell whose row and column are unchanged since its last probe is
      // skipped (its fresh probe could only add an inference, never a forcing
      // we would have to act on: any forcing comes from a fresh probe).
      const seen = new Uint8Array(n);
      const cands = [];
      for (const ln of lines) {
        for (const cell of ln.cells) {
          if (!seen[cell]) { seen[cell] = 1; cands.push(cell); if (cands.length >= 80) break; }
        }
        if (cands.length >= 80) break;
      }
      let branchCell = -1, branchFirst = FIL, bestScore = -1;
      let forcedAny = false;
      const forcedCells = [];
      for (const cell of cands) {
        if (workUsed > WORK_BUDGET) return false;
        if (g[cell] !== UNK) continue;
        const cy = Math.floor(cell / w), cx = cell % w;
        if (st.probeR[cell] === st.rowVer[cy] && st.probeC[cell] === st.colVer[cx]) {
          // Reuse the stored probe score for branching.
          if (st.probeScore[cell] > bestScore) {
            bestScore = st.probeScore[cell];
            branchCell = cell;
            branchFirst = st.probeFirst[cell];
          }
          continue;
        }
        let fSet = -1, eSet = -1;
        for (const v of [FIL, EMP]) {
          const g2 = Int8Array.from(g);
          g2[cell] = v;
          const rq = [], cq = [], rIn = new Uint8Array(h), cIn = new Uint8Array(w);
          seedCell(rq, cq, rIn, cIn, cell);
          const s = propagate(g2, rq, cq, rIn, cIn, null);
          if (v === FIL) fSet = s; else eSet = s;
          if (s < 0) {
            // This value contradicts: force the other one.
            g[cell] = v === FIL ? EMP : FIL;
            bumpCell(st, cell);
            forcedCells.push(cell);
            forcedAny = true;
            break;
          }
        }
        if (fSet >= 0 && eSet >= 0) {
          const score = Math.min(fSet, eSet);
          st.probeR[cell] = st.rowVer[cy];
          st.probeC[cell] = st.colVer[cx];
          st.probeScore[cell] = score;
          st.probeFirst[cell] = fSet >= eSet ? FIL : EMP;
          if (score > bestScore) {
            bestScore = score;
            branchCell = cell;
            branchFirst = st.probeFirst[cell];
          }
        }
        if (forcedCells.length >= 24) break; // enough forcing for one round
      }
      if (forcedAny) {
        // Re-propagate from all forced cells' rows/columns.
        const rq = [], cq = [], rIn = new Uint8Array(h), cIn = new Uint8Array(w);
        for (const cell of forcedCells) seedCell(rq, cq, rIn, cIn, cell);
        if (propagate(g, rq, cq, rIn, cIn, st) < 0) return false;
        continue;
      }
      if (branchCell === -1) {
        // No probed cell to branch on: take the first unknown of the best line.
        branchCell = lines[0].cells[0];
        branchFirst = FIL;
      }
      if (++nodes > nodeBudget) return false;
      // Branch on the most constraining probed cell.
      for (const v of [branchFirst, branchFirst === FIL ? EMP : FIL]) {
        const g2 = Int8Array.from(g);
        g2[branchCell] = v;
        const rq = [], cq = [], rIn = new Uint8Array(h), cIn = new Uint8Array(w);
        seedCell(rq, cq, rIn, cIn, branchCell);
        if (dfs(g2, { rq, cq, rIn, cIn })) { g.set(g2); return true; }
      }
      return false;
    }
  }

  const ok = dfs(grid, null);
  return { grid, ok, nodes };
}

function verify(rows, cols, g, w, h) {
  for (let y = 0; y < h; y++) {
    const blocks = [];
    let run = 0;
    for (let x = 0; x < w; x++) {
      if (g[y * w + x] === FIL) run++;
      else if (run) { blocks.push(run); run = 0; }
    }
    if (run) blocks.push(run);
    if (blocks.length !== rows[y].length || blocks.some((b, i) => b !== rows[y][i])) return false;
  }
  for (let x = 0; x < w; x++) {
    const blocks = [];
    let run = 0;
    for (let y = 0; y < h; y++) {
      if (g[y * w + x] === FIL) run++;
      else if (run) { blocks.push(run); run = 0; }
    }
    if (run) blocks.push(run);
    if (blocks.length !== cols[x].length || blocks.some((b, i) => b !== cols[x][i])) return false;
  }
  return true;
}

function parsePuzzle(text) {
  const lines = text.trim().split('\n');
  const [w, h] = lines[0].split(/\s+/).map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number));
  return {
    w, h,
    rows: lines.slice(1, 1 + h).map(clue),
    cols: lines.slice(1 + h, 1 + h + w).map(clue),
  };
}

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const ids = readdirSync(I).sort();
const puzzles = ids.map((id) => ({ id, ...parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8')) }));
// Smallest first: cheap puzzles bank time for the big ones.
puzzles.sort((a, b) => (a.w * a.h) - (b.w * a.h));
for (const p of puzzles) {
  // Node budget scales inversely with size (big puzzles cost more per node);
  // the work cap above is the binding limit. Both are deterministic (no clock).
  const budget = Math.max(30, Math.round(4500 / (p.w + p.h)));
  const { grid, ok } = solvePuzzle(p.rows, p.cols, p.w, p.h, budget);
  const good = ok && verify(p.rows, p.cols, grid, p.w, p.h);
  void good;
  const lines = [];
  for (let y = 0; y < p.h; y++) {
    let s = '';
    for (let x = 0; x < p.w; x++) s += grid[y * p.w + x] === FIL ? '#' : '.';
    lines.push(s);
  }
  mkdirSync(join(O, p.id), { recursive: true });
  writeFileSync(join(O, p.id, 'solution.txt'), lines.join('\n') + '\n');
}
