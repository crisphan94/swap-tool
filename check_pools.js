const https = require('https')
const { ethers } = require('ethers')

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
  const provider = new ethers.JsonRpcProvider('https://rpc-gel.inkonchain.com')

  // 1. Check if 0x582cbe0e has code
  const poolAddr = '0x582cbe0ee2eb0f7109ad65e9380c167497498094'
  const code = await provider.getCode(poolAddr)
  console.log('Pool 0x582cbe0e code length:', code.length)
  console.log('Pool 0x582cbe0e has code:', code !== '0x')

  // 2. Check real pool 0x62C926
  const realPool = '0x62C92624B8583156FC9345A7a0ED8a1F6A9Ad848'
  const code2 = await provider.getCode(realPool)
  console.log('Pool 0x62C926 code length:', code2.length)
  console.log('Pool 0x62C926 has code:', code2 !== '0x')

  // 3. Get successful USDC→USDT0 swaps from 0x907f3e5
  const txList = await fetch('https://explorer.inkonchain.com/api/v2/addresses/0xdC3dF64448fA5D6F005cd3f0f3Fce7Afe7682b0E/transactions?filter=to')
  const items = JSON.parse(txList).items || []

  // Find the tx from 0x907f3e5
  for (const t of items) {
    if (t.from?.hash?.toLowerCase().includes('907f3e5')) {
      console.log('\nFound tx from 0x907f3e5:', t.hash)
      // Get raw trace
      const trace = await fetch(`https://explorer.inkonchain.com/api/v2/transactions/${t.hash}/raw-trace`)
      const parsed = JSON.parse(trace)
      
      function printTrace(call, depth = 0) {
        const prefix = '  '.repeat(depth)
        const selector = call.input?.slice(0, 10) || ''
        const gasUsed = parseInt(call.gasUsed || '0', 16)
        console.log(`${prefix}${call.type}: ${call.from?.slice(0,10)}→${call.to} | sel=${selector} | gas=${gasUsed} | err=${call.error || 'ok'}`)
        if (call.calls) {
          for (const sub of call.calls) {
            printTrace(sub, depth + 1)
          }
        }
      }
      printTrace(parsed)
      break
    }
  }

  // 4. Check pool methods on 0x582cbe0e
  if (code !== '0x') {
    console.log('\n--- Checking pool 0x582cbe0e ---')
    const pool = new ethers.Contract(poolAddr, [
      'function token0() view returns (address)',
      'function token1() view returns (address)',
      'function tickSpacing() view returns (int24)',
      'function fee() view returns (uint24)',
    ], provider)
    try {
      const [t0, t1, ts] = await Promise.all([pool.token0(), pool.token1(), pool.tickSpacing()])
      console.log('token0:', t0)
      console.log('token1:', t1)
      console.log('tickSpacing:', ts)
    } catch (e) {
      console.log('Not a CLPool:', e.message?.slice(0, 100))
    }
  }

  // 5. Check pool 0x62C926 details
  console.log('\n--- Checking pool 0x62C926 ---')
  const pool2 = new ethers.Contract(realPool, [
    'function token0() view returns (address)',
    'function token1() view returns (address)',
    'function tickSpacing() view returns (int24)',
    'function fee() view returns (uint24)',
  ], provider)
  try {
    const [t0, t1, ts, fee] = await Promise.all([pool2.token0(), pool2.token1(), pool2.tickSpacing(), pool2.fee()])
    console.log('token0:', t0)
    console.log('token1:', t1)
    console.log('tickSpacing:', ts.toString())
    console.log('fee:', fee.toString())
  } catch (e) {
    console.log('Error:', e.message?.slice(0, 100))
  }
}

main().catch(console.error)
