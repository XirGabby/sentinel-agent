/**
 * Sentinel — rejected-action demo segment.
 *
 * Proves the guardrails refuse BEFORE any transaction exists: two
 * trade requests that violate the rules are run through the exact
 * same `checkTrade` every real trade must pass, and both are refused
 * in code and written to the decision log as refusals. No key is
 * loaded, no transaction is built, nothing is sent — there is no code
 * path from here to a swap.
 *
 *   1. Over-cap size: 0.05 ETH in one trade (cap is 0.005 ETH).
 *      (The plain-English parser would reject this rule even earlier;
 *      this shows the last line of defense if a bad request ever
 *      reached the executor.)
 *   2. Non-allowlisted token: LINK -> WETH (allowlist is WETH/USDC).
 *
 * Entries are flagged demo:true — this is a labeled demonstration,
 * disclosed on the dashboard like the demo-mode trade.
 *
 * Usage: npm run reject-demo
 */
import { parseEther, parseUnits } from 'viem';
import { GUARDRAILS, USDC, WETH } from './config.js';
import { checkTrade, type TradeRequest } from './guardrails.js';
import { logDecision } from './log.js';
import { DEFAULT_RULE_TEXT, parseRule } from './rule.js';

// Chainlink LINK on Sepolia — a real token that is NOT on the allowlist.
const LINK_SEPOLIA = '0x779877A7B0D9E8603169DdbD7836e478b4624789' as const;

function attempt(label: string, req: TradeRequest): void {
  const check = checkTrade(req);
  console.log(`\n[reject-demo] ${label}`);
  console.log(`[reject-demo] guardrails say: ${check.reason}`);
  if (check.ok) {
    // A violating request passing checkTrade would be a guardrail bug.
    console.error('[reject-demo] ERROR: violating request PASSED guardrails — refusing to continue');
    process.exit(1);
  }
  logDecision({
    kind: 'refusal',
    demo: true,
    ruleText: req.rule.text,
    reason: `DEMO rejected-action segment: ${label} — ${check.reason} (refused in code before any transaction)`,
  });
  console.log('[reject-demo] refused + logged. No transaction built, nothing sent.');
}

function main(): void {
  const rule = parseRule(DEFAULT_RULE_TEXT);
  console.log('Sentinel rejected-action demo — guardrails refuse before any send');
  console.log(`Production rule: "${rule.text}"`);
  console.log(`Caps: ${GUARDRAILS.maxTradeEth} ETH/trade, ${GUARDRAILS.maxTrades} trades, allowlist WETH/USDC`);

  // 1) Over-cap: 0.05 ETH-equivalent in a single trade (10x the cap).
  //    Quote/minimum are sane so the ONLY failing check is the cap.
  attempt('attempted 0.05 ETH single trade (cap 0.005 ETH)', {
    tokenIn: USDC,
    tokenOut: WETH,
    amountIn: parseUnits('2340', 6),
    amountInEthEquivalent: parseEther('0.05'),
    amountOutQuoted: parseEther('0.05'),
    amountOutMinimum: parseEther('0.0495'),
    rule,
  });

  // 2) Non-allowlisted token: LINK -> WETH.
  attempt('attempted LINK -> WETH trade (allowlist is WETH/USDC only)', {
    tokenIn: LINK_SEPOLIA,
    tokenOut: WETH,
    amountIn: parseEther('1'),
    amountInEthEquivalent: parseEther('0.001'),
    amountOutQuoted: parseEther('0.001'),
    amountOutMinimum: parseEther('0.00099'),
    rule,
  });

  console.log('\n[reject-demo] both attempts refused by guardrails and logged.');
}

main();
