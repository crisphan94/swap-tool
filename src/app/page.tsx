'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import type { ChainKey } from '@/lib/config'
import type { SwapLog } from '@/lib/swapService'

// ─── Types ────────────────────────────────────────────────────────────────────

interface WalletInfo {
  address: string
  balanceA: string
  balanceB: string
  symbolA: string
  symbolB: string
}

type Status = 'idle' | 'running' | 'done' | 'error'

// ─── Chain meta ───────────────────────────────────────────────────────────────

const CHAIN_META: Record<
  ChainKey,
  { label: string; color: string; bg: string; border: string; explorer: string }
> = {
  ink: {
    label: 'Inkonchain',
    color: '#6C5CE7',
    bg: 'rgba(108, 92, 231, 0.12)',
    border: 'rgba(108, 92, 231, 0.4)',
    explorer: 'https://explorer.inkonchain.com/tx/',
  },
  base: {
    label: 'Base',
    color: '#0052FF',
    bg: 'rgba(0, 82, 255, 0.12)',
    border: 'rgba(0, 82, 255, 0.4)',
    explorer: 'https://basescan.org/tx/',
  },
}

// ─── Log entry component ──────────────────────────────────────────────────────

function LogEntry({
  entry,
  explorerBase,
}: {
  entry: SwapLog & { id: number }
  explorerBase: string
}) {
  const colors: Record<string, string> = {
    info: 'text-gray-300',
    success: 'text-green-400',
    error: 'text-red-400',
    pending: 'text-yellow-400',
    done: 'text-gray-500',
  }
  const icons: Record<string, string> = {
    info: 'ℹ',
    success: '✓',
    error: '✗',
    pending: '⟳',
    done: '◼',
  }

  const timeStr = new Date(entry.timestamp).toLocaleTimeString()

  return (
    <div
      className={`flex gap-2 text-sm font-mono leading-relaxed ${colors[entry.type] ?? 'text-gray-400'}`}
    >
      <span className='opacity-50 shrink-0 w-20'>{timeStr}</span>
      <span className='shrink-0'>{icons[entry.type] ?? '·'}</span>
      <span className='break-all'>
        {entry.message}
        {entry.txHash && (
          <a
            href={`${explorerBase}${entry.txHash}`}
            target='_blank'
            rel='noopener noreferrer'
            className='ml-2 underline opacity-60 hover:opacity-100'
            title='View on explorer'
          >
            ↗
          </a>
        )}
      </span>
    </div>
  )
}

// ─── Balance card ─────────────────────────────────────────────────────────────

function BalanceCard({
  symbol,
  balance,
  color,
}: {
  symbol: string
  balance: string | null
  color: string
}) {
  const formatted =
    balance === null
      ? '—'
      : parseFloat(balance).toLocaleString('en-US', { maximumFractionDigits: 4 })

  return (
    <div
      className='flex flex-col gap-1 rounded-xl px-4 py-3'
      style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.08)' }}
    >
      <span className='text-xs text-gray-500 uppercase tracking-widest'>{symbol}</span>
      <span className='text-xl font-semibold' style={{ color }}>
        {formatted}
      </span>
    </div>
  )
}

// ─── Main page ────────────────────────────────────────────────────────────────

