/**
 * Sentinel dashboard API — read-only status for the live dashboard.
 *
 * GET /api/status returns:
 *   - live spot price + 24h TWAP from the Uniswap v3 WETH/USDC 0.05%
 *     pool on Ethereum Sepolia (raw JSON-RPC eth_calls, no keys, no
 *     signing — this function can never send a transaction);
 *   - the production rule, its deviation from TWAP in bps, and the
 *     distance to the trigger;
 *   - guardrail status (mirrors src/config.ts GUARDRAILS);
 *   - the decision log (fetched from the public GitHub repo, with a
 *     bundled snapshot as fallback), latest entries first.
 *
 * The price math is a faithful port of src/pool.ts (exact BigInt
 * arithmetic). The Sepolia pool price (~47k USDC/WETH) is a testnet
 * artifact — the rule is relative to the pool's own TWAP, never an
 * absolute real-world level, and the dashboard labels it as such.
 */
const fs = require('node:fs');
const path = require('node:path');

const POOL = '0x3289680dD4d6C10bb19b899729cda5eEF58AEfF1'; // WETH/USDC 0.05%
const RPCS = [
  'https://ethereum-sepolia-rpc.publicnode.com',
  'https://eth.llamarpc.com',
  'https://rpc.sepolia.org',
];
const LOG_URL =
  'https://raw.githubusercontent.com/XirGabby/sentinel-agent/main/logs/decisions.jsonl';
// The raw CDN can serve a minutes-stale log to some edges; the API
// contents endpoint does not. Unauthenticated API rate limit is 60/hr
// per IP, so cache in-function for 60s and fall back raw -> snapshot.
const LOG_API_URL =
  'https://api.github.com/repos/XirGabby/sentinel-agent/contents/logs/decisions.jsonl';
let logCache = { at: 0, text: '', source: 'unavailable' };

const RULE_TEXT =
  'buy WETH when it dips 2% below its 24h TWAP, max 0.005 ETH per trade, at most 3 trades';
const THRESHOLD_BPS = 200;
// Mirrors GUARDRAILS in src/config.ts — keep in sync.
const GUARDRAILS = {
  maxTradeEth: '0.005',
  maxTrades: 3,
  slippageBps: 100,
  allowlist: ['WETH', 'USDC'],
  killSwitch: 'KILL file in repo root halts the agent immediately',
};

const SEL = {
  slot0: '0x3850c7bd',
  observe: '0x883bdbfd',
  observations: '0x252c09d7',
};

async function rpc(method, params) {
  let lastErr;
  for (const url of RPCS) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: AbortSignal.timeout(8000),
      });
      const json = await res.json();
      if (json.error) throw new Error(json.error.message || 'rpc error');
      return json.result;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('all RPC endpoints failed');
}

const ethCall = (data) => rpc('eth_call', [{ to: POOL, data }, 'latest']);

/** 32-byte words of an ABI-encoded return value, as BigInts (unsigned). */
function words(hex) {
  const body = hex.startsWith('0x') ? hex.slice(2) : hex;
  const out = [];
  for (let i = 0; i + 64 <= body.length; i += 64) {
    out.push(BigInt('0x' + body.slice(i, i + 64)));
  }
  return out;
}

/** Interpret a 256-bit word as a signed integer (int24/int56 sign-extended). */
function signed(word) {
  return word >= 2n ** 255n ? word - 2n ** 256n : word;
}

const pad32 = (n) => BigInt(n).toString(16).padStart(64, '0');

/** Port of sqrtPriceToUsdcPerWeth from src/pool.ts. */
function sqrtPriceToUsdcPerWeth(sqrtPriceX96) {
  const numerator = 2n ** 192n * 10n ** 12n * 100n;
  const cents = numerator / (sqrtPriceX96 * sqrtPriceX96);
  const scaled = (2n ** 192n * 10n ** 12n * 1_000_000n) / (sqrtPriceX96 * sqrtPriceX96);
  return {
    scaled,
    display: `${cents / 100n}.${(cents % 100n).toString().padStart(2, '0')}`,
  };
}

/** Port of tickToUsdcPerWethScaled from src/pool.ts. */
function tickToUsdcPerWethScaled(tick) {
  const BASE = 1_000_100_000_000_000_000n;
  const ONE = 1_000_000_000_000_000_000n;
  let result = ONE;
  let base = BASE;
  let exp = Math.abs(tick);
  while (exp > 0) {
    if (exp % 2 === 1) result = (result * base) / ONE;
    base = (base * base) / ONE;
    exp = Math.floor(exp / 2);
  }
  if (tick >= 0) return (ONE * ONE) / result;
  return result;
}

function scaledToDisplay(scaled) {
  const whole = scaled / 1_000_000n;
  const frac = scaled % 1_000_000n;
  return `${whole}.${frac.toString().padStart(6, '0').slice(0, 2)}`;
}

