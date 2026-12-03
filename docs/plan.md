# Sentinel — Build Plan (ETHGlobal Agentic Markets, Dec 3–10, 2026)

Solo entry, "Start from Scratch" track. Entrant: Gabby (xirgabby).
Concept: AI market agent — plain-English rule in, live Uniswap v3 WETH/USDC
watch, guarded on-chain swap out, every decision logged with reasoning +
tx hash on a live dashboard.

## Track: Classic — From Scratch ("Start from Scratch")
All work on Sentinel began AFTER the hackathon officially started (Dec 3,
2026) — compliant. We are NOT on a Continuity Track, so no existing
codebase may be extended. Projects built before the event may still
participate but will NOT qualify for partner prizes or the Finalist
category — that is not us.

## ETHGlobal submission rules (hard requirements)

1. **Project must start from scratch** — no adding features to existing work; boilerplate code is allowed.
2. **Version control: commit frequently, no small commits with large changes** — when the repo is created, code must land as many small frequent commits, never one giant dump.
3. **Open source** — the repo must stay public.
4. **Demo video must be BETWEEN 2 and 4 minutes — under 2 min or over 4 min is AUTOMATICALLY rejected on upload — and attempts to speed up the video disqualify** — plan the demo video at normal speed, 2–4 min (aim ~3 min).

**Sharpened rules (ETHGlobal info page, "Important Rules" — disqualification-level):**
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

Working rules from the above: every phase lands as small frequent commits
as the work is done — never a single giant dump at the end of a day, never
a squashed mega-commit. Commit cadence is a disqualification risk, not a
nicety: history must show progress every day Dec 3–10. Rule (1): Sentinel
is written fresh; no CMC agent-tools code copied in (only generic
patterns, e.g. viem client setup). Rule (3): repo public from creation.
Rule (4): demo video 2–4 min (aim ~3 min), normal speed, no speed-up tricks. Under 2 min = automatic rejection.

## Phase 1 — DONE 2026-12-03 (research + scaffold + price proof)

### Verified Uniswap v3 addresses — Sepolia (chain 11155111)

Verified live on-chain 2026-12-03 via `cast` against
`https://ethereum-sepolia-rpc.publicnode.com`:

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

Verification log (all 2026-12-03, Sepolia):
- `cast code` non-empty on all six contracts.
- `router.factory()` → `0x0227628f…` (matches Factory) and
  `router.WETH9()` → `0xfFf99767…` (matches WETH) — self-consistent.
- WETH self-identifies: name "Wrapped Ether", symbol WETH, decimals 18.
- USDC self-identifies: name "USDC", symbol USDC, decimals 6.
- `factory.getPool(WETH, USDC, 500)` → 0.05% pool; `getPool(..., 3000)` →
  0.30% pool. Both pools have real liquidity (1.304e16 / 8.79e15).
- Etherscan Sepolia (second source): `0x3bFA47…` is a verified contract
  named **SwapRouter02**, 4,033,757 txs, ExactInputSingle swaps seconds
  apart — live and heavily used. Official Uniswap docs
  (docs.uniswap.org/contracts/v3/reference/deployments) confirm the
  deployment model; the docs' `deployments.json` feed 404'd on fetch, so
  verification rests on docs + QuickNode guide + two independent GitHub
  repos agreeing + the on-chain reads above.
- QuoterV2 interface confirmed: `quoteExactInput(bytes path, uint256)`
  works — 1 WETH → **46,866.64 USDC** on the 0.05% pool. The v1 flat
  `quoteExactInputSingle(address,address,uint24,uint256,uint160)` signature
  reverts empty on this contract — use the V2 struct/path encoding, never
  the v1 flat signature.
- **SwapRouter02 GOTCHA (found 2026-12-03, cost one reverted test tx):**
  this SwapRouter02 (deployed 2024-08-08, Sourcify verified) uses the
  NEWER 7-field `ExactInputSingleParams` — tokenIn, tokenOut, fee,
  recipient, amountIn, amountOutMinimum, sqrtPriceLimitX96 — with **NO
  `deadline` field**. The older 8-field struct WITH a deadline (v1
  periphery) silently mis-encodes here: every field after `recipient`
  shifts by one slot, and every swap reverts with an empty reason — the
  quoter still works, the router view functions still work, and a real
  tx reverts on-chain (0x5696cd…f39c96, 31,640 gas). The fix is the
  7-field struct (verified live: sim returns the quoted amountOut
  exactly). A deadline is enforced via `multicall(deadline, data)`
  instead. The CREATE2 pool-address derivation was double-checked and
  DOES match (the first mismatch was a bad `encodePacked` vs `abi.encode`
  in the check itself) — the pool is fine, the struct was the bug.

