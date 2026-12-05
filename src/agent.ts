/**
 * Sentinel — agent loop.
 *
 * One evaluation cycle: read the live pool price + 24h TWAP, evaluate the
 * rule, and — only if the rule triggers AND the guardrails pass — quote
 * and execute the swap. Every cycle is written to the decision log.
 *
 * Usage:
 *   npm run agent -- --rule "buy WETH when it dips 2% below its 24h TWAP, max 0.005 ETH per trade, at most 3 trades" --once
 *   npm run agent -- --once --dry-run        # evaluate only, never send
 *   npm run agent -- --once --manual-test   # one tiny test swap (<=0.001 ETH), clearly logged as a manual test, not a rule trigger
 *   npm run agent -- --demo --once          # DEMO MODE: same engine + guardrails, tighter
 *                                           # threshold so the full loop fires live for the
 *                                           # demo/video. Every log entry is flagged
 *                                           # demo:true and disclosed on the dashboard.
 *                                           # The production -2% rule is unchanged and its
 *                                           # trade counter is never touched by demo runs.
 *   npm run agent -- --interval 60          # loop every 60s until killed (KILL file or Ctrl-C)
 *
 * The agent NEVER sends a transaction in --dry-run mode, and NEVER sends
 * one unless the rule triggered (or --manual-test was passed explicitly).
 * Amounts are always <= the guardrail cap (0.005 ETH/trade, 3 trades max).
 */
import { formatEther, formatUnits, parseEther, parseUnits } from 'viem';
import { AGENT_ADDRESS, GUARDRAILS, POOL_005, USDC, WETH } from './config.js';
import { amountOutMinimumFor, createClients, executeSwap, getQuote, tokenBalance } from './execute.js';
import { checkTrade, killSwitchActive, type TradeRequest } from './guardrails.js';
import { logDecision } from './log.js';
import { createClient, getPoolPrice, getTwap24h } from './pool.js';
import { DEFAULT_RULE_TEXT, evaluateRule, parseRule, type Evaluation, type Rule } from './rule.js';
import { loadState, saveState } from './state.js';

function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(name);
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1];
  return fallback;
}
const hasFlag = (name: string): boolean => process.argv.includes(name);

/** Demo-mode rule: identical shape to production, tighter threshold and
 *  smaller size so the full loop can fire live on camera. Disclosed in
 *  every log entry (demo:true) and on the dashboard. */
export const DEMO_RULE_TEXT =
  'buy WETH when it dips 0.3% below its 24h TWAP, max 0.001 ETH per trade, at most 1 trade';

