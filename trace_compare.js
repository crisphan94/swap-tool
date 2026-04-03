const https = require('https')

function fetch(url) {
  return new Promise((resolve, reject) => {
    https.get(url, (res) => {
      let data = ''
      res.on('data', (chunk) => data += chunk)
      res.on('end', () => resolve(data))
    }).on('error', reject)
  })
}

async function main() {
  // 1. Get full raw trace of our reverted tx
  const trace = await fetch('https://explorer.inkonchain.com/api/v2/transactions/0x7735ef9ecff16d17e6419596362ac942a6eb633093bf62c1127aabc9deb9158b/raw-trace')
  const parsed = JSON.parse(trace)
  
  // Pretty print with focus on 'to' addresses and errors
  function printTrace(call, depth = 0) {
    const prefix = '  '.repeat(depth)
    const selector = call.input?.slice(0, 10) || ''
    const gasUsed = parseInt(call.gasUsed, 16)
    console.log(`${prefix}${call.type || 'CALL'}: ${call.from?.slice(0,10)}... → ${call.to?.slice(0,42)} | sel=${selector} | gas=${gasUsed} | err=${call.error || 'none'}`)
    if (call.output && call.output !== '0x') {
      console.log(`${prefix}  output: ${call.output.slice(0, 100)}`)
    }
    if (call.calls) {
      for (const sub of call.calls) {
        printTrace(sub, depth + 1)
      }
    }
  }
  
  printTrace(parsed)

  // 2. Also decode a successful tx raw trace for comparison
  console.log('\n=== SUCCESSFUL TX TRACE (0x2c40deef - USDC→USDT0 from 0x907f3e5) ===')
  const trace2 = await fetch('https://explorer.inkonchain.com/api/v2/transactions/0x2c40deef6d80a14f8bd3e40b7eada2e1e6012fadf4e6b61e2e2e94e5820d4a27/raw-trace')
  const parsed2 = JSON.parse(trace2)
  printTrace(parsed2)
}

main().catch(console.error)
