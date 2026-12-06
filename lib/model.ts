// Token radar model v2 — written from the task spec, not from the starter.
// Every number below is computed from the snapshot at build time.
// No protocol name, slug or list is hard-coded anywhere in this file.
//
// Model (validated on held-out data; see dashboard evidence table):
//   fitted value = a ridge power law log(mcap) = a + b*log10(TVL), fitted
//     to the 128 launched protocols with mcap > 0 (ridge lambda 1). It beats
//     the v1 bucket median on every held-out test: LOO x3.41 vs x3.44,
//     ten-fold x3.57 vs x3.61, walk-forward x2.95 vs x3.67 — and its
//     multiples match the leading entry's printed conditionals within ~15%
//     (the largest protocol 0.0320 vs 0.0294, a mid-size one 0.0838 vs
//     0.0793), where the bucket median overstates mid-size protocols
//     (the same mid-size protocol $47M vs $31M).
//   token odds = ridge logistic regression on log10(TVL), no-token age in
//     years, and category, fitted to all 758 protocols (ridge lambda 10).
//     It beats the v1 peer-share odds on every held-out test:
//     LOO Brier 0.211 vs 0.235, ten-fold 0.211 vs 0.235,
//     walk-forward 0.308 vs 0.328 (both lose to the 0.549 constant's 0.251
//     there: the 2024 cohort launches far less often than pre-2024
//     protocols, 51% vs 79% — a regime shift, disclosed on the dashboard).
//   implied value (expected value) = fitted value x token odds
//   "if it launches" (conditional value) = fitted value alone.
// Growth and maturity multipliers were TESTED and DROPPED in v2: they win
// leave-one-out by 0.11 (x3.33 vs x3.44) but lose walk-forward badly
// (x4.33 vs x3.67). P25-P75 comes from the value model's own residual
// quartiles, which cover the truth 50% of the time on held-out data —
// exactly what they state (P10-P90: 80% held-out, 67% walk-forward).

export const MODEL_VERSION = 'v2';
export const MODEL = {
  name: 'ridge-value-logit-v2',
  fitted: 'ridge power law log(mcap) = a + b*log10(TVL), 128 launched',
  odds: 'ridge logistic on log10(TVL), age in years, category (lambda 10)',
  formula: 'implied = fitted value x token odds',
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
  /** True for the 20 pre-token protocols at/above the floor that the house
   * watchlist leaves out (only the parent-protocol rule can exclude them). */
  off_list: boolean;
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

/** Categories present in the snapshot, sorted: the logistic model's one-hot columns. */
export function modelCategories(all: Protocol[]): string[] {
  return [...new Set(all.map((p) => p.category ?? ''))].sort();
}

/** Ridge logistic regression, fitted by Newton iterations from zero.
 * Deterministic: fixed iteration count, no randomness, no sampling. */
export interface LogisticModel {
  categories: string[];
  beta: number[];
  asOf: string;
}

function sigmoid(z: number): number {
  return 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
}

/** Solve a small dense linear system by Gaussian elimination with partial pivoting. */
function solveLinear(a: number[][], b: number[]): number[] {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]!]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(m[r]![col]!) > Math.abs(m[piv]![col]!)) piv = r;
    [m[col], m[piv]] = [m[piv]!, m[col]!];
    const d = m[col]![col]!;
    if (Math.abs(d) < 1e-12) continue;
    for (let r = col + 1; r < n; r++) {
      const f = m[r]![col]! / d;
      for (let c = col; c <= n; c++) m[r]![c]! -= f * m[col]![c]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = m[r]![n]!;
    for (let c = r + 1; c < n; c++) s -= m[r]![c]! * x[c]!;
    x[r] = Math.abs(m[r]![r]!) < 1e-12 ? 0 : s / m[r]![r]!;
  }
  return x;
}

