import { NextRequest, NextResponse } from 'next/server'
import { getWalletInfo } from '@/lib/swapService'
import type { ChainKey } from '@/lib/config'

function verifySecret(req: NextRequest): boolean {
  const secret = process.env.API_SECRET
  // Nếu API_SECRET chưa cấu hình thì chỉ cho phép từ localhost
  if (!secret) {
    const host = req.headers.get('host') ?? ''
    return host.startsWith('localhost') || host.startsWith('127.0.0.1')
  }
  const auth = req.headers.get('authorization') ?? ''
  return auth === `Bearer ${secret}`
}

export async function GET(req: NextRequest) {
  if (!verifySecret(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const chain = req.nextUrl.searchParams.get('chain') as ChainKey | null

  if (!chain || (chain !== 'ink' && chain !== 'base')) {
    return NextResponse.json({ error: "Invalid chain. Use 'ink' or 'base'." }, { status: 400 })
  }

  try {
    const info = await getWalletInfo(chain)
    return NextResponse.json(info)
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
