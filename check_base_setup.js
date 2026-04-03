const https = require('https')
const { ethers } = require('ethers')

function fetch(url) {
  return new Promise((res, rej) => {
    https.get(url, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => res(d)) }).on('error', rej)
  })
}

async function main() {
  // 1. Identify the inner swap contract
  const INNER = '0x7C137a37742437d2212B7bd873ed135b5C4c61da'
  const inner = JSON.parse(await fetch('https://base.blockscout.com/api/v2/smart-contracts/' + INNER))
  console.log('Inner contract name:', inner.name)
  console.log('Verified:', inner.is_verified)
  console.log()

  // 2. Test Base RPC options
  const rpcs = [
    'https://mainnet.base.org',
    'https://base.llamarpc.com',
    'https://1rpc.io/base',
    'https://base-mainnet.public.blastapi.io',
  ]

  const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
  const TEST_ADDR = '0x489522a4a8ecc94E3421A8605fBB57CfDED6A52f'
  const balanceOfData = '0x70a08231000000000000000000000000' + TEST_ADDR.toLowerCase().slice(2)

  for (const rpc of rpcs) {
    const start = Date.now()
    try {
      const provider = new ethers.JsonRpcProvider(rpc)
      const bal = await Promise.race([
        provider.call({ to: USDC, data: balanceOfData }),
        new Promise((_, r) => setTimeout(() => r(new Error('timeout')), 5000))
      ])
      console.log(rpc.padEnd(50), `OK ${Date.now() - start}ms bal=${bal}`)
    } catch (e) {
      console.log(rpc.padEnd(50), `FAIL ${Date.now() - start}ms: ${e.message?.slice(0, 60)}`)
    }
  }

  // 3. Check if Uniswap router on Base has USDC/USDT pool
  console.log('\n--- Checking Uniswap V3 USDC/USDT pool on Base ---')
  const provider = new ethers.JsonRpcProvider('https://base.llamarpc.com')
  // Uniswap V3 factory on Base
  const factory = '0x33128a8fC17869897dcE68Ed026d694621f6FDfD'
  const factoryAbi = ['function getPool(address, address, uint24) view returns (address)']
  const factoryContract = new ethers.Contract(factory, factoryAbi, provider)
  const USDT = '0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2'

  for (const fee of [100, 500, 3000]) {
    try {
      const pool = await factoryContract.getPool(USDC, USDT, fee)
      const hasLiq = pool !== '0x0000000000000000000000000000000000000000'
      if (hasLiq) {
        // check liquidity
        const poolAbi = ['function liquidity() view returns (uint128)']
        const poolContract = new ethers.Contract(pool, poolAbi, provider)
        const liq = await poolContract.liquidity()
        console.log(`Fee ${fee}: pool=${pool} liquidity=${liq}`)
      } else {
        console.log(`Fee ${fee}: no pool`)
      }
    } catch (e) {
      console.log(`Fee ${fee}: error - ${e.message?.slice(0, 60)}`)
    }
  }
}
main().catch(console.error)