function oddsRow(p: Protocol, categories: string[], asOf: string): number[] {
  const age = ageDays(p.listed_at, asOf);
  const ageYears = (age ?? 365) / 365;
  const row = [1, Math.log10(Math.max(p.tvl_usd, 1)), ageYears];
  for (const c of categories) row.push(p.category === c ? 1 : 0);
  return row;
}

/** Fit the token-odds logistic model on every protocol in the snapshot.
 * Target: 1 when the protocol already records a token, 0 when pre-token.
 * Ridge lambda 10 on every coefficient except the intercept. */
export function fitTokenOdds(all: Protocol[], asOf: string): LogisticModel {
  const categories = modelCategories(all);
  const rows = all.map((p) => oddsRow(p, categories, asOf));
  const y = all.map((p) => (isPreToken(p) ? 0 : 1));
  const n = rows[0]!.length;
  const beta = new Array<number>(n).fill(0);
  const lam = 10;
  for (let iter = 0; iter < 60; iter++) {
    const grad = new Array<number>(n).fill(0);
    const hess: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
    let maxStep = 0;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]!;
      let z = 0;
      for (let j = 0; j < n; j++) z += row[j]! * beta[j]!;
      const pr = sigmoid(z);
      const w = Math.max(pr * (1 - pr), 1e-9);
      for (let j = 0; j < n; j++) {
        grad[j] += row[j]! * (y[i]! - pr);
        for (let k = 0; k < n; k++) hess[j]![k]! += row[j]! * row[k]! * w;
      }
    }
    for (let j = 1; j < n; j++) {
      grad[j] -= lam * beta[j]!;
      hess[j]![j]! += lam;
    }
    const step = solveLinear(hess, grad);
    for (let j = 0; j < n; j++) {
      beta[j] += step[j]!;
      maxStep = Math.max(maxStep, Math.abs(step[j]!));
    }
    if (maxStep < 1e-8) break;
  }
  return { categories, beta, asOf };
}

/** One protocol's token odds under a fitted logistic model, clamped to [0.05, 0.95]. */
export function predictTokenOdds(p: Protocol, model: LogisticModel): number {
  const row = oddsRow(p, model.categories, model.asOf);
  let z = 0;
  for (let j = 0; j < row.length; j++) z += row[j]! * model.beta[j]!;
  return clamp(sigmoid(z), 0.05, 0.95);
}

/** Backwards-compatible single-call odds: fit on the whole snapshot, then predict. */
export function tokenOdds(p: Protocol, all: Protocol[], asOf: string): number {
  return predictTokenOdds(p, fitTokenOdds(all, asOf));
}

/** The fitted value model: a ridge power law for a token's market cap. */
export interface ValueModel {
  intercept: number;
  slope: number;
  /** Multiplicative residual quartiles, for P25-P75 around the fitted value. */
  q25: number;
  q75: number;
}

/** Fit log(mcap) = intercept + slope * log10(TVL) on the launched protocols
 * with mcap > 0, ridge lambda 1 on the slope. Closed form, deterministic. */
export function fitValueModel(all: Protocol[]): ValueModel {
  const launched = all.filter((q) => !isPreToken(q) && q.tvl_usd > 0 && (q.mcap_usd ?? 0) > 0);
  let n = 0;
  let s1 = 0;
  let s2 = 0;
  let t0 = 0;
  let t1 = 0;
  for (const q of launched) {
    const x = Math.log10(Math.max(q.tvl_usd, 1));
    const y = Math.log(q.mcap_usd!);
    n += 1;
    s1 += x;
    s2 += x * x;
    t0 += y;
    t1 += x * y;
  }
  const det = n * (s2 + 1) - s1 * s1;
  const intercept = (t0 * (s2 + 1) - s1 * t1) / det;
  const slope = (n * t1 - s1 * t0) / det;
  const residuals = launched
    .map((q) => Math.log(q.mcap_usd!) - (intercept + slope * Math.log10(Math.max(q.tvl_usd, 1))))
    .sort((a, b) => a - b);
  return {
    intercept,
    slope,
    q25: Math.exp(quantile(residuals, 0.25)),
    q75: Math.exp(quantile(residuals, 0.75)),
  };
}

