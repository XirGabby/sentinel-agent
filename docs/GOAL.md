# ETHGlobal Agentic Markets — Sentinel

## Goal
Ship "Sentinel" — an AI market agent — as a solo entry in the ETHGlobal
Agentic Markets hackathon (Dec 3–10, 2026), "Start from Scratch" track,
entrant Gabby (xirgabby). Target: Uniswap sponsor prize + top-10 finalist
(1,000 USDC each). Build to win.

## Status
- ✅ Accepted 2026-12-03 01:25 WAT (Kartik Talwar mail).
- ✅ Staked 2026-12-03 ~10:54 WAT: 0.0025 ETH (50% discount via X post).
- ✅ Discord joined.
- ✅ CMC submission is in (separate lane, under review) — ETHGlobal is now
  the live build lane.
- ✅ Phase 1 DONE 2026-12-03: research + scaffold + live price-feed proof.
  Repo scaffold at `~/workspace/sentinel-agent/`, pushed to GitHub in
  phase 2 (public).
- ✅ Phase 2 DONE 2026-12-03: public repo
  https://github.com/XirGabby/sentinel-agent (13 commits, small frequent
  history) — rule engine, guarded executor, AI attribution + spec docs.
  Funding on Sepolia: wrapped 0.02 ETH → WETH (tx 0x37cb07…34d0f),
  swapped 0.005 WETH → 236.31 test USDC (tx 0xecbad3…5d5d9be25). FIRST
  LIVE AGENT SWAP: bought 0.0009995 WETH for 47.28 USDC (tx
  0x522a25…110adc4, block 12262501) — a clearly-labeled MANUAL TEST, not
  a rule trigger (rule evaluated: spot -106 bps vs TWAP, needs -200).
  Balances after: 0.1298 Sepolia ETH, 0.0160 WETH, 189.03 test USDC.
  Key finding: SwapRouter02 on Sepolia uses the NEWER 7-field
  ExactInputSingleParams (NO deadline) — the 8-field struct silently
  mis-encodes and every swap reverts empty (one reverted test tx
  0x5696cd…f39c96 before the fix).
- ✅ Phase 3 DONE 2026-12-03: review + minor fixes + hourly watch loop.
  TWAP oracle window VERIFIED (cardinality 900, oldest obs 26.2h —
  genuine 24h coverage). Parser hardened (14 cases tested, all pass),
  sell direction implemented, trade count persists across runs
  (manual tests excluded), trade log records actual amounts + swap
  block, failed cycles logged, fallback RPC added. Funding topped up:
  662.18 test USDC (~2.7 max-size trades). Hourly watch `npm run watch`
  tested dry-run + live (both no-trigger, exit 0). Rule status:
  spot −93 bps vs TWAP (needs −200) — no natural trigger yet.

## Concept
Sentinel takes a plain-English rule ("buy WETH when it dips 2% below its
24h average, max 0.005 ETH per trade, at most 3 trades"), watches the
Uniswap v3 WETH/USDC pool live on-chain, and when the rule triggers,
executes the swap on-chain via the Uniswap router inside guardrails
(spend cap, slippage limit, token allowlist, kill switch). Every decision
is logged with reasoning + tx hash on a live dashboard.

## Track: Classic — From Scratch ("Start from Scratch")
All work on Sentinel began AFTER the hackathon officially started (Dec 3,
2026) — compliant. No prior project-specific code, designs, or assets are
allowed except from public libraries or starter kits. We are NOT on a
Continuity Track, so no existing codebase may be extended. Projects built
before the event may still participate but will NOT qualify for partner
prizes or the Finalist category — that is not us.

## ETHGlobal submission rules (hard requirements — disqualification-level)

1. **Project must start from scratch** — no adding features to existing work; boilerplate code is allowed.
2. **Version control: commit frequently, no small commits with large changes** — when the repo is created, code must land as many small frequent commits, never one giant dump.
3. **Open source** — the repo must stay public.
4. **Demo video must not exceed 4 minutes, and attempts to speed up the video disqualify** — plan the demo video at normal speed, under 4 minutes (aim ~2-3 min).

**Sharpened rules (ETHGlobal info page, "Important Rules"):**
- **Start Fresh (Classic Track):** ALL work must begin AFTER the hackathon
  officially started (Dec 3). Any prior project-specific code, designs, or
  assets are NOT allowed unless from public libraries or starter kits.
  Zero reuse of project-specific code from CMC or any earlier build.
  Public libraries/SDKs/starter kits only. Do not import any CMC project
  file, component, or feature into Sentinel.
- **Continuity Tracks:** not our track — ignore, except to note we are NOT
  on one, so no existing codebase may be extended.
- **Version Control:** submissions with large single commits or missing
  histories MAY BE DISQUALIFIED. The commit history must show progress
  throughout the hackathon — small frequent commits from the very first
  commit onward, every day of the event, no squashed mega-commits.

Rule 1 compliance: Sentinel is a NEW project. No CMC agent-tools code was
copied in — the scaffold (`src/price.ts`) was written fresh for this
project; only generic patterns (e.g. how a viem client is set up) are
reused, not whole features. The CMC stack (Express + MCP SDK + Circle
Gateway) is not in this repo at all. (One grep hit for "cmc" in the
scaffold is a false positive: a substring inside a base64 integrity hash
in `package-lock.json`, not a reference to CMC.)

## Hard rules (ours)
- Sepolia testnet ONLY. Never mainnet, never real ETH, never real money.
- Do not send any transaction in phase 1 (price feed is read-only).
- Do not create the GitHub repo until reviewed.
- Verify every contract address against a live on-chain read before using it.

## Links
- Event: https://ethglobal.com/events/agenticmarkets
- Scaffold: `~/workspace/sentinel-agent/`
- Plan: `~/workspace/goals/ethglobal-agentic-markets/plan.md`
