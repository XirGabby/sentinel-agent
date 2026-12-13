# Sentinel

AI market agent for the ETHGlobal Agentic Markets hackathon (Dec 3–10, 2026).
Solo entry, "Start from Scratch" track. Entrant: Gabby (xirgabby).

Sentinel takes a plain-English rule ("buy WETH when it dips 2% below its
24h average, max 0.005 ETH per trade, at most 3 trades"), watches the
Uniswap v3 WETH/USDC pool live on-chain, and executes the swap via the
Uniswap router inside guardrails (spend cap, slippage limit, token
allowlist, kill switch). Every decision is logged with reasoning + tx hash
on a live dashboard: **https://xirgabby-sentinel-agent.vercel.app**

**Sepolia testnet ONLY. Never mainnet, never real ETH, never real money.**

## Phase 1 (done 2026-12-03)

- Verified Uniswap v3 Sepolia deployment addresses on-chain (see plan.md).
- Live price feed from the WETH/USDC pools (slot0 → USDC per WETH).
- Farming wallet confirmed holding 0.1498 Sepolia ETH for gas.

## Phase 2 (done 2026-12-03)

- Rule engine (plain-English parser + relative trigger vs 24h TWAP),
  TWAP oracle reads, guardrails (allowlist, 0.005 ETH/trade cap,
  3-trade cap, slippage floor, kill switch), swap executor (QuoterV2 +
  SwapRouter02), agent loop + decision log.
- Funding on Sepolia: wrapped 0.02 ETH → WETH (tx `0x37cb07…34d0f`),
  swapped WETH → test USDC (tx `0xecbad3…5d5d9be25`).
- First live swap: bought ~0.001 WETH for 47.28 test USDC
  (tx `0x522a25…110adc4`, block 12262501) — a clearly-labeled MANUAL
  TEST, not a rule trigger (spot was −106 bps vs TWAP, needs −200).
- Key finding: this SwapRouter02 (deployed 2024-08-08) uses the NEWER
  7-field `ExactInputSingleParams` with NO `deadline` field. The older
  8-field struct WITH a deadline silently mis-encodes here and every
  swap reverts with an empty reason (one reverted test tx
  `0x5696cd…f39c96` before the fix). A deadline is enforced via
  `multicall(deadline, data)` instead.

## Phase 3 (done 2026-12-03) — review + watch loop

- Review pass: TWAP oracle window verified live (observation
  cardinality 900, oldest observation 26.2h old — genuine 24h
  coverage); the TWAP read now age-checks the oracle instead of
  silently falling back; the rule parser rejects unsupported sides,
  zero sizes, and trailing garbage; the executor implements the sell
  direction (was buy-only); the trade count persists across runs in
  `logs/state.json` (manual tests never count); failed cycles are
  logged, never swallowed; fallback RPC added.
- Funding topped up to 650+ USDC so the watch can catch a genuine
  trigger: two 0.005 WETH → USDC swaps (txs `0x95c6ec…ec5f9`,
  `0xefa9a1…f8c`).
- Hourly watch (`npm run watch`): one evaluation cycle per hour, live.
  Silent on no trigger; a genuine trigger + swap is reported with the
  tx hash and the trigger numbers.
- Balances 2026-12-03 ~11:45 WAT: **0.1298 Sepolia ETH, 0.006 WETH,
  662.18 test USDC.** Rule status then: spot 47,330.97 vs TWAP
  47,780.07 (−93 bps, needs ≤ −200 bps) — no trigger yet.

## Phase 4 (done 2026-12-05) — dashboard, demo mode, rejected action

Submissions close Sun Dec 6, 12:00 ET (Dec 10 is the closing ceremony),
so Dec 5 was the build/rehearsal day. The production rule still has not
triggered naturally (deepest deviation −114 bps vs −200 needed across
49+ hourly evaluations) — reported exactly as it stands.

- **Dashboard live: https://xirgabby-sentinel-agent.vercel.app** — rule, live
  spot vs 24h TWAP with bps-to-trigger, guardrail status, and the full
  decision log with Etherscan Sepolia links. Read-only: the API
  (`dashboard/api/status.js`) does raw `eth_call`s against Sepolia and
  reads the log from this repo; no keys anywhere near the client. The
  ~47k pool price is labeled a testnet artifact; the rule is relative.
- **Demo mode (`npm run demo`)** — same engine, same guardrails, tighter
  threshold so the full loop fires live for the demo: "buy WETH when it
  dips 0.3% below its 24h TWAP, max 0.001 ETH per trade, at most
  1 trade". Every demo log entry is flagged `demo: true` and disclosed
  on the dashboard; demo trades use their own counter (state is keyed
  by rule text) and never touch the production rule's cap. First demo
  run 2026-12-05: trigger at −44 bps, bought 0.00099948 WETH for
  46.789931 test USDC (tx `0xad936f…d4bb7a`, block 12274528).
- **Rejected-action segment (`npm run reject-demo`)** — two requests
  that violate the guardrails (0.05 ETH single trade vs 0.005 cap;
  LINK→WETH vs the WETH/USDC allowlist) run through the real
  `checkTrade`, refused in code before any transaction, and logged as
  refusals. Allowed + rejected, both on the record.

## Run

```bash
npm install
npm run price      # prints live WETH/USDC prices from both Sepolia pools
npm run agent -- --once --dry-run   # evaluate once, never send
npm run agent -- --once             # one live evaluation cycle (trades only on a genuine trigger)
npm run agent -- --interval 60      # loop every 60s until killed (KILL file or Ctrl-C)
npm run fund       # top up test USDC to the 650 USDC target (guarded, idempotent)
npm run watch      # the hourly watch: one live evaluation cycle
npm run demo       # DEMO MODE: labeled tighter-threshold run (real Sepolia swap)
npm run reject-demo  # guardrails refuse over-cap + non-allowlisted requests
npm run typecheck  # tsc --noEmit
```

Note: `logs/decisions.jsonl` in the repo is a snapshot of the decision
log; the live log keeps growing with every watch run on the machine
running the agent.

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
