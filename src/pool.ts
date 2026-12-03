/**
 * Sentinel — Uniswap v3 pool reads (price + TWAP).
 *
 * Read-only. No transactions, no keys.
 *
 * Price math: slot0 gives sqrtPriceX96 = sqrt(token1/token0) * 2^96.
 * token0 = USDC (6 decimals), token1 = WETH (18 decimals).
 *   USDC per WETH = (2^192 / sqrtPriceX96^2) * 10^(18-6)
 * computed in exact BigInt arithmetic.
 *
 * TWAP: the pool's oracle. `observe([86400, 0])` returns the tick
 * cumulatives 24h ago and now; the time-weighted average tick over the
 * window is (cumNow - cumThen) / 86400. The average tick converts to a
 * price the same way a spot tick does. If the pool's observation
 * cardinality is too small for a 24h lookback (observe reverts), we fall
 * back to a session TWAP: the mean of the prices this process has
 * observed since it started, seeded with the current price. The log entry
 * always records which TWAP source was used.
 *
 * NOTE: the Sepolia pool price is a testnet artifact (~$47k/WETH at the
 * time of writing, vs ~$1.6k on mainnet). Sentinel's rule is therefore
 * RELATIVE: pool price vs the pool's own 24h TWAP — never an absolute
 * real-world level.
 */
import { createPublicClient, http, type PublicClient } from 'viem';
import { sepolia } from 'viem/chains';
import { POOL_005, RPC_URL } from './config.js';

const POOL_ABI = [
  {
    type: 'function',
    name: 'slot0',
    inputs: [],
    outputs: [
      { name: 'sqrtPriceX96', type: 'uint160' },
      { name: 'tick', type: 'int24' },
      { name: 'observationIndex', type: 'uint16' },
      { name: 'observationCardinality', type: 'uint16' },
      { name: 'observationCardinalityNext', type: 'uint16' },
      { name: 'feeProtocol', type: 'uint8' },
      { name: 'unlocked', type: 'bool' },
    ],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'observe',
    inputs: [{ name: 'secondsAgos', type: 'uint32[]' }],
    outputs: [
      { name: 'tickCumulatives', type: 'int56[]' },
      { name: 'secondsPerLiquidityCumulativeX128s', type: 'uint160[]' },
    ],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'token0',
    inputs: [],
    outputs: [{ name: '', type: 'address' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'token1',
    inputs: [],
    outputs: [{ name: '', type: 'address' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'fee',
    inputs: [],
    outputs: [{ name: '', type: 'uint24' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'liquidity',
    inputs: [],
    outputs: [{ name: '', type: 'uint128' }],
    stateMutability: 'view',
  },
] as const;

/** USDC per WETH as a scaled integer (6 decimals of precision) plus a
 *  human-readable string. We keep the scaled integer for comparisons so
 *  the rule engine never touches floats. */
export interface Price {
  /** USDC per WETH * 1e6 (integer). */
  scaled: bigint;
  /** Human-readable, 2 decimals. */
  display: string;
  tick: number;
  liquidity: bigint;
  block: bigint;
}

export function sqrtPriceToUsdcPerWeth(sqrtPriceX96: bigint): Price {
  // USDC per WETH, exact BigInt, 2 decimals of display precision.
  const numerator = (2n ** 192n) * 10n ** 12n * 100n;
  const cents = numerator / (sqrtPriceX96 * sqrtPriceX96);
  const scaled = (2n ** 192n * 10n ** 12n * 1_000_000n) / (sqrtPriceX96 * sqrtPriceX96);
  return {
    scaled,
    display: `${cents / 100n}.${(cents % 100n).toString().padStart(2, '0')}`,
    tick: 0,
    liquidity: 0n,
    block: 0n,
  };
}

/** Tick -> USDC per WETH (scaled by 1e6). tick is log_{1.0001} of
 *  (token1/token0) = log_{1.0001} of (WETH per USDC, raw units).
 *  WETH per USDC (raw) = 1.0001^tick. USDC per WETH (human) =
 *  1 / (1.0001^tick) * 10^(18-6) = 1.0001^(-tick) * 1e12.
 *  Computed with integer math: 1.0001^tick via repeated squaring on a
 *  fixed-point base (1.0001 * 1e18), then inverted. */
export function tickToUsdcPerWethScaled(tick: number): bigint {
  // 1.0001^tick in 1e18 fixed point, via binary exponentiation.
  const BASE = 1_000_100_000_000_000_000n; // 1.0001 * 1e18
  const ONE = 1_000_000_000_000_000_000n;
  let result = ONE;
  let base = BASE;
  let exp = Math.abs(tick);
  while (exp > 0) {
    if (exp % 2 === 1) result = (result * base) / ONE;
    base = (base * base) / ONE;
    exp = Math.floor(exp / 2);
  }
  // result = 1.0001^|tick| in 1e18 fixed point.
  // USDC per WETH, scaled by 1e6, is 1.0001^(-tick) * 1e18, i.e.:
  //   tick >= 0: 1e36 / result ; tick < 0: result (== 1.0001^|tick| * 1e18)
  if (tick >= 0) return (ONE * ONE) / result;
  return result;
}

export function scaledToDisplay(scaled: bigint): string {
  const whole = scaled / 1_000_000n;
  const frac = scaled % 1_000_000n;
  return `${whole}.${frac.toString().padStart(6, '0').slice(0, 2)}`;
}

export function createClient(rpcUrl: string = RPC_URL): PublicClient {
  return createPublicClient({ chain: sepolia, transport: http(rpcUrl) });
}

export async function getPoolPrice(
  client: PublicClient,
  pool: `0x${string}` = POOL_005,
): Promise<Price> {
  const [slot0, liquidity, block] = await Promise.all([
    client.readContract({ address: pool, abi: POOL_ABI, functionName: 'slot0' }),
    client.readContract({ address: pool, abi: POOL_ABI, functionName: 'liquidity' }),
    client.getBlockNumber(),
  ]);
  const price = sqrtPriceToUsdcPerWeth(slot0[0]);
  price.tick = slot0[1];
  price.liquidity = liquidity;
  price.block = block;
  return price;
}

export interface Twap {
  /** 24h TWAP, USDC per WETH * 1e6. */
  scaled: bigint;
  display: string;
  /** 'oracle' (pool observe) or 'session' (local observations fallback). */
  source: 'oracle' | 'session';
}

/** 24h TWAP from the pool oracle, with a session-average fallback. */
export async function getTwap24h(
  client: PublicClient,
  pool: `0x${string}` = POOL_005,
  sessionPrices: bigint[] = [],
): Promise<Twap> {
  try {
    const [tickCumulatives] = await client.readContract({
      address: pool,
      abi: POOL_ABI,
      functionName: 'observe',
      args: [[86400, 0]],
    });
    const cumThen = BigInt(tickCumulatives[0]);
    const cumNow = BigInt(tickCumulatives[1]);
    const avgTick = Number((cumNow - cumThen) / 86400n);
    const scaled = tickToUsdcPerWethScaled(avgTick);
    return { scaled, display: scaledToDisplay(scaled), source: 'oracle' };
  } catch {
    // Pool oracle has no 24h history (cardinality too small). Fall back
    // to the mean of this session's observations, seeded with spot.
    if (sessionPrices.length > 0) {
      const sum = sessionPrices.reduce((a, b) => a + b, 0n);
      const scaled = sum / BigInt(sessionPrices.length);
      return { scaled, display: scaledToDisplay(scaled), source: 'session' };
    }
    throw new Error('TWAP unavailable: pool oracle has no 24h history and no session observations yet');
  }
}
