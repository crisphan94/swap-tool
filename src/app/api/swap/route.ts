import { NextRequest } from 'next/server'
import { executeSwaps } from '@/lib/swapService'
import type { ChainKey } from '@/lib/config'

// Allow long-running responses (swap loops can take several minutes)
export const maxDuration = 300 // 5 minutes

function verifySecret(req: NextRequest): boolean {
  const secret = process.env.API_SECRET
  if (!secret) {
    const host = req.headers.get('host') ?? ''
    return host.startsWith('localhost') || host.startsWith('127.0.0.1')
  }
  const auth = req.headers.get('authorization') ?? ''
  return auth === `Bearer ${secret}`
}

export async function POST(req: NextRequest) {
  if (!verifySecret(req)) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 })
  }

  let chain: ChainKey
  let iterations: number

  try {
    const body = await req.json()
    chain = body.chain as ChainKey
    iterations = Number(body.iterations)

    if (chain !== 'ink' && chain !== 'base') {
      return new Response(JSON.stringify({ error: 'Invalid chain' }), { status: 400 })
    }
    if (!Number.isInteger(iterations) || iterations < 1 || iterations > 100) {
      return new Response(JSON.stringify({ error: 'iterations must be 1–100' }), {
        status: 400,
      })
    }
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid request body' }), { status: 400 })
  }

  const encoder = new TextEncoder()

  const stream = new ReadableStream({
    async start(controller) {
      const send = (data: unknown) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`))
      }

      try {
        for await (const logEntry of executeSwaps(chain, iterations)) {
          send(logEntry)
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        send({ type: 'error', message, timestamp: Date.now() })
      } finally {
        // Signal stream end
        send({ type: 'done', message: 'stream_end', timestamp: Date.now() })
        controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
      Connection: 'keep-alive',
    },
  })
}
