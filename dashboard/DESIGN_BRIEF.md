# Sentinel dashboard — design brief (rework 2026-12-13)

## Discovery
- Product: AI trading agent with hard guardrails (ETHGlobal Agentic Markets,
  Sepolia testnet only). Rule in plain English → hourly evaluation against
  Uniswap v3 spot vs 24h TWAP → trade only inside caps/allowlist/kill switch.
- Audience: hackathon judges, Gabby. One job: in 5 seconds — where is spot
  vs the trigger, what fired, what was refused.
- Real data only, verified 2026-12-13 from `logs/decisions.jsonl` + live
  `/api/status`: 149 evaluations, production 2/3 (−856, −818 bps, Dec 9),
  demo 1/1 (−44 bps, labeled), 11 refusals, 1 manual test, 4 funding.
  Watch off since Dec 9; pool still read live. Testnet price is an artifact
  — labeled, one line.
- Gabby feedback on previous (editorial ledger): upgrade, too many words.

## Three directions considered
1. **Watchtower instrument (chosen)** — graphite + safety-yellow, left rail
   (rule + guardrails), main column = deviation gauge, chart, record.
   Guardrail vernacular: road barrier / hazard marking. Dense, data-first.
2. Flight-recorder light — pale grey-green, timeline-first, mono log as hero.
   Rejected: log-first buries the one question (distance to trigger).
3. Terminal phosphor — green-on-black console. Rejected: AI-default cluster
   (near-black + acid accent), reads costume, not instrument.

## Identity (checked against ledger — differs from all rows)
- Not Sentinel-old (paper/Fraunces/burnt-orange), not VestPad (grey-blue/
  indigo/Space Grotesk), not FYNA (white/colour tiers), not Ascend
  (teal-black/emerald/gold), not Cyber-Monarch (plum/bone/crimson).
- Tokens: graphite `#1B1D1F`, panel `#232629`, bone `#ECE9E2`,
  muted `#9BA0A3`, line `#33373B`, safety-yellow `#F2C230` (accent, sparing),
  refusal red `#E4572E` semantic only.
- Type: IBM Plex Sans Condensed (display/labels) + Public Sans (text) +
  JetBrains Mono (tabular figures). Radius 4px, flat, no shadows/glow.
- Memorable element: deviation gauge — horizontal track, trigger notch at
  −200, live marker, trade ticks at −856/−818.
- Anti-goals: paragraphs, card grids, gradients, eyebrows everywhere,
  invented proof, serif editorial anything.

## References (inspected 2026-12-13)
| Source | Area | Learn from | Do not copy | Adaptation |
|---|---|---|---|---|
| mobbin.com | Finance+ product screens | Real fintech density, status-first hierarchy | Any app's layout/branding | Rail + data column, status before story |
| Linear (skill Part 2 DNA) | Product UI | Accent once per viewport, quiet chrome | Dark-violet identity | Yellow as punctuation only |
| Vercel (skill Part 2 DNA) | Editorial contrast | 550 workhorse weight, reduced motion | Geist/black-white | Condensed labels, motion tokens |
| Refactoring UI (skill Part 2) | Hierarchy | De-emphasize competitors, labels last resort | — | Numbers self-explain; fragments |
| Road-barrier vernacular | Subject material | Hazard yellow = guardrail, literal | Chevron decoration overload | One hazard stripe under wordmark |

## States
Loading skeleton · error + Retry · empty record · filter (All/Trades/
Refusals) · chart hover readout · stale timestamp. Mobile: rail stacks,
gauge + number first, table scrolls in its container.