### SDK versions (pinned, installed 2026-12-03)

Node v24.22.1, npm 10.9.4. `~/workspace/sentinel-agent/`:
- `viem` 2.58.8
- `@uniswap/sdk-core` 7.22.0
- `@uniswap/v3-sdk` 3.31.11
- `typescript` 5.9.3, `tsx` 4.23.15, `@types/node` 24.10.1 (dev)

### Price-feed proof (live run 2026-12-03, block 12262421)

Command: `cd ~/workspace/sentinel-agent && npm run price`
(`npx tsx src/price.ts`; `npm run typecheck` = `tsc --noEmit`, clean.)

```
Sepolia chain 11155111 — block 12262421
WETH/USDC 0.05% — tick 168603, liquidity 13044035461217202
  PRICE: 47645.36 USDC per WETH
WETH/USDC 0.30% — tick 168600, liquidity 8791053864914239
  PRICE: 47658.18 USDC per WETH
```

Both pools agree within 0.03% — feed is coherent. Price computed from
`slot0` sqrtPriceX96 in exact BigInt arithmetic (see `src/price.ts`).

**Testnet price artifact — read this before building the rule:** the
Sepolia pool prices WETH at ~$47.6k, not the real-world ~$1.6k. The
pool is thin and nobody arbs it. Consequence: Sentinel's rule MUST be
relative — pool price vs the pool's own 24h TWAP — never an absolute
real-world level. (Optional cross-check exists: Chainlink ETH/USD Sepolia
feed `0x694AA1769357215DE4FAC081bf1f309aDC325306` — NOT verified by me,
do not rely on it without a live read.)

### Wallet + funding (Sepolia testnet only)

- Farming wallet `0x6Ff90F36913Cd898254C0BAAE4c15d1FE856a7C0` holds
  **0.1298 Sepolia ETH, 0.006 WETH, 662.18 test USDC** (live checks
  2026-12-03 after the phase 3 top-up; was 0.1498 ETH / 0 WETH /
  0 USDC before funding). Gas is ample; USDC covers ~2.7 max-size
  trades.
- Test USDC routes:
  - **(a) Circle faucet** — https://faucet.circle.com — 20 USDC per
    request, once every 2 hours per address/network, no account, reCAPTCHA
    (human step — user tap). Canonical route; do this first.
  - **(b) Swap on the live pool** — wrap Sepolia ETH → WETH, swap
    WETH → USDC on the 0.05% pool (real liquidity, QuoterV2 verified
    working). Fully on-chain, no faucet needed. Fallback / demo-narrative
    option.

### No transactions in phase 1
Price feed is read-only. No funds moved, no repo created yet.

## Phase 2 — DONE 2026-12-03 (repo + rule engine + executor + first swap)

- Public repo https://github.com/XirGabby/sentinel-agent (13 commits,
  small frequent history) — rule engine, TWAP oracle, guardrails,
  executor, agent loop + decision log, AI attribution + spec docs.
- Funding on Sepolia: wrapped 0.02 ETH → WETH (tx `0x37cb07…34d0f`),
  swapped 0.005 WETH → 236.31 test USDC (tx `0xecbad3…5d5d9be25`).
- FIRST LIVE AGENT SWAP: bought 0.0009995 WETH for 47.28 test USDC
  (tx `0x522a25…110adc4`, block 12262501) — a clearly-labeled MANUAL
  TEST, not a rule trigger (rule evaluated: spot −106 bps vs TWAP,
  needs −200). Balances after: 0.1298 Sepolia ETH, 0.0160 WETH,
  189.03 test USDC.
- Key finding: SwapRouter02 on Sepolia uses the NEWER 7-field
  ExactInputSingleParams (NO deadline) — the 8-field struct silently
  mis-encodes and every swap reverts empty (one reverted test tx
  `0x5696cd…f39c96` before the fix).

## Phase 3 — DONE 2026-12-03 (review + minor fixes + watch loop)

