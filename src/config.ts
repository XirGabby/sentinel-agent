/**
 * Sentinel — shared configuration.
 *
 * All addresses verified live on-chain 2026-12-03 (see plan.md for the
 * verification log). Sepolia testnet ONLY (chain 11155111). Never mainnet,
 * never real ETH, never real money.
 */
export const RPC_URL = 'https://ethereum-sepolia-rpc.publicnode.com';
export const RPC_FALLBACK_URL = 'https://sepolia.gateway.tenderly.co';

export const FACTORY = '0x0227628f3F023bb0B980b67D528571c95c6DaC1c' as const;
export const SWAP_ROUTER_02 = '0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E' as const;
export const QUOTER_V2 = '0xEd1f6473345F45b75F8179591dd5bA1888cf2FB3' as const;
export const WETH = '0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14' as const;
export const USDC = '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238' as const;

// WETH/USDC 0.05% fee tier (fee = 500). The 0.30% pool exists too; the
// 0.05% pool is the primary venue (deeper, tighter spread on Sepolia).
export const POOL_005 = '0x3289680dD4d6C10bb19b899729cda5eEF58AEfF1' as const;
export const POOL_030 = '0x6Ce0896eAE6D4BD668fDe41BB784548fb8F59b50' as const;
export const POOL_FEE = 500 as const;

export const TOKEN_DECIMALS = { WETH: 18, USDC: 6 } as const;

/** Agent wallet (farming wallet). Holds Sepolia ETH for gas + test tokens. */
export const AGENT_ADDRESS = '0x6Ff90F36913Cd898254C0BAAE4c15d1FE856a7C0' as const;

/** Guardrail defaults. Every trade is checked against these in code
 *  BEFORE any transaction is built. See src/guardrails.ts. */
export const GUARDRAILS = {
  /** Max size of a single trade, in ETH-equivalent (0.005 ETH). */
  maxTradeEth: '0.005',
  /** Max trades the agent may execute per rule lifetime. */
  maxTrades: 3,
  /** Slippage tolerance in basis points (100 bps = 1%). */
  slippageBps: 100,
  /** Only these tokens may ever be traded. */
  allowlist: [WETH, USDC],
  /** Kill-switch flag file: if it exists in the repo root, the agent halts. */
  killSwitchFile: 'KILL',
} as const;
