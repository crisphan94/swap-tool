import { ethers } from 'ethers'
import { CHAINS, type ChainKey } from './config'
import { ERC20_ABI, PERMIT2_ABI, UNIVERSAL_ROUTER_ABI } from './abis'

// ─── Constants ────────────────────────────────────────────────────────────────

const MAX_UINT256 = ethers.MaxUint256
// type(uint160).max
const MAX_UINT160 = BigInt('0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF')
// type(uint48).max  ≈ year 8921810 – effectively permanent
const MAX_UINT48 = 281474976710655n

// Uniswap Universal Router command byte for V3_SWAP_EXACT_IN
const V3_SWAP_EXACT_IN = 0x00

// Slippage: 0.5% on stablecoin-to-stablecoin swaps
const SLIPPAGE_BPS = 50n // basis points

// Delay between poll attempts (ms)
const POLL_INTERVAL_MS = 2000
// Max time waiting for tokenOut balance after a swap (ms)
const POLL_TIMEOUT_MS = 30000

// ─── Types ────────────────────────────────────────────────────────────────────

export type LogType = 'info' | 'success' | 'error' | 'pending'

export interface SwapLog {
  type: LogType
  message: string
  txHash?: string
  timestamp: number
}

export interface WalletInfo {
  address: string
  balanceA: string
  balanceB: string
  symbolA: string
  symbolB: string
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Encode a Uniswap V3 / Aerodrome CL single-hop swap path.
 * Layout: tokenIn (20 bytes) | fee (3 bytes) | tokenOut (20 bytes)
 */
function encodePath(tokenIn: string, fee: number, tokenOut: string): string {
  const tokenInHex = tokenIn.replace(/^0x/i, '').toLowerCase().padStart(40, '0')
  const feeHex = fee.toString(16).padStart(6, '0')
  const tokenOutHex = tokenOut.replace(/^0x/i, '').toLowerCase().padStart(40, '0')
  return '0x' + tokenInHex + feeHex + tokenOutHex
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** Retry an async fn up to `attempts` times with exponential backoff on RPC-level errors. */
async function withRetry<T>(fn: () => Promise<T>, attempts = 3, delayMs = 1500): Promise<T> {
  let lastErr: unknown
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn()
    } catch (err) {
      lastErr = err
      const msg = err instanceof Error ? err.message : ''
      // Only retry on RPC-level failures (missing revert data, network errors)
      const isRpcError =
        msg.includes('missing revert data') ||
        msg.includes('ECONNRESET') ||
        msg.includes('timeout') ||
        msg.includes('network') ||
        msg.includes('502') ||
        msg.includes('503')
      if (!isRpcError || i === attempts - 1) throw err
      await sleep(delayMs * (i + 1))
    }
  }
  throw lastErr
}

/**
 * Safely approve an ERC-20 token to `spender`.
 * Only approves if current allowance < threshold (e.g. current swap balance).
 */
async function safeERC20Approve(
  token: ethers.Contract,
  spender: string,
  amount: bigint,
  threshold: bigint,
  ownerAddress: string,
): Promise<string | null> {
  const current: bigint = await withRetry(
    () => token.allowance(ownerAddress, spender) as Promise<bigint>,
  )
  if (current >= threshold) return null // sufficient

  const tx = await token.approve(spender, amount)
  const receipt = await tx.wait()
  return receipt?.hash ?? tx.hash
}

// ─── Wallet info ──────────────────────────────────────────────────────────────

export async function getWalletInfo(chainKey: ChainKey): Promise<WalletInfo> {
  const chain = CHAINS[chainKey]
  const privateKey = process.env.PRIVATE_KEY
  if (!privateKey) throw new Error('PRIVATE_KEY not set in environment')

  const provider = new ethers.JsonRpcProvider(chain.rpcUrl)
  const wallet = new ethers.Wallet(privateKey, provider)

  const tokenA = new ethers.Contract(chain.tokens.tokenA.address, ERC20_ABI, provider)
  const tokenB = new ethers.Contract(chain.tokens.tokenB.address, ERC20_ABI, provider)

  const [balA, balB] = await Promise.all([
    tokenA.balanceOf(wallet.address) as Promise<bigint>,
    tokenB.balanceOf(wallet.address) as Promise<bigint>,
  ])

  return {
    address: wallet.address,
    balanceA: ethers.formatUnits(balA, chain.tokens.tokenA.decimals),
    balanceB: ethers.formatUnits(balB, chain.tokens.tokenB.decimals),
    symbolA: chain.tokens.tokenA.symbol,
    symbolB: chain.tokens.tokenB.symbol,
  }
}

