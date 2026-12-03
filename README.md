# Sentinel

AI market agent for the ETHGlobal Agentic Markets hackathon (Dec 3–10, 2026).
Solo entry, "Start from Scratch" track. Entrant: Gabby (xirgabby).

Sentinel takes a plain-English rule ("buy WETH when it dips 2% below its
24h average, max 0.005 ETH per trade, at most 3 trades"), watches the
Uniswap v3 WETH/USDC pool live on-chain, and executes the swap via the
Uniswap router inside guardrails (spend cap, slippage limit, token
allowlist, kill switch). Every decision is logged with reasoning + tx hash
on a live dashboard.

**Sepolia testnet ONLY. Never mainnet, never real ETH, never real money.**

## Phase 1 (done 2026-12-03)

- Verified Uniswap v3 Sepolia deployment addresses on-chain (see plan.md).
- Live price feed from the WETH/USDC pools (slot0 → USDC per WETH).
- Farming wallet confirmed holding 0.1498 Sepolia ETH for gas; 0 test USDC
  (Circle faucet route documented in plan.md).

## Run

```bash
npm install
npm run price      # prints live WETH/USDC prices from both Sepolia pools
npm run typecheck  # tsc --noEmit
```

## Verified addresses (Sepolia, chain 11155111)

| Contract | Address |
| --- | --- |
| UniswapV3Factory | `0x0227628f3F023bb0B980b67D528571c95c6DaC1c` |
| SwapRouter02 | `0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E` |
| QuoterV2 | `0xEd1f6473345F45b75F8179591dd5bA1888cf2FB3` |
| NonfungiblePositionManager | `0x1238536071E1c677A632429e3655c799b22cDA52` |
| WETH | `0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14` |
| USDC (Circle test USDC) | `0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238` |
| WETH/USDC 0.05% pool | `0x3289680dD4d6C10bb19b899729cda5eEF58AEfF1` |
| WETH/USDC 0.30% pool | `0x6Ce0896eAE6D4BD668fDe41BB784548fb8F59b50` |
