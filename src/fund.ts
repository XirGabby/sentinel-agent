/**
 * Sentinel — one-off funding script.
 *
 * Wraps a little Sepolia ETH into WETH, then swaps a little WETH for
 * test USDC on the 0.05% pool, so the agent holds both sides of the
 * pair. All amounts are tiny and the swap goes through the same
 * guardrails as any agent trade (per-trade cap 0.005 ETH).
 *
 * Usage (key is loaded from the farming-wallet JSON by run-with-key.py):
 *   npm run fund
 *
 * Sepolia testnet ONLY. The chain id is asserted inside the executor.
 */
import { formatEther, formatUnits, parseEther } from 'viem';
import { POOL_FEE, USDC, WETH } from './config.js';
import {
  amountOutMinimumFor,
  createClients,
  executeSwap,
  getQuote,
  tokenBalance,
  wrapEth,
} from './execute.js';
import { checkTrade, type TradeRequest } from './guardrails.js';
import { logDecision } from './log.js';
import { createClient } from './pool.js';
import { parseRule } from './rule.js';

async function main(): Promise<void> {
  const { publicClient, walletClient } = createClients();
  const chainId = await publicClient.getChainId();
  if (chainId !== 11155111) throw new Error(`not Sepolia (chain ${chainId})`);

  // Target: enough USDC for the watch loop + demo. One max-size trade
  // (0.005 ETH) costs ~236 USDC at current prices, so 650 USDC covers
  // ~2.7 max-size trades. Check USDC FIRST so a funded wallet skips
  // both the wrap and the swap.
  const usdcBefore = await tokenBalance(publicClient, USDC);
  if (usdcBefore >= 650_000_000n) {
    console.log(`USDC balance already ${formatUnits(usdcBefore, 6)} — funded, nothing to do`);
    return;
  }

  // Idempotent: only wrap/swap what is missing, so re-running is safe.
  const wethBefore = await tokenBalance(publicClient, WETH);
  if (wethBefore < parseEther('0.005')) {
    // 1. Wrap 0.02 Sepolia ETH -> WETH.
    const wrapHash = await wrapEth(publicClient, walletClient, '0.02');
    console.log(`wrapped 0.02 ETH -> WETH, tx ${wrapHash}`);
    logDecision({ kind: 'funding', reason: 'wrapped 0.02 Sepolia ETH -> WETH', txHash: wrapHash });
  } else {
    console.log(`WETH balance already ${formatEther(wethBefore)} — skipping wrap`);
  }

  // 2. Swap 0.005 WETH -> USDC (at the guardrail cap) via the same
  //    guarded path the agent uses.
  const rule = parseRule(
    'buy WETH when it dips 2% below its 24h TWAP, max 0.005 ETH per trade, at most 3 trades',
  );
  const amountIn = parseEther('0.005');
  const quote = await getQuote(publicClient, WETH, USDC, amountIn, POOL_FEE);
  console.log(`quote: 0.005 WETH -> ${formatUnits(quote.amountOut, 6)} USDC`);
  const req: TradeRequest = {
    tokenIn: WETH,
    tokenOut: USDC,
    amountIn,
    amountInEthEquivalent: amountIn,
    amountOutMinimum: amountOutMinimumFor(quote),
    amountOutQuoted: quote.amountOut,
    rule,
  };
  const check = checkTrade(req);
  if (!check.ok) throw new Error(check.reason);
  const result = await executeSwap(publicClient, walletClient, req);
  const usdcAfter = await tokenBalance(publicClient, USDC);
  const wethAfter = await tokenBalance(publicClient, WETH);
  console.log(
    `funded: swapped 0.005 WETH -> USDC, tx ${result.txHash} | balances now ${formatEther(wethAfter)} WETH, ${formatUnits(usdcAfter, 6)} USDC`,
  );
  logDecision({
    kind: 'funding',
    reason: 'swapped 0.005 WETH -> test USDC so the agent holds both sides',
    tokenIn: WETH,
    tokenOut: USDC,
    amountIn: '0.005',
    amountOutQuoted: formatUnits(quote.amountOut, 6),
    txHash: result.txHash,
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
