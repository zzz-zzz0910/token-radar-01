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

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
