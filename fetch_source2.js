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
  const resp = await fetch('https://explorer.inkonchain.com/api/v2/smart-contracts/0xdC3dF64448fA5D6F005cd3f0f3Fce7Afe7682b0E')
  const data = JSON.parse(resp)
  const files = data.additional_sources || []

  // Print V3SwapRouter.sol in full
  for (const f of files) {
    if (f.file_path?.includes('V3SwapRouter.sol')) {
      console.log('========== V3SwapRouter.sol ==========')
      console.log(f.source_code)
    }
  }

  // Print Commands.sol
  for (const f of files) {
    if (f.file_path?.includes('Commands.sol')) {
      console.log('\n========== Commands.sol ==========')
      console.log(f.source_code)
    }
  }

  // Print Dispatcher.sol (dispatch function for command 0x00)
  for (const f of files) {
    if (f.file_path?.includes('Dispatcher.sol')) {
      console.log('\n========== Dispatcher.sol ==========')
      console.log(f.source_code)
    }
  }
}

main().catch(console.error)
