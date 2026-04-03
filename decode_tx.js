const { ethers } = require('ethers')
const https = require('https')

const TX_HASH = '0x1bc6dd85b4aaea424b914277b006696b5e62f0061bbbcfe146123beae9c6a845'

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
  const tx = await fetch(`https://explorer.inkonchain.com/api/v2/transactions/${TX_HASH}`)
  const input = tx.raw_input
  console.log('Calldata length:', input.length)
  console.log('Selector:', input.slice(0, 10))

  const decoded = ethers.AbiCoder.defaultAbiCoder().decode(
    ['bytes', 'bytes[]', 'uint256'],
    '0x' + input.slice(10)
  )
  const commands = decoded[0]
  const inputs = decoded[1]
  const deadline = decoded[2]
  const cmdBytes = Array.from(ethers.getBytes(commands))

  console.log('Commands hex:', commands)
  console.log('Command bytes:', cmdBytes.map(b => '0x' + b.toString(16).padStart(2, '0')))
  console.log('Inputs count:', inputs.length)
  console.log('Deadline:', deadline.toString())

  for (let i = 0; i < inputs.length; i++) {
    const cmd = cmdBytes[i]
    console.log(`\n--- Input[${i}] for command 0x${cmd.toString(16).padStart(2, '0')} ---`)
    console.log('Raw (first 200):', inputs[i].slice(0, 200))

    // Try decoding as V3_SWAP_EXACT_IN format
    try {
      const d = ethers.AbiCoder.defaultAbiCoder().decode(
        ['address', 'uint256', 'uint256', 'bytes', 'bool'],
        inputs[i]
      )
      console.log('recipient:', d[0])
      console.log('amountIn:', d[1].toString())
      console.log('amountOutMin:', d[2].toString())
      console.log('path hex:', d[3])
      console.log('path length:', ethers.getBytes(d[3]).length, 'bytes')
      console.log('payerIsUser:', d[4])

      // Decode path: tokenIn(20) | fee(3) | tokenOut(20)
      const pathBytes = ethers.getBytes(d[3])
      if (pathBytes.length >= 43) {
        const tokenIn = '0x' + Array.from(pathBytes.slice(0, 20)).map(b => b.toString(16).padStart(2, '0')).join('')
        const fee = (pathBytes[20] << 16) | (pathBytes[21] << 8) | pathBytes[22]
        const tokenOut = '0x' + Array.from(pathBytes.slice(23, 43)).map(b => b.toString(16).padStart(2, '0')).join('')
        console.log('tokenIn:', tokenIn)
        console.log('fee (path bytes):', fee)
        console.log('tokenOut:', tokenOut)
      }
    } catch {
      console.log('(not V3_SWAP_EXACT_IN format)')
    }
  }

  // Also check a few more recent txs for their command bytes
  console.log('\n=== Checking more txs ===')
  const listResp = await fetch('https://explorer.inkonchain.com/api/v2/addresses/0xdC3dF64448fA5D6F005cd3f0f3Fce7Afe7682b0E/transactions?filter=to')
  for (const t of (listResp.items || []).slice(0, 8)) {
    const inp = t.raw_input
    if (!inp || inp.length < 10) continue
    try {
      const dec = ethers.AbiCoder.defaultAbiCoder().decode(
        ['bytes', 'bytes[]', 'uint256'],
        '0x' + inp.slice(10)
      )
      const cmds = Array.from(ethers.getBytes(dec[0])).map(b => '0x' + b.toString(16).padStart(2, '0'))
      console.log(t.hash.slice(0, 10) + '...', '| commands:', cmds.join(', '), '| result:', t.result)
    } catch {
      console.log(t.hash.slice(0, 10) + '...', '| (decode failed)')
    }
  }
}

main().catch(console.error)