export default function Home() {
  const [chain, setChain] = useState<ChainKey>('ink')
  const [iterations, setIterations] = useState<number>(10)
  const [status, setStatus] = useState<Status>('idle')
  const [logs, setLogs] = useState<(SwapLog & { id: number })[]>([])
  const [walletInfo, setWalletInfo] = useState<WalletInfo | null>(null)
  const [walletError, setWalletError] = useState<string | null>(null)

  const logPanelRef = useRef<HTMLDivElement>(null)
  const abortRef = useRef<AbortController | null>(null)

  const meta = CHAIN_META[chain]

  // ── Fetch wallet info ───────────────────────────────────────────────────────
  const fetchWalletInfo = useCallback(async () => {
    setWalletInfo(null)
    setWalletError(null)
    try {
      const res = await fetch(`/api/info?chain=${chain}`)
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? 'Failed to fetch wallet info')
      setWalletInfo(data as WalletInfo)
    } catch (err) {
      setWalletError(err instanceof Error ? err.message : 'Unknown error')
    }
  }, [chain])

  useEffect(() => {
    fetchWalletInfo()
  }, [fetchWalletInfo])

  // ── Auto-scroll log panel ───────────────────────────────────────────────────
  useEffect(() => {
    const el = logPanelRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [logs])

  // ── Add a log entry ─────────────────────────────────────────────────────────
  const addLog = useCallback((entry: SwapLog) => {
    setLogs((old) => [...old, { ...entry, id: old.length + 1 }])
  }, [])

  // ── Start swaps ─────────────────────────────────────────────────────────────
  const handleStart = async () => {
    if (status === 'running') return

    setLogs([])
    setStatus('running')

    const controller = new AbortController()
    abortRef.current = controller

    try {
      const res = await fetch('/api/swap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chain, iterations }),
        signal: controller.signal,
      })

      if (!res.ok || !res.body) {
        const text = await res.text()
        addLog({ type: 'error', message: `Server error: ${text}`, timestamp: Date.now() })
        setStatus('error')
        return
      }

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break

        buffer += decoder.decode(value, { stream: true })

        // Parse SSE lines
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          try {
            const payload = JSON.parse(line.slice(6)) as
              | SwapLog
              | { type: 'done'; message: string; timestamp: number }
            if (payload.type === 'done') {
              setStatus('done')
              // Refresh balances after completing
              fetchWalletInfo()
            } else {
              addLog(payload as SwapLog)
              if (payload.type === 'error') setStatus('error')
            }
          } catch {
            // malformed SSE line — ignore
          }
        }
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        addLog({
          type: 'error',
          message: `Connection error: ${(err as Error).message}`,
          timestamp: Date.now(),
        })
        setStatus('error')
      }
    }
  }

  // ── Stop swaps ──────────────────────────────────────────────────────────────
  const handleStop = () => {
    abortRef.current?.abort()
    setStatus('idle')
    addLog({ type: 'info', message: 'Stopped by user.', timestamp: Date.now() })
  }

  // ── Iteration quick-select ──────────────────────────────────────────────────
  const quickValues = [5, 10, 20, 50]

  const isRunning = status === 'running'

  return (
    <main className='min-h-screen flex flex-col items-center px-4 py-10'>
      {/* Header */}
      <header className='mb-10 text-center'>
        <h1 className='text-3xl font-bold tracking-tight'>On-Chain Swap Tool</h1>
        <p className='mt-2 text-sm text-gray-500'>
          Automated USDC ↔ USDT swap loop · Inkonchain &amp; Base
        </p>
      </header>

      <div className='w-full max-w-2xl flex flex-col gap-6'>
        {/* Chain selector */}
        <section
          className='rounded-2xl p-1 flex gap-1'
          style={{
            background: 'rgba(255,255,255,0.04)',
            border: '1px solid rgba(255,255,255,0.08)',
          }}
        >
          {(Object.keys(CHAIN_META) as ChainKey[]).map((key) => {
            const m = CHAIN_META[key]
            const active = chain === key
            return (
              <button
                key={key}
                onClick={() => !isRunning && setChain(key)}
                disabled={isRunning}
                className='flex-1 py-2.5 rounded-xl text-sm font-semibold transition-all duration-200 disabled:cursor-not-allowed'
                style={
                  active
                    ? { background: m.bg, border: `1px solid ${m.border}`, color: m.color }
                    : { color: '#6b7280' }
                }
              >
                {m.label}
              </button>
            )
          })}
        </section>

        {/* Wallet info card */}
        <section
          className='rounded-2xl p-5'
          style={{
            background: 'rgba(255,255,255,0.03)',
            border: '1px solid rgba(255,255,255,0.07)',
          }}
        >
          <div className='flex items-center justify-between mb-4'>
            <h2 className='text-sm font-semibold text-gray-400 uppercase tracking-widest'>
              Wallet
            </h2>
            <button
              onClick={fetchWalletInfo}
              disabled={isRunning}
              className='text-xs text-gray-500 hover:text-gray-300 transition-colors disabled:cursor-not-allowed'
            >
              ↻ Refresh
            </button>
          </div>

          {walletError ? (
            <div className='text-red-400 text-sm rounded-lg bg-red-950/30 px-4 py-3'>
              {walletError}
            </div>
          ) : walletInfo ? (
            <>
              <p className='text-xs text-gray-500 font-mono mb-4 break-all'>{walletInfo.address}</p>
              <div className='grid grid-cols-2 gap-3'>
                <BalanceCard
                  symbol={walletInfo.symbolA}
                  balance={walletInfo.balanceA}
                  color={meta.color}
                />
                <BalanceCard
                  symbol={walletInfo.symbolB}
                  balance={walletInfo.balanceB}
                  color={meta.color}
                />
              </div>
            </>
          ) : (
            <div className='text-gray-600 text-sm'>Loading…</div>
          )}
        </section>

        {/* Config card */}
        <section
          className='rounded-2xl p-5'
          style={{
            background: 'rgba(255,255,255,0.03)',
            border: '1px solid rgba(255,255,255,0.07)',
          }}
        >
          <h2 className='text-sm font-semibold text-gray-400 uppercase tracking-widest mb-4'>
            Configuration
          </h2>

          <div className='flex flex-col gap-4'>
            {/* Number of swaps */}
            <div>
              <label className='block text-sm text-gray-400 mb-2'>
                Number of swaps
                <span className='ml-2 text-gray-500 text-xs'>
                  (alternates direction each round)
                </span>
              </label>

              {/* Quick select */}
              <div className='flex gap-2 mb-3'>
                {quickValues.map((v) => (
                  <button
                    key={v}
                    onClick={() => setIterations(v)}
                    disabled={isRunning}
                    className='px-3 py-1.5 rounded-lg text-xs font-medium transition-all disabled:cursor-not-allowed'
                    style={
                      iterations === v
                        ? {
                            background: meta.bg,
                            border: `1px solid ${meta.border}`,
                            color: meta.color,
                          }
                        : { background: 'rgba(255,255,255,0.05)', color: '#9ca3af' }
                    }
                  >
                    {v}
                  </button>
                ))}
                <input
                  type='number'
                  value={iterations}
                  min={1}
                  max={100}
                  disabled={isRunning}
                  onChange={(e) => {
                    const v = Math.max(1, Math.min(100, parseInt(e.target.value) || 1))
                    setIterations(v)
                  }}
                  className='w-20 px-3 py-1.5 rounded-lg text-xs font-medium text-center bg-white/5 border border-white/10 text-gray-200 focus:outline-none disabled:cursor-not-allowed'
                  placeholder='custom'
                />
              </div>

              {/* Swap sequence preview */}
              <div className='flex items-center gap-2 flex-wrap mt-1'>
                {Array.from({ length: Math.min(iterations, 8) }).map((_, i) => {
                  const isEven = i % 2 === 0
                  return (
                    <span
                      key={i}
                      className='text-xs px-2 py-0.5 rounded-md'
                      style={{
                        background: isEven ? 'rgba(34, 197, 94, 0.1)' : 'rgba(59, 130, 246, 0.1)',
                        color: isEven ? '#4ade80' : '#60a5fa',
                        border: `1px solid ${isEven ? 'rgba(34,197,94,0.2)' : 'rgba(59,130,246,0.2)'}`,
                      }}
                    >
                      {i + 1}:{' '}
                      {isEven
                        ? chain === 'ink'
                          ? 'USDC→USDT0'
                          : 'USDC→USDT'
                        : chain === 'ink'
                          ? 'USDT0→USDC'
                          : 'USDT→USDC'}
                    </span>
                  )
                })}
                {iterations > 8 && (
                  <span className='text-xs text-gray-500'>+{iterations - 8} more…</span>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Action button */}
        <button
          onClick={isRunning ? handleStop : handleStart}
          className='w-full py-4 rounded-2xl font-bold text-base transition-all duration-200 active:scale-[0.98]'
          style={
            isRunning
              ? {
                  background: 'rgba(239, 68, 68, 0.15)',
                  border: '1px solid rgba(239,68,68,0.4)',
                  color: '#f87171',
                }
              : { background: meta.bg, border: `1px solid ${meta.border}`, color: meta.color }
          }
        >
          {isRunning ? (
            <span className='flex items-center justify-center gap-2'>
              <span className='w-2 h-2 rounded-full bg-red-400 animate-pulse-dot' />
              Stop
            </span>
          ) : (
            `Start ${iterations} Swap${iterations !== 1 ? 's' : ''} on ${meta.label}`
          )}
        </button>

        {/* Status badge */}
        {status !== 'idle' && (
          <div className='flex justify-center'>
            <span
              className='text-xs px-3 py-1 rounded-full font-medium'
              style={
                status === 'running'
                  ? { background: 'rgba(234,179,8,0.15)', color: '#facc15' }
                  : status === 'done'
                    ? { background: 'rgba(34,197,94,0.15)', color: '#4ade80' }
                    : { background: 'rgba(239,68,68,0.15)', color: '#f87171' }
              }
            >
              {status === 'running'
                ? '⟳ Running…'
                : status === 'done'
                  ? '✓ Completed'
                  : '✗ Stopped / Error'}
            </span>
          </div>
        )}

        {/* Log panel */}
        {logs.length > 0 && (
          <section
            className='rounded-2xl p-5'
            style={{ background: '#0d0d0d', border: '1px solid rgba(255,255,255,0.06)' }}
          >
            <div className='flex items-center justify-between mb-3'>
              <h2 className='text-sm font-semibold text-gray-400 uppercase tracking-widest'>
                Activity Log
              </h2>
              <button
                onClick={() => setLogs([])}
                className='text-xs text-gray-600 hover:text-gray-400 transition-colors'
              >
                Clear
              </button>
            </div>
            <div
              ref={logPanelRef}
              className='log-panel flex flex-col gap-1.5 max-h-80 overflow-y-auto'
            >
              {logs.map((entry) => (
                <LogEntry key={entry.id} entry={entry} explorerBase={meta.explorer} />
              ))}
            </div>
          </section>
        )}

        {/* Info footer */}
        <footer className='text-center text-xs text-gray-600 pb-4'>
          <p>
            Swap route:{' '}
            <span className='text-gray-500'>
              Uniswap V3 Universal Router · Permit2 · fee 0.01% · slippage 0.5%
            </span>
          </p>
          <p className='mt-1'>
            Private key is stored server-side only — never exposed to the browser.
          </p>
        </footer>
      </div>
    </main>
  )
}
