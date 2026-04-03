const https = require('https')
function fetch(url) {
  return new Promise((res, rej) => {
    https.get(url, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => res(d)) }).on('error', rej)
  })
}
async function main() {
  const hashes = [
    '0xb98d10d515c328f15b388c537ab1e25330939017e3728578e8925e53416656f0',
    '0xedbc0fe30c7f9bfdd1b91018f8c23cfe6d54667a73a9c901f5f8c4a051de53f8',
    '0x15a092980376257ef3914207374667940fb0ad63f4c79ea661d17efabea67868',
    '0x876cc6cb60f53d1a6405e5351562023649b3d34646976d2919479fb9ea9b3f8c',
  ]
  for (const h of hashes) {
    const d = JSON.parse(await fetch('https://base.blockscout.com/api/v2/transactions/' + h))
    console.log(h.slice(0, 18) + '...')
    console.log('  to:', d.to?.hash)
    console.log('  method:', d.method, '| sel:', (d.raw_input || '').slice(0, 10))
    console.log('  result:', d.result)
    if (d.decoded_input?.parameters) {
      for (const p of d.decoded_input.parameters) {
        console.log('  ' + p.name + ' (' + p.type + '):', String(p.value).slice(0, 100))
      }
    }
    console.log()
  }
}
main().catch(console.error)
