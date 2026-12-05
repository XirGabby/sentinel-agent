# AI Attribution

Per the ETHGlobal Agentic Markets "Use of AI Tools" rules, this file
documents where and how AI tools were used in this project. AI tools were
used to **assist** development, not to create the entire project: the
concept, the rules, the architecture decisions, the testing, and the
presentation are Gabby's (xirgabby, solo entrant). The AI assistant is
Ultron, an AI agent built on Muse Spark.

## What Ultron (AI) did

- **Scaffolding and research (Dec 3):** verified the Uniswap v3 Sepolia
  deployment addresses against live on-chain reads; scaffolded the
  TypeScript project; wrote the price-feed proof.
- **Code written with AI assistance (file by file):**
  - `src/price.ts` — live price feed from the WETH/USDC pools (AI-assisted).
  - `src/pool.ts` — pool reads: spot price + 24h TWAP from the pool oracle
    (AI-assisted).
  - `src/config.ts` — verified contract addresses + guardrail defaults
    (AI-assisted; addresses verified on-chain, not generated).
  - `src/rule.ts` — plain-English rule parser + relative-trigger evaluator
    (AI-assisted; the rule design and thresholds are Gabby's decisions).
  - `src/guardrails.ts` — guardrail checks: allowlist, per-trade cap,
    max trades, slippage floor, kill switch (AI-assisted).
  - `src/execute.ts` — QuoterV2 quoting + SwapRouter02 execution
    (AI-assisted).
  - `src/agent.ts` — the agent loop: evaluate → guard → quote → swap → log
    (AI-assisted).
  - `src/fund.ts` — one-off funding script (wrap ETH → WETH → USDC)
    (AI-assisted).
  - `src/log.ts` — decision-log writer (AI-assisted).
  - `scripts/run-with-key.py` — key-loading helper (AI-assisted).
- **Dec 5 build day (AI-assisted, directed by Gabby):**
  - `dashboard/index.html` + `dashboard/api/status.js` — live dashboard
    (read-only Sepolia RPC + decision log from this repo), deployed to
    https://xirgabby-sentinel.vercel.app.
  - Demo mode in `src/agent.ts` (`--demo`): honestly labeled
    tighter-threshold run; per-rule trade counters in `src/state.ts`
    so demo trades never touch the production cap.
  - `src/reject-demo.ts` — rejected-action segment: guardrail-violating
    requests refused by the real `checkTrade` and logged.
  - `scripts/push-via-api.py` — Git Data API push helper (the build VM
    cannot `git push` directly); every push verifies tree SHAs match.
  - `README.md`, `docs/plan.md`, `docs/GOAL.md` — project docs and build
    plan (AI-assisted; the plan's direction and milestones were set with
    Gabby).
- **Live verification:** every contract address, price, quote, and swap
  in this repo was verified against a live Sepolia on-chain read or
  transaction receipt, not taken on trust.

## What Gabby (human) did — meaningful contributions

- Chose the concept: an AI market agent that acts on Uniswap markets,
  and the "Start from Scratch" track.
- Directed the build at every milestone: approved the concept, the rule
  design ("buy WETH when it dips 2% below its 24h TWAP, max 0.005 ETH
  per trade, at most 3 trades"), the guardrail limits, and the demo plan.
- Funded and staked the hackathon entry; joined the event Discord.
- Reviewed the code and the decision log; tests the demo; presents the
  project live to the judges (4-minute demo + 3-minute Q&A).
- Wrote the demo-video voiceover script direction and records the
  voiceover himself (the video uses Gabby's own voice — no TTS/AI
  voiceover, per the event rules).

## Spec-driven development

This build follows a spec-driven workflow: the full plan, the goal
statement, and the build direction live in `docs/` (see `docs/plan.md`
and `docs/GOAL.md`), and the commit history shows the work progressing
in small steps through the event, Dec 3–10, 2026. Judges can see the
whole picture of how the human directed the AI, not just the generated
output.

## What AI did NOT do

- No mainnet activity, no real money: the build runs on Sepolia testnet
  only, with test tokens.
- No part of this project is copied from an earlier project: Sentinel was
  written fresh for this hackathon, starting Dec 3, 2026, under the
  Classic "From Scratch" track rules. Public libraries and SDKs only
  (viem, Uniswap v3 SDK).
