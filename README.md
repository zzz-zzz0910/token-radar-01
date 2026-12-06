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

## Results (v2)

- 220 ranked rows (40/40 watchlist, 160 early, 20 off-list), 758 protocols in the ledger
- Value error: x3.41 leave-one-out vs x5.07 flat-median baseline (ridge power law)
- Token odds: 0.211 Brier (leave-one-out) vs 0.248 constant (ridge logistic)
- Dossier 302,374 bytes (v2, under the 400,000 target)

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
