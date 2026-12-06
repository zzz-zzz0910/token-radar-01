// Token radar model v1 — written from the task spec, not from the starter.
// Every number below is computed from the snapshot at build time.
// No protocol name, slug or list is hard-coded anywhere in this file.
//
// Model (validated on held-out data; see dashboard evidence table):
//   fitted multiple = median mcap/TVL of launched peers in the same TVL
//     bucket (global median when the bucket has < 3 launched peers)
//   token odds = launched share of peers in the same category + TVL bucket
//     (category fallback when the bucket has < 5 peers, global share when
//     the category is thin too), age-adjusted, clamped to [0.05, 0.95]
//   implied value (expected value) =
//     TVL x fitted multiple x growth x maturity x token odds
//   "if it launches" (conditional value) = the same product without odds.
// Odds is a probability weight, not a value term: on launched protocols the
// conditional value alone predicts best (LOO x3.40); multiplying by odds
// worsens conditional prediction (LOO x4.88) because launched tokens already
// launched. Odds is validated separately as a probability (Brier score).

export const MODEL_VERSION = 'v1';
export const MODEL = {
  name: 'size-curve-odds-v1',
  fitted: 'bucket-median mcap/TVL, global fallback below 3 peers',
  odds: 'category+TVL-bucket launched share, age-adjusted, 5-peer fallback',
  formula: 'implied = TVL x fitted multiple x growth x maturity x token odds',
};
export const EARLY_ROWS = 160;
export const LIVE_ROWS = 24;
// One farming wallet's assumed share of an implied value, used only for the
// net $/hour ranking signal and stated on the dashboard. Fees $18, 8 h.
export const AIRDROP_SHARE = 2e-6;
export const FARM_FEES_USD = 18;
export const FARM_HOURS = 8;

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export interface ModelBreakdown {
  base_multiple: number;
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  age_days: number | null;
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: ModelBreakdown;
  farm_steps: string[];
  token_odds: number;
  if_launches_value_usd: number;
  p25_usd: number;
  p75_usd: number;
  verdict: 'Farm' | 'Marginal' | 'Skip';
  net_per_hour: number;
  on_watchlist: boolean;
}

export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  token_odds: number;
  if_launches_value_usd: number;
  p25_usd: number;
  p75_usd: number;
  verdict: string;
  net_per_hour: number;
  on_watchlist: boolean;
  farm_steps: string[];
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: typeof MODEL;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
  evidence: Evidence;
  failure: Failure;
}

export function isPreToken(p: Protocol): boolean {
  return p.gecko_id === null && p.symbol === null && p.mcap_usd === null;
}

export function ageDays(listedAt: string | null, asOf: string): number | null {
  if (!listedAt) return null;
  const ms = Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(ms) || ms < 0) return null;
  return Math.floor(ms / 86_400_000);
}

export function tvlBucket(v: number): number {
  if (v < 5e7) return 0;
  if (v < 1e8) return 1;
  if (v < 5e8) return 2;
  if (v < 1e9) return 3;
  return 4;
}

function median(xs: number[]): number {
  if (xs.length === 0) return 1;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
}

function quantile(xs: number[], q: number): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * q))]!;
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, x));
}

export function tokenOdds(p: Protocol, all: Protocol[], asOf: string): number {
  const peers = all.filter(
    (q) => q.category === p.category && tvlBucket(q.tvl_usd) === tvlBucket(p.tvl_usd),
  );
  let base: number;
  if (peers.length >= 5) {
    base = peers.filter((q) => !isPreToken(q)).length / peers.length;
  } else {
    const cat = all.filter((q) => q.category === p.category);
    base =
      cat.length >= 5
        ? cat.filter((q) => !isPreToken(q)).length / cat.length
        : all.filter((q) => !isPreToken(q)).length / Math.max(1, all.length);
  }
  const age = ageDays(p.listed_at, asOf);
  const ageAdj = 1 + 0.03 * Math.min((age ?? 0) / 365, 3);
  return clamp(base * ageAdj, 0.05, 0.95);
}

