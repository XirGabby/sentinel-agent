/**
 * Sentinel — live price feed (phase 1 proof, now built on src/pool.ts).
 *
 * Reads the Uniswap v3 WETH/USDC pools on Ethereum Sepolia (chain 11155111)
 * and prints the current price. Read-only: no transactions, no keys.
 *
 * NOTE: the Sepolia pool price is a testnet artifact (~$47k/WETH at the time
 * of writing, vs ~$1.6k on mainnet). Sentinel's rule is therefore RELATIVE:
 * pool price vs the pool's own 24h TWAP — never an absolute real-world level.
 */
import { POOL_005, POOL_030 } from './config.js';
import { createClient, getPoolPrice } from './pool.js';

async function main(): Promise<void> {
  const client = createClient();
  const block = await client.getBlockNumber();
  console.log(`Sepolia chain 11155111 — block ${block}`);

  for (const [label, pool] of [
    ['WETH/USDC 0.05%', POOL_005],
    ['WETH/USDC 0.30%', POOL_030],
  ] as const) {
    const price = await getPoolPrice(client, pool);
    console.log(`\n${label} — pool ${pool}`);
    console.log(`  tick ${price.tick}  liquidity ${price.liquidity}`);
    console.log(`  PRICE: ${price.display} USDC per WETH`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
