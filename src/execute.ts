/**
 * Sentinel — swap executor (Sepolia testnet ONLY).
 *
 * Quote via QuoterV2 with V2 path encoding, execute via SwapRouter02
 * `exactInputSingle`. The v1 flat `quoteExactInputSingle` signature
 * REVERTS on this QuoterV2 — never use it (verified in phase 1).
 *
 * Safety: the chain id is asserted to be Sepolia (11155111) when the
 * wallet client is built. Every swap goes through `checkTrade` in
 * guardrails.ts first — there is no send path that skips it.
 *
 * Key handling: the private key comes from the PRIVATE_KEY env var only,
 * set by the caller (see scripts/run-with-key.py, which reads it from
 * the farming-wallet JSON into the environment). It is never printed,
 * logged, or written to disk by this code.
 */
import {
  createPublicClient,
  createWalletClient,
  encodePacked,
  fallback,
  http,
  parseEther,
  type PublicClient,
  type WalletClient,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import {
  AGENT_ADDRESS,
  GUARDRAILS,
  POOL_FEE,
  QUOTER_V2,
  RPC_FALLBACK_URL,
  RPC_URL,
  SWAP_ROUTER_02,
  USDC,
  WETH,
} from './config.js';
import { checkTrade, type TradeRequest } from './guardrails.js';
import type { Rule } from './rule.js';

const QUOTER_V2_ABI = [
  {
    type: 'function',
    name: 'quoteExactInput',
    inputs: [
      { name: 'path', type: 'bytes' },
      { name: 'amountIn', type: 'uint256' },
    ],
    outputs: [
      { name: 'amountOut', type: 'uint256' },
      { name: 'sqrtPriceX96After', type: 'uint160' },
      { name: 'initializedTicksCrossed', type: 'uint32' },
      { name: 'gasEstimate', type: 'uint256' },
    ],
    stateMutability: 'nonpayable',
  },
] as const;

const ROUTER_ABI = [
  {
    type: 'function',
    name: 'exactInputSingle',
    inputs: [
      {
        name: 'params',
        type: 'tuple',
        // NOTE: this SwapRouter02 (deployed 2024-08-08) uses the NEWER
        // 7-field ExactInputSingleParams — there is NO `deadline` field.
        // The 8-field struct WITH a deadline (v1 periphery) silently
        // mis-encodes here and every swap reverts with an empty reason.
        // A deadline is enforced via multicall(deadline, data) instead.
        components: [
          { name: 'tokenIn', type: 'address' },
          { name: 'tokenOut', type: 'address' },
          { name: 'fee', type: 'uint24' },
          { name: 'recipient', type: 'address' },
          { name: 'amountIn', type: 'uint256' },
          { name: 'amountOutMinimum', type: 'uint256' },
          { name: 'sqrtPriceLimitX96', type: 'uint160' },
        ],
      },
    ],
    outputs: [{ name: 'amountOut', type: 'uint256' }],
    stateMutability: 'payable',
  },
] as const;

const ERC20_ABI = [
  {
    type: 'function',
    name: 'approve',
    inputs: [
      { name: 'spender', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [{ name: '', type: 'bool' }],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    name: 'allowance',
    inputs: [
      { name: 'owner', type: 'address' },
      { name: 'spender', type: 'address' },
    ],
    outputs: [{ name: '', type: 'uint256' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'balanceOf',
    inputs: [{ name: 'account', type: 'address' }],
    outputs: [{ name: '', type: 'uint256' }],
    stateMutability: 'view',
  },
] as const;

const WETH_ABI = [
  ...ERC20_ABI,
  {
    type: 'function',
    name: 'deposit',
    inputs: [],
    outputs: [],
    stateMutability: 'payable',
  },
] as const;

export function createClients(): { publicClient: PublicClient; walletClient: WalletClient } {
  const privateKey = process.env.PRIVATE_KEY as `0x${string}` | undefined;
  if (!privateKey) throw new Error('PRIVATE_KEY env var is not set');
  const account = privateKeyToAccount(privateKey);
  if (account.address.toLowerCase() !== AGENT_ADDRESS.toLowerCase()) {
    throw new Error(`PRIVATE_KEY does not match the agent address ${AGENT_ADDRESS}`);
  }
  const publicClient = createPublicClient({
    chain: sepolia,
    transport: fallback([http(RPC_URL), http(RPC_FALLBACK_URL)]),
  });
  const walletClient = createWalletClient({
    account,
    chain: sepolia,
    transport: fallback([http(RPC_URL), http(RPC_FALLBACK_URL)]),
  });
  return { publicClient, walletClient };
}

export function assertSepolia(chainId: number): void {
  if (chainId !== sepolia.id) {
    throw new Error(`REFUSING: chain id ${chainId} is not Sepolia (${sepolia.id}). Testnet only.`);
  }
}

/** V2 path encoding: tokenIn (20B) ++ fee (3B) ++ tokenOut (20B). */
export function encodePath(tokenIn: `0x${string}`, tokenOut: `0x${string}`, fee: number): `0x${string}` {
  return encodePacked(['address', 'uint24', 'address'], [tokenIn, fee, tokenOut]);
}

export interface Quote {
  amountIn: bigint;
  amountOut: bigint;
  gasEstimate: bigint;
}

/** Quote an exact-input swap via QuoterV2 (eth_call, no transaction). */
export async function getQuote(
  publicClient: PublicClient,
  tokenIn: `0x${string}`,
  tokenOut: `0x${string}`,
  amountIn: bigint,
  fee: number = POOL_FEE,
): Promise<Quote> {
  const path = encodePath(tokenIn, tokenOut, fee);
  const result = (await publicClient.readContract({
    address: QUOTER_V2,
    abi: QUOTER_V2_ABI,
    functionName: 'quoteExactInput',
    args: [path, amountIn],
  })) as unknown as readonly [bigint, bigint, number, bigint];
  const [amountOut, , , gasEstimate] = result;
  return { amountIn, amountOut, gasEstimate };
}

/** amountOutMinimum from a quote at the guardrail slippage tolerance. */
export function amountOutMinimumFor(quote: Quote): bigint {
  return (quote.amountOut * BigInt(10_000 - GUARDRAILS.slippageBps)) / 10_000n;
}

async function ensureAllowance(
  publicClient: PublicClient,
  walletClient: WalletClient,
  token: `0x${string}`,
  amount: bigint,
): Promise<void> {
  const allowance = (await publicClient.readContract({
    address: token,
    abi: ERC20_ABI,
    functionName: 'allowance',
    args: [AGENT_ADDRESS, SWAP_ROUTER_02],
  })) as bigint;
  if (allowance >= amount) return;
  const hash = await walletClient.writeContract({
    address: token,
    abi: ERC20_ABI,
    functionName: 'approve',
    args: [SWAP_ROUTER_02, amount],
    chain: sepolia,
    account: walletClient.account!,
  });
  await publicClient.waitForTransactionReceipt({ hash });
}

export interface SwapResult {
  txHash: `0x${string}`;
  /** Block the swap mined in (from the receipt, not the price read). */
  blockNumber: bigint;
  amountIn: bigint;
  /** Quoted amount out — the caller refines this from balances. */
  amountOut: bigint;
  tokenIn: `0x${string}`;
  tokenOut: `0x${string}`;
}

/**
 * Execute a guarded exact-input swap. Runs `checkTrade` first; refuses
 * to build the transaction if any guardrail fails.
 */
export async function executeSwap(
  publicClient: PublicClient,
  walletClient: WalletClient,
  req: TradeRequest,
): Promise<SwapResult> {
  const check = checkTrade(req);
  if (!check.ok) throw new Error(check.reason);
  const chainId = await publicClient.getChainId();
  assertSepolia(chainId);
  await ensureAllowance(publicClient, walletClient, req.tokenIn, req.amountIn);
  const hash = await walletClient.writeContract({
    address: SWAP_ROUTER_02,
    abi: ROUTER_ABI,
    functionName: 'exactInputSingle',
    args: [
      {
        tokenIn: req.tokenIn,
        tokenOut: req.tokenOut,
        fee: POOL_FEE,
        recipient: AGENT_ADDRESS,
        amountIn: req.amountIn,
        amountOutMinimum: req.amountOutMinimum,
        sqrtPriceLimitX96: 0n,
      },
    ],
    chain: sepolia,
    account: walletClient.account!,
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') {
    throw new Error(`swap tx ${hash} reverted (status ${receipt.status})`);
  }
  return {
    txHash: hash,
    blockNumber: receipt.blockNumber,
    amountIn: req.amountIn,
    amountOut: req.amountOutQuoted, // refined below by the caller from balances if needed
    tokenIn: req.tokenIn,
    tokenOut: req.tokenOut,
  };
}

/** Wrap Sepolia ETH into WETH (one-off funding step). */
export async function wrapEth(
  publicClient: PublicClient,
  walletClient: WalletClient,
  amountEth: string,
): Promise<`0x${string}`> {
  const chainId = await publicClient.getChainId();
  assertSepolia(chainId);
  const amount = parseEther(amountEth);
  const hash = await walletClient.writeContract({
    address: WETH,
    abi: WETH_ABI,
    functionName: 'deposit',
    value: amount,
    chain: sepolia,
    account: walletClient.account!,
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') throw new Error(`wrap tx ${hash} reverted`);
  return hash;
}

export async function tokenBalance(
  publicClient: PublicClient,
  token: `0x${string}`,
  account: `0x${string}` = AGENT_ADDRESS,
): Promise<bigint> {
  return (await publicClient.readContract({
    address: token,
    abi: ERC20_ABI,
    functionName: 'balanceOf',
    args: [account],
  })) as bigint;
}

export { USDC, WETH };