// ─── Main swap loop ───────────────────────────────────────────────────────────

/**
 * Execute `iterations` alternating swaps on the given chain.
 * Yields a SwapLog for every notable event (approve, swap, error, etc.).
 *
 * Round lẻ  (0, 2, 4 …): tokenA → tokenB  (USDC → USDT0/USDT)
 * Round chẵn (1, 3, 5 …): tokenB → tokenA  (USDT0/USDT → USDC)
 */
export async function* executeSwaps(
  chainKey: ChainKey,
  iterations: number,
): AsyncGenerator<SwapLog> {
  const chain = CHAINS[chainKey]
  const privateKey = process.env.PRIVATE_KEY

  if (!privateKey) {
    yield log('error', 'PRIVATE_KEY chưa cấu hình. Thêm vào .env.local')
    return
  }

  const provider = new ethers.JsonRpcProvider(chain.rpcUrl)
  const baseWallet = new ethers.Wallet(privateKey, provider)
  // NonceManager tracks nonces locally after first fetch, preventing "nonce already used"
  // errors caused by RPC returning stale eth_getTransactionCount('latest') between txs
  const wallet = new ethers.NonceManager(baseWallet)
  const walletAddress = baseWallet.address

  yield log('info', `Chain: ${chain.name} (ID ${chain.id})`)
  yield log('info', `Wallet: ${walletAddress}`)

  // ── Contract instances ────────────────────────────────────────────────────
  const tokenAContract = new ethers.Contract(chain.tokens.tokenA.address, ERC20_ABI, wallet)
  const tokenBContract = new ethers.Contract(chain.tokens.tokenB.address, ERC20_ABI, wallet)
  const router = new ethers.Contract(chain.universalRouter, UNIVERSAL_ROUTER_ABI, wallet)
  const permit2 = chain.usePermit2
    ? new ethers.Contract(chain.permit2Address, PERMIT2_ABI, wallet)
    : null

  // ── Swap loop ─────────────────────────────────────────────────────────────
  // Detect starting token: check which token has balance, start from it
  let startWithA = true
  try {
    const [balA, balB] = await withRetry(() =>
      Promise.all([
        tokenAContract.balanceOf(walletAddress) as Promise<bigint>,
        tokenBContract.balanceOf(walletAddress) as Promise<bigint>,
      ]),
    )
    if (balA === 0n && balB > 0n) {
      startWithA = false
      yield log(
        'info',
        `Không có ${chain.tokens.tokenA.symbol}, bắt đầu với ${chain.tokens.tokenB.symbol}`,
      )
    }
  } catch {
    // fallback: start with A
  }

  yield log('info', `Bắt đầu ${iterations} lần swap…`)

  for (let i = 0; i < iterations; i++) {
    const isAtoB = startWithA ? i % 2 === 0 : i % 2 !== 0
    const tokenIn = isAtoB ? chain.tokens.tokenA : chain.tokens.tokenB
    const tokenOut = isAtoB ? chain.tokens.tokenB : chain.tokens.tokenA
    const tokenInContract = isAtoB ? tokenAContract : tokenBContract

    // Fetch current balance
    let balance: bigint
    try {
      balance = await withRetry(() => tokenInContract.balanceOf(walletAddress))
    } catch (err) {
      yield log('error', `Round ${i + 1}: Không lấy được balance – ${errMsg(err)}`)
      continue
    }

    const balanceFormatted = ethers.formatUnits(balance, tokenIn.decimals)

    yield log(
      'info',
      `Round ${i + 1}/${iterations}: ${tokenIn.symbol} → ${tokenOut.symbol} | Balance: ${balanceFormatted} ${tokenIn.symbol}`,
    )

    if (balance === 0n) {
      yield log('error', `Round ${i + 1}: Không có ${tokenIn.symbol} — bỏ qua`)
      continue
    }

    // ── Approve tokenIn only ────────────────────────────────────────────────
    try {
      if (!chain.usePermit2) {
        // Ink (Aerodrome): payOrPermit2Transfer tries direct transferFrom first
        // → approve tokenIn → router only; Permit2 not needed
        const txHash = await safeERC20Approve(
          tokenInContract,
          chain.universalRouter,
          MAX_UINT256,
          balance,
          walletAddress,
        )
        if (txHash) yield log('success', `Approved ${tokenIn.symbol} → Router`, txHash)
      } else {
        // Base (Uniswap): ERC-20 → Permit2, then Permit2 → Router
        const txHash = await safeERC20Approve(
          tokenInContract,
          chain.permit2Address,
          MAX_UINT256,
          balance,
          walletAddress,
        )
        if (txHash) yield log('success', `Approved ${tokenIn.symbol} → Permit2`, txHash)

        // MAX_UINT160 is the "infinite" flag — Uniswap Permit2 won't decrement it
        const [currentAmount]: [bigint] = await withRetry(() =>
          permit2!.allowance(walletAddress, tokenIn.address, chain.universalRouter),
        )
        if (currentAmount < MAX_UINT160 / 2n) {
          yield log('pending', `Setting Permit2 allowance: ${tokenIn.symbol} → Router…`)
          const tx = await permit2!.approve(
            tokenIn.address,
            chain.universalRouter,
            MAX_UINT160,
            MAX_UINT48,
          )
          await tx.wait()
          yield log('success', `Permit2 allowance set: ${tokenIn.symbol} → Router`, tx.hash)
        }
      }
    } catch (err) {
      yield log('error', `Round ${i + 1}: Approval thất bại – ${errMsg(err)}`)
      continue
    }

    try {
      // 0.5% slippage
      const amountOutMin = (balance * (10000n - SLIPPAGE_BPS)) / 10000n
      const deadline = BigInt(Math.floor(Date.now() / 1000) + 1200) // 20 min

      // Encode single-hop CL/V3 path: tokenIn | fee (3 bytes) | tokenOut
      const path = encodePath(tokenIn.address, chain.poolFee, tokenOut.address)

      // ABI-encode V3_SWAP_EXACT_IN input
      // Aerodrome router: 6 params (address, uint256, uint256, bytes, bool payerIsUser, bool isUni)
      // Uniswap router:   5 params (address, uint256, uint256, bytes, bool payerIsUser)
      const swapInput = chain.isAerodrome
        ? ethers.AbiCoder.defaultAbiCoder().encode(
            ['address', 'uint256', 'uint256', 'bytes', 'bool', 'bool'],
            [
              walletAddress, // recipient
              balance, // amountIn
              amountOutMin,
              path,
              true, // payerIsUser
              false, // isUni = false → use Velodrome CL factory for pool computation
            ],
          )
        : ethers.AbiCoder.defaultAbiCoder().encode(
            ['address', 'uint256', 'uint256', 'bytes', 'bool'],
            [
              walletAddress, // recipient
              balance, // amountIn
              amountOutMin,
              path,
              true, // payerIsUser
            ],
          )

      const commands = ethers.hexlify(new Uint8Array([V3_SWAP_EXACT_IN]))

      yield log('pending', `Round ${i + 1}: Đang gửi tx…`)

      const tx = await router.execute(commands, [swapInput], deadline)

      yield log('pending', `Round ${i + 1}: Tx submitted → ${tx.hash}`, tx.hash)

      const receipt = await tx.wait()
      const txHash: string = receipt?.hash ?? tx.hash

      yield log(
        'success',
        `Round ${i + 1}: Swap ${balanceFormatted} ${tokenIn.symbol} → ${tokenOut.symbol} ✓`,
        txHash,
      )
    } catch (err) {
      yield log('error', `Round ${i + 1}: Swap thất bại – ${errMsg(err)}`)
    }

    // Wait for tokenOut balance to arrive before next round
    if (i < iterations - 1) {
      const tokenOutContract = isAtoB ? tokenBContract : tokenAContract
      const deadline = Date.now() + POLL_TIMEOUT_MS
      while (Date.now() < deadline) {
        await sleep(POLL_INTERVAL_MS)
        try {
          const outBal: bigint = await tokenOutContract.balanceOf(walletAddress)
          if (outBal > 0n) break
        } catch {
          // ignore RPC hiccup, keep polling
        }
      }
    }
  }

  yield log('success', `Hoàn thành ${iterations} round.`)
}

// ─── Utilities ────────────────────────────────────────────────────────────────

function log(type: LogType, message: string, txHash?: string): SwapLog {
  return { type, message, txHash, timestamp: Date.now() }
}

function errMsg(err: unknown): string {
  if (err instanceof Error) {
    return err.message.split('\n')[0].slice(0, 200)
  }
  return String(err).slice(0, 200)
}