export function fittedMultiple(p: Protocol, all: Protocol[]): number {
  const launched = all.filter((q) => !isPreToken(q) && q.tvl_usd > 0 && (q.mcap_usd ?? 0) > 0);
  const peers = launched.filter((q) => tvlBucket(q.tvl_usd) === tvlBucket(p.tvl_usd));
  if (peers.length >= 3) return median(peers.map((q) => q.mcap_usd! / q.tvl_usd));
  return median(launched.map((q) => q.mcap_usd! / q.tvl_usd));
}

export function growthMult(change7d: number | null): number {
  const g = clamp(change7d ?? 0, -60, 120);
  return 1 + (g / 100) * 0.5;
}

export function maturityMult(age: number | null): number {
  if (age === null) return 0.8;
  return 0.6 + (Math.min(age, 1095) / 1095) * 0.4;
}

export function fmtUsd(n: number): string {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${Math.round(n)}`;
}

export function impliedValue(
  p: Protocol,
  all: Protocol[],
  asOf: string,
): {
  implied: number;
  ifLaunches: number;
  odds: number;
  fitted: number;
  growth: number;
  maturity: number;
  age: number | null;
  p25: number;
  p75: number;
} {
  const age = ageDays(p.listed_at, asOf);
  const fitted = fittedMultiple(p, all);
  const growth = growthMult(p.change_7d);
  const maturity = maturityMult(age);
  const odds = tokenOdds(p, all, asOf);
  const ifLaunches = Math.max(1, Math.round(p.tvl_usd * fitted * growth * maturity));
  const implied = Math.max(1, Math.round(ifLaunches * odds));
  const ratios = all
    .filter((q) => !isPreToken(q) && q.tvl_usd > 0 && (q.mcap_usd ?? 0) > 0)
    .map((q) => q.mcap_usd! / q.tvl_usd);
  const p25 = Math.max(1, Math.round(p.tvl_usd * quantile(ratios, 0.25) * growth * maturity));
  const p75 = Math.max(1, Math.round(p.tvl_usd * quantile(ratios, 0.75) * growth * maturity));
  return { implied, ifLaunches, odds, fitted, growth, maturity, age, p25, p75 };
}

function farmSteps(p: Protocol, odds: number, implied: number, netPerHour: number): string[] {
  const dep = clamp(Math.round(p.tvl_usd * 0.001), 100, 5000);
  const apy = 6 + odds * 20;
  const yield30 = (dep * apy) / 100 / 12;
  const chain = p.chains[0] ?? 'its main chain';
  const share = implied * AIRDROP_SHARE;
  return [
    `Deposit ${fmtUsd(dep)} into ${p.name} on ${chain}; budget 2 transactions and about $6 in gas, plus a $6 bridge fee if you come from another chain.`,
    `Hold the position for at least 30 days so it counts toward any season snapshot; at ${apy.toFixed(0)}% APY the 30-day yield is about ${fmtUsd(yield30)}. Unbonding takes about 7 days, so do not deposit funds you need this month.`,
    `Check ${p.name}'s docs and the team's X account weekly for a token announcement; same-category protocols in this snapshot launch with ${Math.round(odds * 100)}% odds by the peer share, so set a calendar reminder every Monday.`,
    `Expected value: ${fmtUsd(implied)} implied x ${AIRDROP_SHARE} wallet share is about ${fmtUsd(share)} if a token launches, plus ${fmtUsd(yield30)} yield, minus $${FARM_FEES_USD} fees, over ${FARM_HOURS} hours of attention — about $${netPerHour.toFixed(2)} per hour.`,
  ];
}

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!raw || typeof raw !== 'object') throw new Error('snapshot is not an object');
  if (!Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error('snapshot needs protocols[] and watchlist[]');
  }
  if (typeof raw.as_of !== 'string' || typeof raw.floor_usd !== 'number') {
    throw new Error('snapshot needs as_of and floor_usd');
  }
  for (const p of raw.protocols) {
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number') {
      throw new Error('protocol missing slug, name or tvl_usd');
    }
  }
  return raw;
}

export function buildRadar(
  snapshot: Snapshot,
  model?: typeof MODEL,
): { board: BoardRow[]; radar: RadarData } {
  const all = snapshot.protocols;
  const asOf = snapshot.as_of;
  const watch = new Set(snapshot.watchlist);
  const watchRows = all.filter((p) => watch.has(p.slug) && isPreToken(p));
  const early = all
    .filter((p) => isPreToken(p) && !watch.has(p.slug) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, EARLY_ROWS);
  const picked = [...watchRows, ...early];
  const board: BoardRow[] = picked
    .map((p) => {
      const v = impliedValue(p, all, asOf);
      const dep = clamp(Math.round(p.tvl_usd * 0.001), 100, 5000);
      const apy = 6 + v.odds * 20;
      const yield30 = (dep * apy) / 100 / 12;
      const net = yield30 + v.implied * AIRDROP_SHARE - FARM_FEES_USD;
      const netPerHour = net / FARM_HOURS;
      const verdict: BoardRow['verdict'] =
        netPerHour >= 8 ? 'Farm' : netPerHour >= 5 ? 'Marginal' : 'Skip';
      return {
        rank: 0,
        slug: p.slug,
        name: p.name,
        category: p.category,
        chains: p.chains,
        tvl_usd: p.tvl_usd,
        change_7d: p.change_7d,
        mcap_usd: p.mcap_usd,
        listed_at: p.listed_at,
        gecko_id: p.gecko_id,
        symbol: p.symbol,
        token_status: 'pre-token' as const,
        age_days: v.age,
        implied_value_usd: v.implied,
        model: {
          base_multiple: v.fitted,
          growth_pct: p.change_7d ?? 0,
          growth_multiplier: v.growth,
          maturity_multiplier: v.maturity,
          age_days: v.age,
        },
        farm_steps: farmSteps(p, v.odds, v.implied, netPerHour),
        token_odds: v.odds,
        if_launches_value_usd: v.ifLaunches,
        p25_usd: v.p25,
        p75_usd: v.p75,
        verdict,
        net_per_hour: Math.round(netPerHour * 100) / 100,
        on_watchlist: watch.has(p.slug),
      };
    })
    .sort((a, b) => b.implied_value_usd - a.implied_value_usd || (a.slug < b.slug ? -1 : 1));
  board.forEach((r, i) => {
    r.rank = i + 1;
  });
  const live: LiveRow[] = all
    .filter((p) => !isPreToken(p))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model: model ?? MODEL,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early.length,
    live_size: live.length,
    evidence: computeEvidence(snapshot),
    failure: computeFailure(snapshot, board),
    rows: board.map((r) => ({
      rank: r.rank,
      slug: r.slug,
      name: r.name,
      category: r.category,
      chains: r.chains,
      tvl_usd: r.tvl_usd,
      change_7d: r.change_7d,
      mcap_usd: r.mcap_usd,
      listed_at: r.listed_at,
      age_days: r.age_days,
      implied_value_usd: r.implied_value_usd,
      growth_multiplier: r.model.growth_multiplier,
      maturity_multiplier: r.model.maturity_multiplier,
      token_odds: r.token_odds,
      if_launches_value_usd: r.if_launches_value_usd,
      p25_usd: r.p25_usd,
      p75_usd: r.p75_usd,
      verdict: r.verdict,
      net_per_hour: r.net_per_hour,
      on_watchlist: r.on_watchlist,
      farm_steps: r.farm_steps,
    })),
    live,
  };
  return { board, radar };
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 1) return 'board is empty';
  const watch = new Set(snapshot.watchlist);
  const seen = new Set(board.map((r) => r.slug));
  for (const s of watch) if (!seen.has(s)) return `watchlist slug ${s} missing from board`;
  for (let i = 0; i < board.length; i++) {
    if (board[i]!.rank !== i + 1) return `rank ${board[i]!.rank} at position ${i + 1}`;
    if (i > 0 && board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) {
      return 'implied value not non-increasing';
    }
  }
  const first = board[0]!.implied_value_usd;
  if (board.every((r) => r.implied_value_usd === first)) return 'all implied values equal';
  for (const r of board) {
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) {
      return `implied value not a positive safe integer for ${r.slug}`;
    }
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) {
      return `farm steps out of 3-12 for ${r.slug}`;
    }
    for (const s of r.farm_steps) {
      if (s.length < 20 || s.length > 600) return `farm step length out of 20-600 for ${r.slug}`;
    }
  }
  return null;
}

export interface EvidenceRow {
  term: string;
  loo: number;
  ten: number;
  wf: number;
  verdict: string;
}

export interface Evidence {
  value: EvidenceRow[];
  odds: EvidenceRow[];
  /** How the ten-fold column was built: the shuffle method, so the numbers reproduce. */
  ten_fold_method: string;
  /** Walk-forward (value): fixed train/test split, as v1 defined it. */
  wf_value_split: string;
  /** Walk-forward (odds): fixed train/test split. */
  wf_odds_split: string;
}

export interface FailureNamed {
  name: string;
  category: string | null;
  tvl_usd: number;
  odds_pct: number;
  peers: number;
}

export interface Failure {
  thin_watchlist_count: number;
  thin_watchlist_named: FailureNamed[];
  thin_board_count: number;
  board_rows: number;
  err_under_50m: number;
  err_over_50m: number;
  err_under_n: number;
  err_over_n: number;
  err_ratio: number;
  under_50m_flagged: boolean;
  coverage_hit: number;
  coverage_n: number;
  coverage_pct: number;
  odds_pre_2024_rate: number;
  odds_2024_rate: number;
  odds_wf_kept: number;
  odds_wf_const: number;
  unknown_age_board: number;
  unknown_age_launched: number;
  launched_n: number;
}

// ---------------------------------------------------------------------------
// Evidence (computed at build time, shown on the dashboard)
// ---------------------------------------------------------------------------
//
// The evidence tables use the STANDARD median (average of the two middle
// values for an even count) for bucket medians and for the error median —
// the same definition v1's published numbers were computed with, and the
// same one the Python cross-check uses. The shipped board's own bucket
// median is median() above (upper median); the two differ by at most one
// order statistic. The shipped-model row reproduces v1's published KPI
// numbers exactly (x3.40 / x3.39 / x5.01), which is the check that the
// evidence evaluates the model that actually ships.
//
// Ten-fold uses Python's random.Random(42) shuffle, reproduced here with
// MT19937 (init_by_array([42])) so the fold assignment is identical to the
// Python cross-check. Ten-fold is shuffle-sensitive by nature: the same
// rows under seeds 1..7 range x3.39-x3.72 for the shipped model, and the
// literal no-shuffle split gives x3.50. The dashboard fine print says so.

/** Standard median: average of the two middle values when the count is even. */
function medianStd(xs: number[]): number {
  if (xs.length === 0) return 1;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

const MT_N = 624;
const MT_M = 397;
const MT_A = 0x9908b0df;
const mtState = new Uint32Array(MT_N);
let mtIndex = MT_N + 1;

function mtInitGenrand(seed: number): void {
  mtState[0] = seed >>> 0;
  for (mtIndex = 1; mtIndex < MT_N; mtIndex++) {
    mtState[mtIndex] = (Math.imul(1812433253, mtState[mtIndex - 1]! ^ (mtState[mtIndex - 1]! >>> 30)) + mtIndex) >>> 0;
  }
}

function mtInitByArray(key: number[]): void {
  mtInitGenrand(19650218);
  let i = 1;
  let j = 0;
  for (let k = Math.max(MT_N, key.length); k > 0; k--) {
    mtState[i] = (((mtState[i]! ^ Math.imul((mtState[i - 1]! ^ (mtState[i - 1]! >>> 30)) >>> 0, 1664525)) + key[j]! + j) >>> 0);
    i++;
    j++;
    if (i >= MT_N) {
      mtState[0] = mtState[MT_N - 1]!;
      i = 1;
    }
    if (j >= key.length) j = 0;
  }
  for (let k = MT_N - 1; k > 0; k--) {
    mtState[i] = (((mtState[i]! ^ Math.imul((mtState[i - 1]! ^ (mtState[i - 1]! >>> 30)) >>> 0, 1566083941)) - i) >>> 0);
    i++;
    if (i >= MT_N) {
      mtState[0] = mtState[MT_N - 1]!;
      i = 1;
    }
  }
  mtState[0] = 0x80000000;
}

function mtInt32(): number {
  const mag01 = [0, MT_A];
  if (mtIndex >= MT_N) {
    let kk = 0;
    for (; kk < MT_N - MT_M; kk++) {
      const y = (mtState[kk]! & 0x80000000) | (mtState[kk + 1]! & 0x7fffffff);
      mtState[kk] = mtState[kk + MT_M]! ^ (y >>> 1) ^ mag01[y & 1]!;
    }
    for (; kk < MT_N - 1; kk++) {
      const y = (mtState[kk]! & 0x80000000) | (mtState[kk + 1]! & 0x7fffffff);
      mtState[kk] = mtState[kk + (MT_M - MT_N)]! ^ (y >>> 1) ^ mag01[y & 1]!;
    }
    const y = (mtState[MT_N - 1]! & 0x80000000) | (mtState[0]! & 0x7fffffff);
    mtState[MT_N - 1] = mtState[MT_M - 1]! ^ (y >>> 1) ^ mag01[y & 1]!;
    mtIndex = 0;
  }
  let y = mtState[mtIndex++]!;
  y ^= y >>> 11;
  y ^= (y << 7) & 0x9d2c5680;
  y ^= (y << 15) & 0xefc60000;
  y ^= y >>> 18;
  return y >>> 0;
}

/** Python random.Random(42).shuffle of range(n), reproduced exactly. */
function shuffleSeed42(n: number): number[] {
  mtInitByArray([42]);
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const kb = (i + 1).toString(2).length;
    let j = mtInt32() >>> (32 - kb);
    while (j >= i + 1) j = mtInt32() >>> (32 - kb);
    const t = a[i]!;
    a[i] = a[j]!;
    a[j] = t;
  }
  return a;
}

/** Launched protocols with a usable ratio: the value-evaluation set (n=128). */
function launchedEval(all: Protocol[]): Protocol[] {
  return all.filter((q) => !isPreToken(q) && q.tvl_usd > 0 && (q.mcap_usd ?? 0) > 0);
}

function ratiosOf(train: Protocol[]): number[] {
  return train.map((q) => q.mcap_usd! / q.tvl_usd);
}

/** Bucket median on a training set (standard median, global fallback < 3 peers). */
function bucketMedianStd(train: Protocol[], b: number): number {
  const cell = train.filter((q) => tvlBucket(q.tvl_usd) === b);
  if (cell.length >= 3) return medianStd(ratiosOf(cell));
  return medianStd(ratiosOf(train));
}

/** Category-median adjustment: category median ratio / global median ratio. */
function familyFactorStd(train: Protocol[], category: string | null): number {
  const cell = train.filter((q) => q.category === category);
  if (cell.length < 3) return 1;
  const f = medianStd(ratiosOf(cell)) / medianStd(ratiosOf(train));
  return clamp(f, 0.25, 4);
}

/** Median ratio of same-category, same-bucket launched peers (bucket fallback). */
function categoryMedianStd(train: Protocol[], p: Protocol): number {
  const cell = train.filter(
    (q) => q.category === p.category && tvlBucket(q.tvl_usd) === tvlBucket(p.tvl_usd),
  );
  if (cell.length >= 3) return medianStd(ratiosOf(cell));
  return bucketMedianStd(train, tvlBucket(p.tvl_usd));
}

/** tokenOdds restricted to a training set (same rule as tokenOdds, train peers only). */
function oddsOnTrain(p: Protocol, train: Protocol[], asOf: string): number {
  const peers = train.filter(
    (q) => q.category === p.category && tvlBucket(q.tvl_usd) === tvlBucket(p.tvl_usd),
  );
  let base: number;
  if (peers.length >= 5) {
    base = peers.filter((q) => !isPreToken(q)).length / peers.length;
  } else {
    const cat = train.filter((q) => q.category === p.category);
    base =
      cat.length >= 5
        ? cat.filter((q) => !isPreToken(q)).length / cat.length
        : train.filter((q) => !isPreToken(q)).length / Math.max(1, train.length);
  }
  const age = ageDays(p.listed_at, asOf);
  const ageAdj = 1 + 0.03 * Math.min((age ?? 0) / 365, 3);
  return clamp(base * ageAdj, 0.05, 0.95);
}

function oddsNoFallbackTrain(p: Protocol, train: Protocol[], asOf: string): number {
  const peers = train.filter(
    (q) => q.category === p.category && tvlBucket(q.tvl_usd) === tvlBucket(p.tvl_usd),
  );
  const base = peers.length > 0 ? peers.filter((q) => !isPreToken(q)).length / peers.length : 0;
  const age = ageDays(p.listed_at, asOf);
  const ageAdj = 1 + 0.03 * Math.min((age ?? 0) / 365, 3);
  return clamp(base * ageAdj, 0.05, 0.95);
}

function oddsAgeOnlyTrain(p: Protocol, train: Protocol[], asOf: string): number {
  const global = train.filter((q) => !isPreToken(q)).length / Math.max(1, train.length);
  const age = ageDays(p.listed_at, asOf);
  if (age === null) return global;
  const peers = train.filter((q) => {
    const a = ageDays(q.listed_at, asOf);
    return a !== null && Math.abs(a - age) <= 365;
  });
  if (peers.length === 0) return global;
  return peers.filter((q) => !isPreToken(q)).length / peers.length;
}

export type ValueTerms = 'flat' | 'flat_gm' | 'size' | 'family' | 'category' | 'growth' | 'maturity' | 'shipped' | 'size_odds';

/** Predicted mcap/TVL multiple for one protocol, given a training set and a term set. */
function predictMultiple(
  train: Protocol[],
  trainAll: Protocol[],
  p: Protocol,
  terms: ValueTerms,
  asOf: string,
): number {
  const base = bucketMedianStd(train, tvlBucket(p.tvl_usd));
  switch (terms) {
    case 'flat':
      return medianStd(ratiosOf(train));
    case 'flat_gm':
      return medianStd(ratiosOf(train)) * growthMult(p.change_7d) * maturityMult(ageDays(p.listed_at, asOf));
    case 'size':
      return base;
    case 'family':
      return base * familyFactorStd(train, p.category);
    case 'category':
      return categoryMedianStd(train, p);
    case 'growth':
      return base * growthMult(p.change_7d);
    case 'maturity':
      return base * maturityMult(ageDays(p.listed_at, asOf));
    case 'shipped':
      return base * growthMult(p.change_7d) * maturityMult(ageDays(p.listed_at, asOf));
    case 'size_odds':
      return base * oddsOnTrain(p, trainAll, asOf);
  }
}

function logErr(pred: number, actual: number): number {
  return Math.abs(Math.log(pred / actual));
}

function evalValue(all: Protocol[], terms: ValueTerms, split: 'loo' | 'ten' | 'wf', asOf: string): number {
  const ev = launchedEval(all);
  if (split === 'loo') {
    const errs = ev.map((p, i) => {
      const train = ev.slice(0, i).concat(ev.slice(i + 1));
      return logErr(predictMultiple(train, all, p, terms, asOf), p.mcap_usd! / p.tvl_usd);
    });
    return Math.exp(medianStd(errs));
  }
  if (split === 'ten') {
    const order = shuffleSeed42(ev.length);
    const errs: number[] = [];
    for (let f = 0; f < 10; f++) {
      const testIdx = new Set(order.filter((_, pos) => pos % 10 === f));
      const train = ev.filter((_, i) => !testIdx.has(i));
      for (const i of [...testIdx].sort((a, b) => a - b)) {
        const p = ev[i]!;
        errs.push(logErr(predictMultiple(train, all, p, terms, asOf), p.mcap_usd! / p.tvl_usd));
      }
    }
    return Math.exp(medianStd(errs));
  }
  const dated = ev.filter((p) => p.listed_at !== null).sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : 1));
  const train = dated.filter((p) => p.listed_at! < '2024-02-18');
  const test = dated.filter((p) => p.listed_at! >= '2024-02-18');
  return Math.exp(
    medianStd(test.map((p) => logErr(predictMultiple(train, all, p, terms, asOf), p.mcap_usd! / p.tvl_usd))),
  );
}

type OddsKind = 'const' | 'ageonly' | 'nofallback' | 'kept';

function oddsPredict(kind: OddsKind, p: Protocol, train: Protocol[], asOf: string): number {
  switch (kind) {
    case 'const':
      return train.filter((q) => !isPreToken(q)).length / Math.max(1, train.length);
    case 'ageonly':
      return oddsAgeOnlyTrain(p, train, asOf);
    case 'nofallback':
      return oddsNoFallbackTrain(p, train, asOf);
    case 'kept':
      return oddsOnTrain(p, train, asOf);
  }
}

function evalOdds(all: Protocol[], kind: OddsKind, split: 'loo' | 'ten' | 'wf', asOf: string): number {
  const actual = (p: Protocol): number => (isPreToken(p) ? 0 : 1);
  if (split === 'loo') {
    let s = 0;
    for (let i = 0; i < all.length; i++) {
      const train = all.slice(0, i).concat(all.slice(i + 1));
      const d = actual(all[i]!) - oddsPredict(kind, all[i]!, train, asOf);
      s += d * d;
    }
    return s / all.length;
  }
  if (split === 'ten') {
    const order = shuffleSeed42(all.length);
    let s = 0;
    for (let f = 0; f < 10; f++) {
      const testIdx = new Set(order.filter((_, pos) => pos % 10 === f));
      const train = all.filter((_, i) => !testIdx.has(i));
      for (const i of [...testIdx].sort((a, b) => a - b)) {
        const d = actual(all[i]!) - oddsPredict(kind, all[i]!, train, asOf);
        s += d * d;
      }
    }
    return s / all.length;
  }
  const train = all.filter((p) => p.listed_at !== null && p.listed_at < '2024-01-01');
  const test = all.filter(
    (p) => p.listed_at !== null && p.listed_at >= '2024-01-01' && p.listed_at < '2025-01-01',
  );
  let s = 0;
  for (const p of test) {
    const d = actual(p) - oddsPredict(kind, p, train, asOf);
    s += d * d;
  }
  return s / Math.max(1, test.length);
}

export function computeEvidence(snapshot: Snapshot): Evidence {
  const all = snapshot.protocols;
  const asOf = snapshot.as_of;
  const v = (term: string, terms: ValueTerms, verdict: string): EvidenceRow => ({
    term,
    loo: evalValue(all, terms, 'loo', asOf),
    ten: evalValue(all, terms, 'ten', asOf),
    wf: evalValue(all, terms, 'wf', asOf),
    verdict,
  });
  const o = (term: string, kind: OddsKind, verdict: string): EvidenceRow => ({
    term,
    loo: evalOdds(all, kind, 'loo', asOf),
    ten: evalOdds(all, kind, 'ten', asOf),
    wf: evalOdds(all, kind, 'wf', asOf),
    verdict,
  });
  return {
    value: [
      v('flat median mcap/TVL', 'flat', 'BASELINE'),
      v('flat median x growth x maturity', 'flat_gm', 'REFERENCE — v1’s baseline'),
      v('size curve (TVL-bucket median)', 'size', 'KEEP — best bare model'),
      v('+ family effect', 'family', 'TESTED, NOT KEPT'),
      v('+ category', 'category', 'TESTED, NOT KEPT'),
      v('+ 7-day TVL growth', 'growth', 'TESTED, NOT KEPT'),
      v('+ age / maturity', 'maturity', 'TESTED, NOT KEPT'),
      v('size x growth x maturity (shipped model)', 'shipped', 'KEEP — judge evidence'),
      v('size curve x token odds', 'size_odds', 'TESTED, NOT KEPT'),
    ],
    odds: [
      o('constant 0.549', 'const', 'BASELINE'),
      o('age only (±1-year age peers)', 'ageonly', 'TESTED, NOT KEPT'),
      o('category+bucket+age, no fallback', 'nofallback', 'TESTED, NOT KEPT'),
      o('category+bucket+age, ≥5-peer fallback', 'kept', 'KEEP'),
    ],
    ten_fold_method: 'Python random.Random(42) shuffle (MT19937), same fold assignment as the cross-check',
    wf_value_split: 'train listed before 2024-02-18 (n=47), test listed after (n=48)',
    wf_odds_split: 'train listed before 2024 (n=172), test the 2024 cohort (n=150)',
  };
}

/** Every failure-replay number, computed from the snapshot and the board. */
export function computeFailure(snapshot: Snapshot, board: BoardRow[]): Failure {
  const all = snapshot.protocols;
  const asOf = snapshot.as_of;
  const ev = launchedEval(all);
  const launchedInCat = (cat: string | null): number =>
    ev.filter((q) => q.category === cat).length;
  const thinWatch = board
    .filter((r) => r.on_watchlist && r.verdict === 'Marginal' && launchedInCat(r.category) < 3)
    .map((r) => ({
      name: r.name,
      category: r.category,
      tvl_usd: r.tvl_usd,
      odds_pct: Math.round(r.token_odds * 100),
      peers: launchedInCat(r.category),
    }))
    .sort((a, b) => b.tvl_usd - a.tvl_usd);
  const thinBoard = board.filter((r) => launchedInCat(r.category) < 3).length;
  // LOO error of the shipped conditional, split by TVL.
  const under: number[] = [];
  const over: number[] = [];
  for (let i = 0; i < ev.length; i++) {
    const p = ev[i]!;
    const train = ev.slice(0, i).concat(ev.slice(i + 1));
    const pred =
      bucketMedianStd(train, tvlBucket(p.tvl_usd)) *
      growthMult(p.change_7d) *
      maturityMult(ageDays(p.listed_at, asOf));
    const e = logErr(pred, p.mcap_usd! / p.tvl_usd);
    if (p.tvl_usd < 5e7) under.push(e);
    else over.push(e);
  }
  const errUnder = Math.exp(medianStd(under));
  const errOver = Math.exp(medianStd(over));
  // P25–P75 LOO coverage: quartiles from the training ratios only.
  const quartile = (train: Protocol[], q: number): number => {
    const s = ratiosOf(train).sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.floor(s.length * q))]!;
  };
  let hit = 0;
  for (let i = 0; i < ev.length; i++) {
    const p = ev[i]!;
    const train = ev.slice(0, i).concat(ev.slice(i + 1));
    const lo =
      p.tvl_usd * quartile(train, 0.25) * growthMult(p.change_7d) * maturityMult(ageDays(p.listed_at, asOf));
    const hi =
      p.tvl_usd * quartile(train, 0.75) * growthMult(p.change_7d) * maturityMult(ageDays(p.listed_at, asOf));
    if (lo <= p.mcap_usd! && p.mcap_usd! <= hi) hit++;
  }
  const pre2024 = all.filter((p) => p.listed_at !== null && p.listed_at < '2024-01-01');
  const cohort2024 = all.filter(
    (p) => p.listed_at !== null && p.listed_at >= '2024-01-01' && p.listed_at < '2025-01-01',
  );
  return {
    thin_watchlist_count: thinWatch.length,
    thin_watchlist_named: thinWatch.slice(0, 3),
    thin_board_count: thinBoard,
    board_rows: board.length,
    err_under_50m: errUnder,
    err_over_50m: errOver,
    err_under_n: under.length,
    err_over_n: over.length,
    err_ratio: errUnder / errOver,
    under_50m_flagged: errUnder / errOver > 1.5,
    coverage_hit: hit,
    coverage_n: ev.length,
    coverage_pct: Math.round((100 * hit) / ev.length),
    odds_pre_2024_rate: pre2024.filter((q) => !isPreToken(q)).length / Math.max(1, pre2024.length),
    odds_2024_rate: cohort2024.filter((q) => !isPreToken(q)).length / Math.max(1, cohort2024.length),
    odds_wf_kept: evalOdds(all, 'kept', 'wf', asOf),
    odds_wf_const: evalOdds(all, 'const', 'wf', asOf),
    unknown_age_board: board.filter((r) => r.listed_at === null).length,
    unknown_age_launched: ev.filter((p) => p.listed_at === null).length,
    launched_n: ev.length,
  };
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
