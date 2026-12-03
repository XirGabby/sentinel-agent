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
import { DEFAULT_RULE_TEXT, evaluateRule, parseRule, type Rule } from './rule.js';
import { loadState, saveState } from './state.js';

function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(name);
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1];
  return fallback;
}
const hasFlag = (name: string): boolean => process.argv.includes(name);

async function main(): Promise<void> {
  const ruleText = arg('--rule', DEFAULT_RULE_TEXT)!;
  const rule = parseRule(ruleText);
  // The trade cap survives across runs: reload the persisted count.
  // (Manual-test swaps never counted — see runTrade.)
  const persisted = loadState(rule.text);
  rule.tradesExecuted = persisted.tradesExecuted;
  if (persisted.tradesExecuted > 0) {
    console.log(`Resumed: rule already executed ${persisted.tradesExecuted}/${rule.maxTrades} trades`);
  }
  const dryRun = hasFlag('--dry-run');
  const manualTest = hasFlag('--manual-test');
  const once = hasFlag('--once');
  const intervalSec = parseInt(arg('--interval', '60')!, 10);

  if (killSwitchActive()) {
    console.log('Kill switch active (KILL file present) — halting.');
    process.exit(0);
  }

  const publicClient = createClient();
  const sessionPrices: bigint[] = [];

  console.log(`Sentinel agent — rule: "${rule.text}"`);
  console.log(`Mode: ${dryRun ? 'DRY-RUN (no sends)' : manualTest ? 'MANUAL-TEST (one tiny swap)' : 'LIVE'} | wallet ${AGENT_ADDRESS}`);

  // eslint-disable-next-line no-constant-condition
  while (true) {
    if (killSwitchActive()) {
      console.log('Kill switch active — halting.');
      break;
    }
    const price = await getPoolPrice(publicClient, POOL_005);
    sessionPrices.push(price.scaled);
    const twap = await getTwap24h(publicClient, POOL_005, sessionPrices);
    const ev = evaluateRule(rule, price.scaled, twap.scaled);
    console.log(
      `[eval] block ${price.block} spot ${price.display} USDC/WETH | TWAP(${twap.source}) ${twap.display} | ${ev.reason}`,
    );
    logDecision({
      kind: 'evaluation',
      ruleText: rule.text,
      spotUsdcPerWeth: price.display,
      twapUsdcPerWeth: twap.display,
      twapSource: twap.source,
      deviationBps: ev.deviationBps,
      reason: ev.reason,
      blockNumber: price.block.toString(),
    });

    const shouldTrade = ev.triggered || manualTest;
    if (shouldTrade && !dryRun) {
      await runTrade(publicClient, rule, price, manualTest);
      if (manualTest || once) break;
    } else if (shouldTrade && dryRun) {
      console.log('[dry-run] rule triggered but dry-run is on — no swap sent.');
      if (once) break;
    }

    if (once) break;
    await new Promise((r) => setTimeout(r, intervalSec * 1000));
  }
}

async function runTrade(
  publicClient: ReturnType<typeof createClient>,
  rule: Rule,
  price: Awaited<ReturnType<typeof getPoolPrice>>,
  manualTest: boolean,
): Promise<void> {
  // Demo trade: buy WETH with USDC, sized at the rule's max or the
  // manual-test size (0.001 ETH), whichever is smaller.
  const sizeEth = manualTest ? '0.001' : rule.maxTradeEth;
  const amountInEth = parseEther(sizeEth);
  // USDC needed for `sizeEth` WETH at the spot price (USDC per WETH):
  // usdc = eth * price(scaled 1e6) / 1e6, in USDC base units (6 decimals).
  const usdcNeeded = (amountInEth * price.scaled) / 1_000_000n / 10n ** 12n;
  const usdcBalance = await tokenBalance(publicClient, USDC);
  if (usdcBalance < usdcNeeded) {
    const reason = `cannot trade: USDC balance ${formatUnits(usdcBalance, 6)} < needed ${formatUnits(usdcNeeded, 6)} — fund via npm run fund`;
    console.log(reason);
    logDecision({ kind: 'refusal', ruleText: rule.text, reason });
    return;
  }
  const quote = await getQuote(publicClient, USDC, WETH, usdcNeeded);
  const amountOutMinimum = amountOutMinimumFor(quote);
  const req: TradeRequest = {
    tokenIn: USDC,
    tokenOut: WETH,
    amountIn: usdcNeeded,
    amountInEthEquivalent: amountInEth,
    amountOutMinimum,
    amountOutQuoted: quote.amountOut,
    rule,
  };
  const check = checkTrade(req);
  if (!check.ok) {
    console.log(check.reason);
    logDecision({ kind: 'refusal', ruleText: rule.text, reason: check.reason });
    return;
  }
  const { walletClient } = createClients();
  const result = await executeSwap(publicClient, walletClient, req);
  // Only genuine rule-triggered trades count toward the cap — a
  // manual-test swap is an executor check, not a rule execution.
  if (!manualTest) {
    rule.tradesExecuted += 1;
    saveState({ ruleText: rule.text, tradesExecuted: rule.tradesExecuted });
  }
  const amountOutActual = await tokenBalance(publicClient, WETH);
  console.log(
    `[trade] bought ${formatEther(result.amountOut)} WETH for ${formatUnits(usdcNeeded, 6)} USDC — tx ${result.txHash}`,
  );
  logDecision({
    kind: manualTest ? 'manual-test' : 'trade',
    ruleText: rule.text,
    spotUsdcPerWeth: price.display,
    reason: manualTest
      ? `MANUAL TEST swap (not a rule trigger): bought WETH with USDC to verify the executor end-to-end`
      : `rule triggered — bought WETH with USDC`,
    tokenIn: USDC,
    tokenOut: WETH,
    amountIn: formatUnits(usdcNeeded, 6),
    amountOutQuoted: formatEther(quote.amountOut),
    amountOutMinimum: formatEther(amountOutMinimum),
    txHash: result.txHash,
    blockNumber: price.block.toString(),
  });
  void amountOutActual;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
