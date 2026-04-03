const https = require('https')

function fetch(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, (res) => {
      let data = ''
      res.on('data', (chunk) => data += chunk)
      res.on('end', () => resolve(data))
    })
    req.on('error', reject)
  })
}

async function main() {
  const resp = await fetch('https://explorer.inkonchain.com/api/v2/smart-contracts/0xdC3dF64448fA5D6F005cd3f0f3Fce7Afe7682b0E')
  const data = JSON.parse(resp)

  // List all source files
  const files = data.additional_sources || []
  console.log('Main file:', data.file_path)
  console.log('Additional files:', files.length)

  // Find V3SwapRouter and Commands
  const targets = ['V3SwapRouter', 'Commands', 'Dispatcher', 'Constants', 'RouterImmutables']
  for (const f of [...files, { file_path: data.file_path, source_code: data.source_code }]) {
    for (const t of targets) {
      if (f.file_path?.includes(t)) {
        console.log(`\n========== ${f.file_path} ==========`)
        console.log(f.source_code?.slice(0, 3000))
        console.log('... (truncated)')
      }
    }
  }
}

main().catch(console.error)
