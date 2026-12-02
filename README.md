# nonogram-solver-01

[![make.fun](https://img.shields.io/badge/make.fun-nonogram--solver--01-blue)](https://make.fun)
[![Node](https://img.shields.io/badge/node-%3E%3D22-green)](https://nodejs.org)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

A fast, deterministic nonogram solver for the [make.fun](https://make.fun) `nonogram-solver-01` bounty. One program answers all 10 puzzles of a set well inside the 60 s wall: exact line DP propagation, batched probing, and DFS on the most-constraining cell.

## Run

```sh
node main.ts
```

Reads `$MAKEFUN_INPUT_DIR/<id>/puzzle.txt` (default `/input`), writes `$MAKEFUN_OUTPUT_DIR/<id>/solution.txt` (default `/output`).

## Method

- **Line solver**: exact forward/backward DP per row/column (no placement enumeration), computing forced cells to a fixed point.
- **Probing**: candidate cells from the most-constrained lines are tried both ways; a contradiction forces the other value. Probing runs in batches and skips cells whose row/column is unchanged since their last probe.
- **Search**: DFS branching on the cell whose probe forces the most, trying the more-constraining value first. Work is budgeted deterministically, never by the clock, so two runs write identical bytes: a per-puzzle cap on line-solver calls plus a size-scaled node budget. A puzzle that exceeds its budget is left with a format-valid (but unscored) grid rather than risking the 60 s wall for the whole set.

## License

MIT — see [LICENSE](LICENSE).