Review pass over every repo file; fixes landed as small commits
(`152aad8`, `f4c5c5e`, `0b4012f`, `a287da2`, `4b9fa1d`, `cd2fd7b`,
`13b8595`, `857ff29`, `c5b4039`):

- **TWAP window VERIFIED (the open question):** 0.05% pool
  observationCardinality **900**, oldest observation **26.2h old** —
  the oracle genuinely covers a full 24h, so the "oracle" TWAP source
  in the log is real, no adjustment to the rule or TWAP docs needed.
  The TWAP read now age-checks the oldest observation before calling
  observe() instead of silently falling back to the session average on
  ANY error (an RPC/contract failure after the age check now
  propagates and is logged as a failed cycle). Fallback RPC
  (`eth.llamarpc.com`) added to both clients.
- **Rule parser hardened (14 cases tested, all pass):** rejects
  unsupported sides ("sell ... dips", "buy ... rises" — the executor
  only implements buy-the-dip and sell-the-rally), non-WETH rules,
  zero/negative sizes, zero trades, and trailing garbage; trailing
  period still accepted.
- **Executor now implements the sell direction** (was buy-only while
  the parser allowed sell rules — a real semantic bug).
- **Trade count persists across runs** (`logs/state.json`, gitignored,
  keyed by rule text) so the 3-trade cap holds across hourly `--once`
  runs, not just within one process. Manual-test swaps never count.
- **Trade log now records the actual amount out** (tokenOut balance
  delta) and the swap's real block (from the receipt), plus TWAP +
  deviation on every trade entry — no more quoted-only figures.
- **Failed cycles are logged, never swallowed:** a cycle error
  (RPC down, quote reverted) writes a `refusal` entry and exits
  nonzero in `--once` mode. `--interval` is validated (NaN → 60s,
  minimum 5s); session history capped at 1000 observations.
- **Funding topped up for the watch:** `fund` now targets 650 USDC
  (≈2.7 max-size trades) and only wraps ETH when WETH is short. Two
  0.005 WETH → USDC swaps (txs `0x95c6ec…ec5f9`, `0xefa9a1…f8c`);
  balances now **0.1298 Sepolia ETH, 0.006 WETH, 662.18 test USDC**;
  a third run returns early ("already funded").
- **Watch loop:** `npm run watch` = one live evaluation cycle
  (`python3 scripts/run-with-key.py npm run agent -- --once`).
  Dry-run + live single-check tested 2026-12-03 ~11:45 WAT: both
  evaluated cleanly (spot 47,330.97 vs TWAP 47,780.07, **−93 bps**,
  needs ≤ −200 bps), logged "no trigger", no swap, exit 0.
- Hourly cron `sentinel-watch-hourly` (Africa/Lagos) runs the single
  check; silent on no-trigger, reports a genuine trigger + swap with
  tx hash and trigger numbers to the main chat. Never fakes a trigger.
- Checked and found already correct: tick→price math (cross-checked
  0.003% vs sqrtPrice), QuoterV2 path encoding, guardrail slippage
  floor, kill-switch behavior, chain-id assertion, decision-log
  honesty (manual vs triggered). The `expiresAt` rule field is dead
  (parsed by nothing) but harmless — left as is.

### Rule status after phase 3
Spot 47,330.97 USDC/WETH vs 24h TWAP 47,780.07 → **−93 bps**
(needs ≤ −200 bps). No natural trigger yet; the watch loop is now
watching hourly for one before the Dec 7 demo.

## Remaining phases (Dec 3–10)

### Dec 3 — repo + funding ✅ DONE (phase 2 + phase 3 top-up)
- Public GitHub repo `sentinel-agent` created, scaffold pushed as small
  frequent commits. Funding via pool swap (route b) — Circle faucet
  not needed. Submission deadline/time still to confirm (event ends
  Dec 10 — verify the cutoff hour, do not assume).

### Dec 4 — rule engine + watcher ✅ DONE (phase 2)
- Rule parser + watcher + decision log live; TWAP via pool oracle.

### Dec 5 — executor (testnet swaps) ✅ DONE (phase 2)
- QuoterV2 + SwapRouter02 live; first swap verified on-chain.

### Dec 6 — guardrails + dashboard
- Guardrails, all enforced before any send: spend cap per trade, slippage
  limit (amountOutMinimum from quote), token allowlist (WETH/USDC only),
  max-trades cap, kill switch (halts all execution).