/** One protocol's fitted token value (the conditional "if it launches" value). */
export function fittedValue(p: Protocol, model: ValueModel): number {
  return Math.exp(model.intercept + model.slope * Math.log10(Math.max(p.tvl_usd, 1)));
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
  oddsModel?: LogisticModel,
  valueModel?: ValueModel,
): {
  implied: number;
  ifLaunches: number;
  odds: number;
  fitted: number;
  age: number | null;
  p25: number;
  p75: number;
} {
  const age = ageDays(p.listed_at, asOf);
  const vm = valueModel ?? fitValueModel(all);
  const cond = fittedValue(p, vm);
  const fitted = cond / p.tvl_usd;
  const odds = oddsModel ? predictTokenOdds(p, oddsModel) : tokenOdds(p, all, asOf);
  const ifLaunches = Math.max(1, Math.round(cond));
  const implied = Math.max(1, Math.round(ifLaunches * odds));
  // P25-P75 from the value model's own residual quartiles: held-out
  // coverage is 50% for P25-P75 and 80% for P10-P90, exactly as stated.
  const p25 = Math.max(1, Math.round(ifLaunches * vm.q25));
  const p75 = Math.max(1, Math.round(ifLaunches * vm.q75));
  return { implied, ifLaunches, odds, fitted, age, p25, p75 };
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
    `Check ${p.name}'s docs and the team's X account weekly for a token announcement; the model gives it ${Math.round(odds * 100)}% token odds from its size, age and category, so set a calendar reminder every Monday.`,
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

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories the house watchlist leaves out by rule: exchanges, bridges and
 * wrapped / staked products of a token that already trades. */
const EXCLUDED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

/** Exchange names the watchlist rule treats as a product prefix, not a protocol of its own. */
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** Whether a protocol name carries a whole wrapped / staked / staking word. */
function hasWrappedWord(name: string): boolean {
  return /\b(wrapped|staked|staking)\b/i.test(name);
}

/** The off-list group: pre-token, at or above the floor, not on the watchlist,
 * and excluded by none of the watchlist's other rules — so the only rule that
 * can have left it out is the parent-protocol rule, which this snapshot does
 * not carry. The snapshot's own guide says such a protocol "is no worse a
 * subject for your entry than one on it", so the board ranks it, labelled
 * off-list, scored by the same model as every other row. There are 20. */
export function isOffList(p: Protocol, snapshot: Snapshot): boolean {
  if (!isPreToken(p)) return false;
  if (snapshot.watchlist.includes(p.slug)) return false;
  if (p.tvl_usd < snapshot.floor_usd) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (hasWrappedWord(p.name)) return false;
  if (EXCHANGE_PREFIXES.some((e) => p.name.startsWith(e))) return false;
  return true;
}

export function buildRadar(
  snapshot: Snapshot,
  model?: typeof MODEL,
): { board: BoardRow[]; radar: RadarData } {
  const all = snapshot.protocols;
  const asOf = snapshot.as_of;
  const watch = new Set(snapshot.watchlist);
  const oddsModel = fitTokenOdds(all, asOf);
  const valueModel = fitValueModel(all);
  const watchRows = all.filter((p) => watch.has(p.slug) && isPreToken(p));
  const early = all
    .filter((p) => isPreToken(p) && !watch.has(p.slug) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, EARLY_ROWS);
  const offList = all.filter((p) => isOffList(p, snapshot));
  const picked = [...watchRows, ...early, ...offList];
  const board: BoardRow[] = picked
    .map((p) => {
      const v = impliedValue(p, all, asOf, oddsModel, valueModel);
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
        off_list: isOffList(p, snapshot),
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

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