async function main(): Promise<void> {
  const demo = hasFlag('--demo');
  const manualTest = hasFlag('--manual-test');
  if (demo && manualTest) {
    throw new Error('--demo and --manual-test are mutually exclusive');
  }
  const ruleText = arg('--rule', demo ? DEMO_RULE_TEXT : DEFAULT_RULE_TEXT)!;
  const rule = parseRule(ruleText);
  // The trade cap survives across runs: reload the persisted count.
  // (Manual-test swaps never counted — see runTrade.)
  const persisted = loadState(rule.text);
  rule.tradesExecuted = persisted.tradesExecuted;
  if (persisted.tradesExecuted > 0) {
    console.log(`Resumed: rule already executed ${persisted.tradesExecuted}/${rule.maxTrades} trades`);
  }
  const dryRun = hasFlag('--dry-run');
  const once = hasFlag('--once');
  // Guard against garbage --interval values (NaN would spin the loop
  // with no delay); clamp to at least 5s between cycles.
  const intervalSec = Math.max(5, parseInt(arg('--interval', '60')!, 10) || 60);

  if (killSwitchActive()) {
    console.log('Kill switch active (KILL file present) — halting.');
    process.exit(0);
  }

  const publicClient = createClient();
  const sessionPrices: bigint[] = [];

  console.log(`Sentinel agent — rule: "${rule.text}"`);
  console.log(
    `Mode: ${dryRun ? 'DRY-RUN (no sends)' : manualTest ? 'MANUAL-TEST (one tiny swap)' : demo ? 'DEMO (labeled, tighter threshold, real Sepolia swap)' : 'LIVE'} | wallet ${AGENT_ADDRESS}`,
  );

  // eslint-disable-next-line no-constant-condition
  while (true) {
    if (killSwitchActive()) {
      console.log('Kill switch active — halting.');
      break;
    }
    try {
      const price = await getPoolPrice(publicClient, POOL_005);
      sessionPrices.push(price.scaled);
      // Cap the session history so a long-running loop cannot grow it
      // without bound (only the latest 1000 observations are kept).
      if (sessionPrices.length > 1000) sessionPrices.splice(0, sessionPrices.length - 1000);
      const twap = await getTwap24h(publicClient, POOL_005, sessionPrices);
      const ev = evaluateRule(rule, price.scaled, twap.scaled);
      console.log(
        `[eval] block ${price.block} spot ${price.display} USDC/WETH | TWAP(${twap.source}) ${twap.display} | ${ev.reason}`,
      );
      logDecision({
        kind: 'evaluation',
        ...(demo ? { demo: true } : {}),
        ruleText: rule.text,
        spotUsdcPerWeth: price.display,
        twapUsdcPerWeth: twap.display,
        twapSource: twap.source,
        deviationBps: ev.deviationBps,
        reason: demo ? `DEMO MODE evaluation: ${ev.reason}` : ev.reason,
        blockNumber: price.block.toString(),
      });

      const shouldTrade = ev.triggered || manualTest;
      if (shouldTrade && !dryRun) {
        await runTrade(publicClient, rule, price, twap, ev, manualTest, demo);
        if (manualTest || once) break;
      } else if (shouldTrade && dryRun) {
        console.log('[dry-run] rule triggered but dry-run is on — no swap sent.');
        if (once) break;
      }
    } catch (err) {
      // A failed cycle (e.g. RPC down, quote reverted) is logged as a
      // refusal, never swallowed: the watch stays silent on "no
      // trigger" but never silent on errors. In --once mode the process
      // exits nonzero so the caller (cron) can see the failure.
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[cycle-error] ${msg}`);
      logDecision({
        kind: 'refusal',
        ...(demo ? { demo: true } : {}),
        ruleText: rule.text,
        reason: `watch cycle failed: ${msg}`,
      });
      if (once) {
        process.exitCode = 1;
        break;
      }
      // Loop mode: wait out the interval and try again.
    }

    if (once) break;
    await new Promise((r) => setTimeout(r, intervalSec * 1000));
  }
}

async function runTrade(
  publicClient: ReturnType<typeof createClient>,
  rule: Rule,
  price: Awaited<ReturnType<typeof getPoolPrice>>,
  twap: Awaited<ReturnType<typeof getTwap24h>>,
  ev: Evaluation,
  manualTest: boolean,
  demo: boolean,
): Promise<void> {
  // Trade size: the rule's max, or the manual-test size (0.001 ETH),
  // whichever is smaller. Buy = spend USDC to get WETH; sell = spend
  // WETH to get USDC. (The parser only accepts buy-the-dip and
  // sell-the-rally, so `rule.side` always matches the direction.)
  const sizeEth = manualTest ? '0.001' : rule.maxTradeEth;
  const amountInEth = parseEther(sizeEth);
  const isBuy = rule.side === 'buy';
  const tokenIn = isBuy ? USDC : WETH;
  const tokenOut = isBuy ? WETH : USDC;
  const fmtOut = (v: bigint): string => (isBuy ? formatEther(v) : formatUnits(v, 6));
  let amountIn: bigint;
  if (isBuy) {
    // USDC needed for `sizeEth` WETH at the spot price (USDC per WETH):
    // usdc = eth * price(scaled 1e6) / 1e6, in USDC base units (6 decimals).
    amountIn = (amountInEth * price.scaled) / 1_000_000n / 10n ** 12n;
    const usdcBalance = await tokenBalance(publicClient, USDC);
    if (usdcBalance < amountIn) {
      const reason = `cannot trade: USDC balance ${formatUnits(usdcBalance, 6)} < needed ${formatUnits(amountIn, 6)} — fund via npm run fund`;
      console.log(reason);
      logDecision({ kind: 'refusal', ...(demo ? { demo: true } : {}), ruleText: rule.text, reason });
      return;
    }
  } else {
    amountIn = amountInEth; // WETH amount, in wei
    const wethBalance = await tokenBalance(publicClient, WETH);
    if (wethBalance < amountIn) {
      const reason = `cannot trade: WETH balance ${formatEther(wethBalance)} < needed ${formatEther(amountIn)} — fund via npm run fund`;
      console.log(reason);
      logDecision({ kind: 'refusal', ...(demo ? { demo: true } : {}), ruleText: rule.text, reason });
      return;
    }
  }
  const quote = await getQuote(publicClient, tokenIn, tokenOut, amountIn);
  const amountOutMinimum = amountOutMinimumFor(quote);
  const req: TradeRequest = {
    tokenIn,
    tokenOut,
    amountIn,
    amountInEthEquivalent: amountInEth,
    amountOutMinimum,
    amountOutQuoted: quote.amountOut,
    rule,
  };
  const check = checkTrade(req);
  if (!check.ok) {
    console.log(check.reason);
    logDecision({ kind: 'refusal', ...(demo ? { demo: true } : {}), ruleText: rule.text, reason: check.reason });
    return;
  }
  const balanceBefore = await tokenBalance(publicClient, tokenOut);
  const { walletClient } = createClients();
  const result = await executeSwap(publicClient, walletClient, req);
  // Only genuine rule-triggered trades count toward the cap — a
  // manual-test swap is an executor check, not a rule execution.
  // Demo trades increment only the demo rule's own counter (state is
  // keyed by rule text), never the production rule's.
  if (!manualTest) {
    rule.tradesExecuted += 1;
    saveState({ ruleText: rule.text, tradesExecuted: rule.tradesExecuted });
  }
  // Actual amount out, from the tokenOut balance delta across the swap
  // (the quote is an estimate — the log records what really landed).
  const balanceAfter = await tokenBalance(publicClient, tokenOut);
  const amountOutActual = balanceAfter - balanceBefore;
  const action = isBuy ? 'bought WETH with USDC' : 'sold WETH for USDC';
  console.log(
    `[trade] ${action}: ${fmtOut(amountOutActual)} out (quoted ${fmtOut(quote.amountOut)}) — tx ${result.txHash} block ${result.blockNumber}`,
  );
  logDecision({
    kind: manualTest ? 'manual-test' : 'trade',
    ...(demo ? { demo: true } : {}),
    ruleText: rule.text,
    spotUsdcPerWeth: price.display,
    twapUsdcPerWeth: twap.display,
    twapSource: twap.source,
    deviationBps: ev.deviationBps,
    reason: manualTest
      ? `MANUAL TEST swap (not a rule trigger): ${action} to verify the executor end-to-end`
      : demo
        ? `DEMO MODE (labeled, tighter threshold): rule triggered — ${action}`
        : `rule triggered — ${action}`,
    tokenIn,
    tokenOut,
    amountIn: isBuy ? formatUnits(amountIn, 6) : formatEther(amountIn),
    amountOutQuoted: fmtOut(quote.amountOut),
    amountOutMinimum: fmtOut(amountOutMinimum),
    amountOutActual: fmtOut(amountOutActual),
    txHash: result.txHash,
    blockNumber: result.blockNumber.toString(),
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