- Dashboard: live price, rule state, TWAP, decision log with tx hashes.
  Static page + API, deploy to Vercel (clean `<name>.vercel.app` domain
  per standing rule; Sepolia RPC reads only, no keys in the client).

### Dec 7 — end-to-end live demo run
- Full loop on Sepolia: rule triggers → real swap → dashboard shows the
  decision + tx hash. Harden edge cases (RPC flakiness, quote staleness,
  no-liquidity path). Rehearse the demo narrative.

### Dec 8 — demo video + submission draft
- Demo video 2–4 min (aim ~3 min), NORMAL SPEED (rule 4 — never speed it up;
  under 2 min or over 4 min = automatically rejected on upload). Script: rule in plain English → live dashboard → trigger
  → real Sepolia swap → tx hash on Etherscan Sepolia → decision log.
- README, submission draft (project description, repo, demo link, video).

### Dec 9 — submit + buffer
- Submit to ETHGlobal (project submission form). Fix anything the form
  flags. Buffer day for breakage.

### Dec 10 — deadline day
- Final checks; submission must be in before the event close (exact hour
  TBD — see Dec 3 task). No new features after Dec 9.

## Risks
- **Faucet USDC**: reCAPTCHA is a human step; 2h cooldown per address.
  Mitigation: claim early Dec 3; pool-swap route (b) as backup.
- **Quoter/SDK gotchas**: QuoterV2 needs struct/path encoding (v1 flat
  signature reverts); v3-sdk + sdk-core versions must stay paired as
  pinned. SwapRouter02 needs the 7-field `ExactInputSingleParams` (NO
  deadline) — the 8-field struct silently mis-encodes and every swap
  reverts empty. Mitigation: both verified live on-chain Dec 3; keep
  pins and the corrected ABI.
- **Pool price artifact**: ~$47.6k/WETH on Sepolia vs ~$1.6k real. Rule
  must stay relative (vs pool TWAP). Never show the absolute number as a
  real-world price in the demo.
- **Rule may not trigger live** during the demo window (thin testnet
  market, low volatility). Mitigation: a clearly-labeled demo mode with a
  tighter threshold + a manual trigger for the video; never fake a trigger.
- **Sepolia RPC flakiness**: publicnode can 403/slow. Mitigation: retry
  with backoff; fallback RPCs (eth.llamarpc.com, Alchemy if keyed).
