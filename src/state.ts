/**
 * Sentinel — persistent agent state.
 *
 * The rule's trade cap (max 3 trades) must hold across runs, not just
 * within one process: the hourly watch runs the agent once per run, and
 * each run starts with a fresh in-memory rule. So the executed-trade
 * count lives in logs/state.json, keyed by the rule text — a different
 * rule resets the count. Only GENUINE rule-triggered trades count;
 * manual-test swaps are executor checks, not rule executions, and never
 * increment the persisted count.
 *
 * This file is local runtime state (gitignored) — it is NOT committed.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export interface AgentState {
  ruleText: string;
  tradesExecuted: number;
}

const STATE_PATH = join(process.cwd(), 'logs', 'state.json');

export function loadState(ruleText: string): AgentState {
  try {
    if (!existsSync(STATE_PATH)) return { ruleText, tradesExecuted: 0 };
    const parsed = JSON.parse(readFileSync(STATE_PATH, 'utf-8')) as Partial<AgentState>;
    if (parsed.ruleText !== ruleText) return { ruleText, tradesExecuted: 0 };
    const n = Number(parsed.tradesExecuted);
    return { ruleText, tradesExecuted: Number.isFinite(n) && n > 0 ? Math.floor(n) : 0 };
  } catch {
    return { ruleText, tradesExecuted: 0 };
  }
}

export function saveState(state: AgentState): void {
  const dir = dirname(STATE_PATH);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  writeFileSync(STATE_PATH, JSON.stringify(state, null, 2) + '\n');
}
