[![token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/zzz-zzz0910/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/zzz-zzz0910/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01)

# token-radar-01

A token launch radar: it reads a sealed snapshot of the protocol universe
(`input/snapshot.json`), ranks every pre-token protocol by implied value, and
writes a sortable, filterable dashboard with a concrete farm plan per protocol.

Entry for the [token-radar-01 bounty](https://make.fun/bounty/token-radar-01)
on make.fun.

## How it works

`main.ts` (Node 22, standard library only) reads the snapshot and:

- fits the value multiple per TVL bucket from launched protocols
  (median mcap/TVL, global fallback when a bucket has < 3 peers),
- weights it by token odds — the share of category + TVL-bucket peers that
  eventually launched, with a >= 5-peer fallback and an age adjustment,
- applies growth (7-day change, clamped) and maturity multipliers,
- writes the ranked board (`board.json`), the dashboard data (`data.js`),
  and the dossier (`dossier.json`) via `vendor/makefun-board.ts`.
  `lib/model.ts` also computes the evidence tables and the failure-replay
  numbers at build time (leave-one-out, ten-fold with a seed-42 shuffle,
  walk-forward); the dashboard shows them with the same values.

## Results (v4)

- 200 ranked rows (40/40 watchlist), 758 protocols in the ledger
- Value error: x3.40 leave-one-out vs x5.21 flat-median baseline
  (bare size curve x3.47; shipped model = size x growth x maturity)
- Token odds: 0.235 Brier (leave-one-out) vs 0.248 constant
- v4 = v1's exact model and board, plus a failure-replay section
  ("Where this model is wrong") and a fuller three-column evidence table
  in which every term is shown bare — v1's table had shown the shipped
  conditional on every row. The board is byte-identical to v1's.
- Dossier under 400,000 bytes

## Run it

```bash
MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

## Layout

- `main.ts` — entrypoint, reads the snapshot, writes the outputs
- `lib/model.ts` — value + odds model, farm steps, verdicts
- `dashboard/` — the radar page (index.html, app.js, app.css)
- `screenshots/` — the three board screenshots
- `vendor/makefun-board.ts` — the kit's dossier builder (unchanged house code)
