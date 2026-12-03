/**
 * Sentinel — guardrails.
 *
 * Every check in this file runs BEFORE any transaction is built or sent.
 * If any check fails, the agent logs the refusal and does nothing. There
 * is no code path that sends a transaction without passing through
 * `checkTrade`.
 *
 * - Token allowlist: only WETH and USDC may ever be traded.
 * - Per-trade cap: 0.005 ETH-equivalent max (default; a rule may ask for
 *   less, never more).
 * - Max trades: 3 per rule lifetime (default; a rule may ask for fewer).
 * - Slippage: amountOutMinimum is always set from the live quote minus
 *   the slippage tolerance (100 bps = 1%). A quote that cannot meet it
 *   aborts the trade.
 * - Kill switch: if a file named KILL exists in the repo root, the agent
 *   halts immediately. Anyone can stop the agent by touching that file.
 * - Testnet only: the chain id is asserted to be Sepolia (11155111)
 *   before the wallet client is even built (see src/execute.ts).
 */
import { existsSync } from 'node:fs';
import { parseEther } from 'viem';
import { GUARDRAILS, USDC, WETH } from './config.js';
import type { Rule } from './rule.js';

export interface TradeRequest {
  tokenIn: `0x${string}`;
  tokenOut: `0x${string}`;
  /** Amount in, in the token's smallest unit. */
  amountIn: bigint;
  /** Amount in, expressed as ETH-equivalent for the cap check. For a
   *  USDC->WETH buy this is amountIn USDC converted at the quoted price;
   *  callers pass the ETH-equivalent they computed from the quote. */
  amountInEthEquivalent: bigint;
  /** Minimum acceptable amount out (from quote minus slippage). */
  amountOutMinimum: bigint;
  /** Quoted amount out (before slippage). */
  amountOutQuoted: bigint;
  rule: Rule;
}

export interface CheckResult {
  ok: boolean;
  reason: string;
}

export function killSwitchActive(repoRoot: string = process.cwd()): boolean {
  return existsSync(`${repoRoot}/${GUARDRAILS.killSwitchFile}`);
}

export function checkTrade(req: TradeRequest, repoRoot: string = process.cwd()): CheckResult {
  if (killSwitchActive(repoRoot)) {
    return { ok: false, reason: 'REFUSED: kill switch active (KILL file present)' };
  }
  const allowlist = GUARDRAILS.allowlist as readonly string[];
  if (!allowlist.includes(req.tokenIn) || !allowlist.includes(req.tokenOut)) {
    return { ok: false, reason: `REFUSED: token not on allowlist (in ${req.tokenIn}, out ${req.tokenOut})` };
  }
  if (req.tokenIn === req.tokenOut) {
    return { ok: false, reason: 'REFUSED: tokenIn == tokenOut' };
  }
  const cap = parseEther(GUARDRAILS.maxTradeEth);
  if (req.amountInEthEquivalent > cap) {
    return {
      ok: false,
      reason: `REFUSED: trade size exceeds per-trade cap of ${GUARDRAILS.maxTradeEth} ETH`,
    };
  }
  const ruleCap = parseEther(req.rule.maxTradeEth);
  if (req.amountInEthEquivalent > ruleCap) {
    return {
      ok: false,
      reason: `REFUSED: trade size exceeds the rule's max of ${req.rule.maxTradeEth} ETH per trade`,
    };
  }
  if (req.rule.tradesExecuted >= req.rule.maxTrades) {
    return {
      ok: false,
      reason: `REFUSED: rule already executed ${req.rule.tradesExecuted}/${req.rule.maxTrades} trades`,
    };
  }
  if (req.rule.expiresAt && Date.now() > Date.parse(req.rule.expiresAt)) {
    return { ok: false, reason: `REFUSED: rule expired at ${req.rule.expiresAt}` };
  }
  if (req.amountOutMinimum <= 0n) {
    return { ok: false, reason: 'REFUSED: amountOutMinimum must be positive' };
  }
  if (req.amountOutMinimum > req.amountOutQuoted) {
    return { ok: false, reason: 'REFUSED: amountOutMinimum exceeds quoted amountOut' };
  }
  // Slippage actually enforced: minimum must be within tolerance of quote.
  const minAllowed = (req.amountOutQuoted * BigInt(10_000 - GUARDRAILS.slippageBps)) / 10_000n;
  if (req.amountOutMinimum < minAllowed) {
    return {
      ok: false,
      reason: `REFUSED: amountOutMinimum below the slippage floor (${GUARDRAILS.slippageBps} bps)`,
    };
  }
  return { ok: true, reason: 'guardrails pass' };
}

/** Known token helpers for callers. */
export const TOKENS = { WETH, USDC } as const;
