/**
 * Sentinel — rule engine.
 *
 * A rule is plain English in, structured rule out. Supported shape:
 *
 *   "buy WETH when it dips N% below its 24h TWAP,
 *    max M ETH per trade, at most K trades"
 *   "sell WETH when it rises N% above its 24h TWAP,
 *    max M ETH per trade, at most K trades"
 *
 * Only WETH rules are supported (the whole price machinery is
 * WETH-priced), and only the coherent pairings: buy the dip, sell the
 * rally. Anything else — a USDC rule, "sell ... dips", "buy ... rises",
 * a zero/negative size, zero trades, or trailing garbage after the
 * rule — is rejected with a clear error rather than guessed at.
 * Direction: "dips ... below" = buy the dip (price <= TWAP * (1 - N%));
 * "rises ... above" = sell the rally (price >= TWAP * (1 + N%)).
 *
 * Everything is RELATIVE (price vs the pool's own 24h TWAP) and all
 * comparisons are integer math on scaled prices (USDC per WETH * 1e6).
 * No absolute price levels anywhere — the Sepolia pool price is a testnet
 * artifact and must never be treated as a real-world level.
 *
 * Expiry: a rule may carry an optional ISO expiry; without one it runs
 * until its trade cap is hit or the kill switch fires.
 */
import { GUARDRAILS } from './config.js';

export type Side = 'buy' | 'sell';
export type Direction = 'dip' | 'rally';

export interface Rule {
  /** Original plain-English text, kept verbatim for the log + dashboard. */
  text: string;
  side: Side;
  /** Token being bought/sold: 'WETH' or 'USDC'. */
  token: 'WETH' | 'USDC';
  direction: Direction;
  /** Trigger threshold in basis points (200 bps = 2%). */
  thresholdBps: number;
  /** Max size of one trade, in ETH (as a decimal string, e.g. '0.005'). */
  maxTradeEth: string;
  /** Max trades this rule may execute. */
  maxTrades: number;
  /** Optional ISO expiry. */
  expiresAt?: string;
  /** How many trades this rule has already executed. */
  tradesExecuted: number;
}

export const DEFAULT_RULE_TEXT =
  'buy WETH when it dips 2% below its 24h TWAP, max 0.005 ETH per trade, at most 3 trades';

const RULE_RE =
  /^(buy|sell)\s+(WETH|USDC)\s+when\s+it\s+(dips|rises)\s+(\d+(?:\.\d+)?)%\s+(below|above)\s+(?:its\s+)?24h\s+(?:TWAP|average)(?:,?\s+max\s+(\d+(?:\.\d+)?)\s+ETH\s+per\s+trade)?(?:,?\s+at\s+most\s+(\d+)\s+trades?)?\s*\.?$/i;

export function parseRule(text: string): Rule {
  const m = RULE_RE.exec(text.trim());
  if (!m) {
    throw new Error(
      'Rule not understood. Expected: "buy WETH when it dips N% below its 24h TWAP, max M ETH per trade, at most K trades" or "sell WETH when it rises N% above its 24h TWAP, ..."',
    );
  }
  const [, sideRaw, tokenRaw, verbRaw, pctRaw, relRaw, maxEthRaw, maxTradesRaw] = m;
  const side = sideRaw.toLowerCase() as Side;
  const token = tokenRaw.toUpperCase() as 'WETH' | 'USDC';
  const direction: Direction = verbRaw.toLowerCase() === 'dips' ? 'dip' : 'rally';
  // Only WETH rules: the price machinery is WETH-priced (USDC per WETH).
  if (token !== 'WETH') {
    throw new Error(`Only WETH rules are supported (got "${token}") — the pool price is USDC per WETH`);
  }
  // "dips below" and "rises above" are the coherent pairings; reject the
  // contradictory ones rather than guessing.
  if ((direction === 'dip') !== (relRaw.toLowerCase() === 'below')) {
    throw new Error(`Contradictory rule: "${verbRaw} ${pctRaw}% ${relRaw}" — use "dips ... below" or "rises ... above"`);
  }
  // The executor only implements buy-the-dip and sell-the-rally; a
  // "sell ... dips" or "buy ... rises" rule would execute the wrong side.
  if ((side === 'buy') !== (direction === 'dip')) {
    throw new Error(`Unsupported rule: "${side} ... ${verbRaw}" — only "buy ... dips" and "sell ... rises" are implemented`);
  }
  const thresholdBps = Math.round(parseFloat(pctRaw) * 100);
  if (thresholdBps <= 0 || thresholdBps >= 10_000) {
    throw new Error(`Threshold ${pctRaw}% out of range (0–100%)`);
  }
  const maxTradeEth = maxEthRaw ?? GUARDRAILS.maxTradeEth;
  const maxTrades = maxTradesRaw ? parseInt(maxTradesRaw, 10) : GUARDRAILS.maxTrades;
  if (parseFloat(maxTradeEth) <= 0) {
    throw new Error(`max ${maxTradeEth} ETH per trade must be positive`);
  }
  if (maxTrades < 1) {
    throw new Error(`"at most ${maxTrades} trades" must be at least 1`);
  }
  if (parseFloat(maxTradeEth) > parseFloat(GUARDRAILS.maxTradeEth)) {
    throw new Error(`max ${maxTradeEth} ETH per trade exceeds the guardrail cap of ${GUARDRAILS.maxTradeEth} ETH`);
  }
  if (maxTrades > GUARDRAILS.maxTrades) {
    throw new Error(`at most ${maxTrades} trades exceeds the guardrail cap of ${GUARDRAILS.maxTrades} trades`);
  }
  return {
    text: text.trim(),
    side,
    token,
    direction,
    thresholdBps,
    maxTradeEth,
    maxTrades,
    tradesExecuted: 0,
  };
}

export interface Evaluation {
  triggered: boolean;
  /** Human-readable reason, always logged. */
  reason: string;
  /** Deviation of spot from TWAP in basis points (negative = below TWAP). */
  deviationBps: number;
}

/**
 * Evaluate the rule against spot price and TWAP (both USDC per WETH,
 * scaled by 1e6). Integer math only.
 */
export function evaluateRule(rule: Rule, spotScaled: bigint, twapScaled: bigint): Evaluation {
  // deviationBps = (spot - twap) / twap * 10000, rounded toward zero.
  const deviationBps = Number(((spotScaled - twapScaled) * 10_000n) / twapScaled);
  if (rule.direction === 'dip') {
    const triggered = deviationBps <= -rule.thresholdBps;
    return {
      triggered,
      deviationBps,
      reason: triggered
        ? `TRIGGER: spot ${deviationBps} bps below 24h TWAP (threshold -${rule.thresholdBps} bps) — ${rule.side} ${rule.token}`
        : `no trigger: spot ${deviationBps} bps vs TWAP, needs <= -${rule.thresholdBps} bps`,
    };
  }
  const triggered = deviationBps >= rule.thresholdBps;
  return {
    triggered,
    deviationBps,
    reason: triggered
      ? `TRIGGER: spot +${deviationBps} bps above 24h TWAP (threshold +${rule.thresholdBps} bps) — ${rule.side} ${rule.token}`
      : `no trigger: spot +${deviationBps} bps vs TWAP, needs >= +${rule.thresholdBps} bps`,
  };
}
