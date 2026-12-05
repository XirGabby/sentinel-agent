/**
 * Sentinel — decision log.
 *
 * Append-only JSONL: one line per evaluation / trade / refusal, with the
 * rule text, spot price, TWAP, deviation, reasoning, and (for trades)
 * the quote and tx hash. This is the audit trail the dashboard shows
 * and the judges can verify on Etherscan Sepolia.
 */
import { appendFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

export interface DecisionEntry {
  ts: string;
  kind: 'evaluation' | 'trade' | 'refusal' | 'funding' | 'manual-test';
  /** True for entries from the honestly-labeled demo mode (same engine
   *  and guardrails, tighter threshold, disclosed on the dashboard).
   *  Demo trades never count toward the production rule's cap. */
  demo?: boolean;
  ruleText?: string;
  spotUsdcPerWeth?: string;
  twapUsdcPerWeth?: string;
  twapSource?: 'oracle' | 'session';
  deviationBps?: number;
  reason: string;
  tokenIn?: string;
  tokenOut?: string;
  amountIn?: string;
  amountOutQuoted?: string;
  amountOutMinimum?: string;
  /** Actual amount out, from the tokenOut balance delta across the swap. */
  amountOutActual?: string;
  txHash?: string;
  blockNumber?: string;
}

const LOG_PATH = join(process.cwd(), 'logs', 'decisions.jsonl');

export function logDecision(entry: Omit<DecisionEntry, 'ts'>): void {
  const dir = dirname(LOG_PATH);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  appendFileSync(LOG_PATH, JSON.stringify({ ts: new Date().toISOString(), ...entry }) + '\n');
  console.log(`[log] ${entry.kind}: ${entry.reason}${entry.txHash ? ` tx=${entry.txHash}` : ''}`);
}

export function logPath(): string {
  return LOG_PATH;
}
