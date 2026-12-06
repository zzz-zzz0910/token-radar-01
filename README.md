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
- writes the ranked board (`board.json`), the dashboard data (`data.js`),
  and the dossier (`dossier.json`) via `vendor/makefun-board.ts`.

Every value term was tested on held-out data before it was kept, by greedy
forward selection (leave-one-out, ten-fold, walk-forward; a term is kept
only when at least 2 of the 3 splits improve). The size curve is the only
value term that survived: family, category, 7-day growth and age were all
tested and rejected, so v3 drops v1's growth and maturity multipliers. The
dashboard shows the full evidence table — including every rejected term —
plus a "Where this model is wrong" section with the failure cases.

## Results (v3)

- 200 ranked rows (40/40 watchlist), 758 protocols in the ledger
- Value error: x3.46 leave-one-out / x3.61 ten-fold / x3.51 walk-forward,
  vs x5.09 / x5.22 / x4.64 flat-median baseline
- Token odds: 0.235 Brier (leave-one-out) vs 0.248 constant
- Top implied: Bittensor dTAO $39.4M; verdicts 73 Farm / 70 Marginal / 57 Skip
- Dossier 359,829 bytes (screenshots are palette-256 PNGs; WebP is rejected
  by the dossier builder, which only accepts PNG or JPEG — verified by
  running the build with WebP files, which fails with a DossierError)

## Run it

```bash
MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

## Layout

- `main.ts` — entrypoint, reads the snapshot, writes the outputs
- `lib/model.ts` — value + odds model, evidence tables, integrity checks,
  failure replay, farm steps, verdicts
- `dashboard/` — the radar page (index.html, app.js, app.css)
- `screenshots/` — the three board screenshots
- `vendor/makefun-board.ts` — the kit's dossier builder (unchanged house code)
