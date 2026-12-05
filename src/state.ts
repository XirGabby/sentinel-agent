/**
 * Sentinel — persistent agent state.
 *
 * The rule's trade cap (max 3 trades) must hold across runs, not just
 * within one process: the hourly watch runs the agent once per run, and
 * each run starts with a fresh in-memory rule. So executed-trade counts
 * live in logs/state.json, keyed BY RULE TEXT — each rule (the
 * production -2% rule, the labeled demo rule, any future rule) has its
 * own counter, and running one rule never resets or increments
 * another's. Only GENUINE rule-triggered trades count; manual-test
 * swaps are executor checks, not rule executions, and never increment
 * any counter. Demo-mode trades increment only the demo rule's counter.
 *
 * This file is local runtime state (gitignored) — it is NOT committed.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export interface AgentState {
  ruleText: string;
  tradesExecuted: number;
}

interface StateFile {
  tradesByRule: Record<string, number>;
}

const STATE_PATH = join(process.cwd(), 'logs', 'state.json');

function readStateFile(): StateFile {
  try {
    if (!existsSync(STATE_PATH)) return { tradesByRule: {} };
    const parsed = JSON.parse(readFileSync(STATE_PATH, 'utf-8')) as
      | Partial<StateFile>
      | Partial<AgentState>;
    if ('tradesByRule' in parsed && parsed.tradesByRule) {
      return { tradesByRule: parsed.tradesByRule };
    }
    // Migrate the original single-rule format { ruleText, tradesExecuted }.
    const legacy = parsed as Partial<AgentState>;
    if (legacy.ruleText && typeof legacy.tradesExecuted === 'number') {
      return { tradesByRule: { [legacy.ruleText]: legacy.tradesExecuted } };
    }
    return { tradesByRule: {} };
  } catch {
    return { tradesByRule: {} };
  }
}

export function loadState(ruleText: string): AgentState {
  const n = Number(readStateFile().tradesByRule[ruleText]);
  return { ruleText, tradesExecuted: Number.isFinite(n) && n > 0 ? Math.floor(n) : 0 };
}

export function saveState(state: AgentState): void {
  const file = readStateFile();
  file.tradesByRule[state.ruleText] = state.tradesExecuted;
  const dir = dirname(STATE_PATH);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  writeFileSync(STATE_PATH, JSON.stringify(file, null, 2) + '\n');
}