- **Thin liquidity / slippage**: keep demo trade sizes tiny (well under
  the pool's depth); slippage guard enforces amountOutMinimum.
- **Commit discipline (DISQUALIFICATION RISK)**: rule 2 / Version
  Control — small frequent commits from the very first commit onward,
  every day Dec 3–10; never a giant end-of-day dump, never a squashed
  mega-commit. A missing history or one large commit can disqualify the
  submission regardless of how good the build is.

## Demo / submission checklist
- [x] Public GitHub repo, README, small frequent commit history
- [ ] Live dashboard (Vercel) showing price, rule, decisions + tx hashes
- [x] At least one real Sepolia swap executed by the agent (tx hash)
- [ ] Demo video 2–4 min (aim ~3 min), normal speed — under 2 min or over 4 min = automatic rejection
- [ ] ETHGlobal submission form completed before the Dec 10 close
- [ ] Nothing on mainnet, no real money anywhere in the build

## Judging format (added 2026-12-03 — from the ETHGlobal info page)

**Attending Judging Sessions:** if selected as a finalist, the judging
session details appear on the Hacker Dashboard. On judging day, the team
goes to a green room, then the official judging room to present LIVE to
the judges. **7 minutes total per team: 4 minutes for the demo, 3 minutes
for Q&A.**

Implications for the build:
- The demo must be presentable LIVE in 4 minutes, not just on video.
  The dashboard + decision log must be simple enough for Gabby to walk
  through cold: rule in plain English → live price vs TWAP → trigger →
  real Sepolia swap → tx hash on Etherscan Sepolia.
- Rehearsal is a later-phase task (Dec 7–8, with the end-to-end live
  demo run); the plan's demo-video script and the live-demo script
  should be the same 4-minute story.

### Q&A prep — honest draft answers (to rehearse, not to memorise verbatim)

- **"What inspired your project?"** — The theme itself: agents acting on
  markets. An agent that only chats about prices isn't acting. Sentinel
  takes a plain-English instruction from a person and acts on a real
  market, with guardrails — that is what an agentic market participant
  should look like.
- **"What tools did you use, and why?"** — TypeScript + viem + the
  Uniswap v3 SDK, on Ethereum Sepolia testnet, dashboard on Vercel.
  viem for typed, reliable chain reads and writes; the Uniswap v3 SDK
  for correct swap math (quotes, slippage, price limits); Sepolia
  because the build runs on testnet only and costs $0 real money;
  Vercel because the dashboard is a static read-only view of on-chain
  state. No mainnet, no real funds anywhere in the build.
- **"What challenges did you solve, and how?"** — (1) The Sepolia pool
  prices WETH at ~$47k, a testnet artifact vs ~$1.6k real — solved by
  making the rule relative (pool price vs its own 24h TWAP), never an
  absolute level. (2) QuoterV2 rejects the v1 flat
  `quoteExactInputSingle` signature — solved by using the V2 struct/path
  encoding, verified live on-chain. (3) Letting an agent move money,
  even test money, needs guardrails before any send — solved with a
  per-trade cap, slippage limit, WETH/USDC-only allowlist, max-trades
  cap, and a kill switch, all enforced in code before any transaction.


## Demo video tips (added 2026-12-03 — ETHGlobal "Tips for a Great Demo Video")

- **Length is a hard gate: BETWEEN 2 and 4 minutes.** Under 2 min or over 4
  min is AUTOMATICALLY rejected on upload. Aim ~3 min. (This corrects the
  earlier "under 4 min" wording — the lower bound matters too.)
- Don't rush; speak clearly at an easy pace.
- Avoid background noise and echo (quiet room, no echo).
- Keep introductions short: max 20 seconds on backstory, then straight to
  the project.
- Show the project in action and skip unnecessary waiting — editing out
  waiting is allowed (but never speed up footage; rule 4 still applies).
- Slides: max 4 bullet points per slide.

Video is a Dec 7–8 phase; these tips shape the script and the edit, not
the build.

## Demo video — common mistakes to avoid (added 2026-12-03 — ETHGlobal "Common mistakes to avoid in your demo video")

Hard requirements that change the video approach:

1. **Minimum 720p resolution — upload FAILS below 720p.**
2. **Max 4 minutes — upload FAILS over 4 minutes.** (With the 2-min lower
   bound from the tips: the video must be 2–4 min, aim ~3 min.)
3. **DO NOT speed up the video to fit the time limit.**
4. **DO NOT play music with text describing the project instead of talking.**
5. **DO NOT record with a mobile phone.**
6. **DO NOT use a text-to-speech synthesizer / AI voiceover.**

Implication — unlike the CMC demo video (which used TTS narration), this
video MUST use Gabby's own voice: he records the voiceover himself on a
computer (not a phone), 720p minimum, 2–4 min. Division of labour for the
Dec 7–8 video phase: Ultron writes the script and builds the
visuals/slides; Gabby records the voiceover. Real voice, real pace, no
music-with-text, no phone, no TTS.

## Judging criteria (added 2026-12-03 — ETHGlobal info page, "previous examples of good projects")

Judges evaluate the project on five categories:

1. **Technicality:** How complex is the problem you're addressing, and how
   sophisticated is your solution?
2. **Originality:** Is your project introducing a new idea or creatively
   solving an existing problem?
3. **Practicality:** How complete and functional is your project? Could it
   be used by its target audience today?
4. **Usability (UI/UX/DX):** How intuitive is your project? Have you made
   it easy for users to interact with your solution?
5. **WOW Factor:** Does your project leave a lasting impression? The
   catch-all for anything unique or impressive that may not fit the other
   categories.

**Two-round structure (async events):** Round 1 is asynchronous judging
and is used to screen projects; the judging criteria are the same for
both rounds. Typically only the **top 20% of projects advance to the live
judging** session (the 7-minute live demo + Q&A from the Judging format
section above).

Design implication: the async submission must win ON ITS OWN — most
projects never reach a live room. Practicality (a complete, working
product, not a mock) and Usability (a polished dashboard a judge can
understand in seconds) matter as much as the idea itself. The WOW factor
for Sentinel is the live on-chain action: a plain-English rule → a real
Sepolia swap → a tx hash the judge can verify, with the decision log
showing why the agent acted. Technicality is the guarded execution
(quotes, slippage, TWAP-relative triggers, guardrails before any send);
Originality is the agent that *acts* on markets rather than chatting
about them.
