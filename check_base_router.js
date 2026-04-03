const https = require('https')
function fetch(url) {
  return new Promise((res, rej) => {
    https.get(url, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => res(d)) }).on('error', rej)
  })
}
async function main() {
  const CONTRACT = '0xCcC88a9d1B4ED6b0EABA998850414b24f1c315bE'

  // 1. Check contract info on Base blockscout
  const info = JSON.parse(await fetch('https://base.blockscout.com/api/v2/smart-contracts/' + CONTRACT))
  console.log('Contract name:', info.name)
  console.log('Compiler:', info.compiler_version)
  console.log('Verified:', info.is_verified)
  console.log()

  // 2. Check recent txs to see patterns
  const txs = JSON.parse(await fetch('https://base.blockscout.com/api/v2/addresses/' + CONTRACT + '/transactions?filter=to'))
  for (const t of (txs.items || []).slice(0, 5)) {
    console.log(t.hash.slice(0, 20) + '... | method:', t.method, '| result:', t.result)
  }
  console.log()

  // 3. Also test the internal call structure of 0xedbc...
  // The calls param had: USDC, false, 0, approve(0x7c137a37742437d...)
  // Decode the full address being approved to
  const { ethers } = require('ethers')
  const callsHex = '0x095ea7b30000000000000000000000007c137a37742437d'
  // This is truncated — get full from the tx
  const txFull = JSON.parse(await fetch('https://base.blockscout.com/api/v2/transactions/0xedbc0fe30c7f9bfdd1b91018f8c23cfe6d54667a73a9c901f5f8c4a051de53f8'))
  if (txFull.decoded_input?.parameters) {
    const callsParam = txFull.decoded_input.parameters.find(p => p.name === 'calls')
    if (callsParam) {
      console.log('calls param full value:', JSON.stringify(callsParam.value, null, 2).slice(0, 1000))
    }
  }
  console.log('\nraw input (first 500):', (txFull.raw_input || '').slice(0, 500))
}
main().catch(console.error)