async function readMarket() {
  const [slot0Hex, blockHex] = await Promise.all([
    ethCall(SEL.slot0),
    rpc('eth_blockNumber', []),
  ]);
  const w = words(slot0Hex);
  const spot = sqrtPriceToUsdcPerWeth(w[0]);
  const tick = Number(signed(w[1]));
  const observationIndex = Number(w[2]);
  const cardinality = Number(w[3]);

  // Age-check the oracle exactly like src/pool.ts: only trust
  // observe([86400, 0]) if the oldest observation is >= 24h old.
  const oldestSlot = cardinality > 0 ? (observationIndex + 1) % cardinality : 0;
  let oldest = words(await ethCall(SEL.observations + pad32(oldestSlot)));
  let oldestTs = Number(oldest[0]);
  if (oldestTs === 0) {
    oldest = words(await ethCall(SEL.observations + pad32(0)));
    oldestTs = Number(oldest[0]);
  }
  const nowSec = Math.floor(Date.now() / 1000);
  let twap = null;
  if (oldestTs > 0 && nowSec - oldestTs >= 86400) {
    const data = SEL.observe + pad32(32) + pad32(2) + pad32(86400) + pad32(0);
    const ow = words(await ethCall(data));
    const cumOffset = Number(ow[0]) / 32; // word index of tickCumulatives array
    const cumThen = signed(ow[cumOffset + 1]);
    const cumNow = signed(ow[cumOffset + 2]);
    const avgTick = Number((cumNow - cumThen) / 86400n);
    const scaled = tickToUsdcPerWethScaled(avgTick);
    twap = { scaled, display: scaledToDisplay(scaled), source: 'oracle' };
  }
  return {
    block: Number(BigInt(blockHex)),
    tick,
    spot,
    twap,
    oracleAgeHours: oldestTs > 0 ? Math.round(((nowSec - oldestTs) / 3600) * 10) / 10 : null,
  };
}

async function readLog() {
  if (Date.now() - logCache.at < 60_000 && logCache.text) return logCache;
  try {
    const res = await fetch(LOG_API_URL, {
      headers: { accept: 'application/vnd.github.raw+json' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`github api ${res.status}`);
    logCache = { at: Date.now(), text: await res.text(), source: 'github-api' };
    return logCache;
  } catch {
    try {
      const res = await fetch(`${LOG_URL}?t=${Date.now()}`, {
        signal: AbortSignal.timeout(8000),
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(`github raw ${res.status}`);
      logCache = { at: Date.now(), text: await res.text(), source: 'github-raw' };
      return logCache;
    } catch {
      try {
        const snapshot = path.join(__dirname, '..', 'decisions.snapshot.jsonl');
        return { text: fs.readFileSync(snapshot, 'utf-8'), source: 'snapshot' };
      } catch {
        return { text: '', source: 'unavailable' };
      }
    }
  }
}

module.exports = async (req, res) => {
  try {
    const [market, log] = await Promise.all([readMarket(), readLog()]);
    const entries = log.text
      .split('\n')
      .filter((l) => l.trim())
      .map((l) => {
        try {
          return JSON.parse(l);
        } catch {
          return null;
        }
      })
      .filter(Boolean);

    const counts = { evaluation: 0, trade: 0, refusal: 0, funding: 0, 'manual-test': 0, demo: 0 };
    let productionTrades = 0;
    let demoTrades = 0;
    for (const e of entries) {
      if (counts[e.kind] !== undefined) counts[e.kind] += 1;
      if (e.demo) counts.demo += 1;
      if (e.kind === 'trade' && !e.demo) productionTrades += 1;
      if (e.kind === 'trade' && e.demo) demoTrades += 1;
    }

    const deviationBps = market.twap
      ? Number(((market.spot.scaled - market.twap.scaled) * 10_000n) / market.twap.scaled)
      : null;

    res.setHeader('cache-control', 'no-store');
    res.status(200).json({
      fetchedAt: new Date().toISOString(),
      network: 'Ethereum Sepolia (testnet)',
      pool: POOL,
      block: market.block,
      tick: market.tick,
      spotUsdcPerWeth: market.spot.display,
      twapUsdcPerWeth: market.twap ? market.twap.display : null,
      twapSource: market.twap ? market.twap.source : null,
      oracleAgeHours: market.oracleAgeHours,
      deviationBps,
      thresholdBps: THRESHOLD_BPS,
      bpsToTrigger: deviationBps === null ? null : deviationBps + THRESHOLD_BPS,
      triggered: deviationBps !== null && deviationBps <= -THRESHOLD_BPS,
      rule: RULE_TEXT,
      guardrails: { ...GUARDRAILS, productionTrades, demoTrades },
      counts,
      logSource: log.source,
      entries: entries.slice(-60).reverse(),
      series: entries
        .filter((e) => e.deviationBps !== undefined && e.deviationBps !== null)
        .map((e) => ({ ts: e.ts, dev: e.deviationBps, kind: e.kind, demo: !!e.demo })),
    });
  } catch (err) {
    res.status(502).json({ error: String(err && err.message ? err.message : err) });
  }
};
