const { ethers } = require('ethers')
const https = require('https')

function fetch(url) {
  return new Promise((resolve, reject) => {
    https.get(url, (res) => {
      let data = ''
      res.on('data', (chunk) => data += chunk)
      res.on('end', () => resolve(JSON.parse(data)))
    }).on('error', reject)
  })
}

async function main() {
  // Decode simple 0x00-only transactions
  const hashes = [
    '0xdcbc74be714287dd68e92bda3933a117376c8a52f6df06facd1d76cb26621f4f',
    '0x3d1429d99d994a1d903c06b795145e8de8166a29f5b2a6e1bc9f2e7c95c98e09',
    '0x73ecd51a',  // partial - need to get full
    '0x160a1ef3',
  ]

  // Get full hashes from the list
  const listResp = await fetch('https://explorer.inkonchain.com/api/v2/addresses/0xdC3dF64448fA5D6F005cd3f0f3Fce7Afe7682b0E/transactions?filter=to')
  const items = listResp.items || []

  for (const t of items) {
    const inp = t.raw_input
    if (!inp || inp.length < 10) continue

    try {
      const dec = ethers.AbiCoder.defaultAbiCoder().decode(
        ['bytes', 'bytes[]', 'uint256'],
        '0x' + inp.slice(10)
      )
      const cmdBytes = Array.from(ethers.getBytes(dec[0]))

      // Only look at single-command 0x00 txs
      if (cmdBytes.length === 1 && cmdBytes[0] === 0x00) {
        console.log('\n=== TX:', t.hash.slice(0, 18) + '... ===')
        console.log('From:', t.from?.hash)

        const d = ethers.AbiCoder.defaultAbiCoder().decode(
          ['address', 'uint256', 'uint256', 'bytes', 'bool'],
          dec[1][0]
        )
        console.log('recipient:', d[0])
        console.log('amountIn:', d[1].toString())
        console.log('amountOutMin:', d[2].toString())
        console.log('payerIsUser:', d[4])

        // Decode path
        const pathBytes = ethers.getBytes(d[3])
        if (pathBytes.length >= 43) {
          const tokenIn = '0x' + Array.from(pathBytes.slice(0, 20)).map(b => b.toString(16).padStart(2, '0')).join('')
          const fee = (pathBytes[20] << 16) | (pathBytes[21] << 8) | pathBytes[22]
          const tokenOut = '0x' + Array.from(pathBytes.slice(23, 43)).map(b => b.toString(16).padStart(2, '0')).join('')
          console.log('tokenIn:', tokenIn)
          console.log('fee:', fee)
          console.log('tokenOut:', tokenOut)
        }
      }
    } catch (e) {
      // skip
    }
  }
}

main().catch(console.error)
