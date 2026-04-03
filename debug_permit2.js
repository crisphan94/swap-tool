const { ethers } = require('ethers')
const fs = require('fs')
// Read .env.local manually
const envFile = fs.readFileSync('.env.local', 'utf8')
for (const line of envFile.split('\n')) {
  const m = line.match(/^([^#=]+)=(.*)$/)
  if (m) process.env[m[1].trim()] = m[2].trim()
}

const INK_RPC = 'https://rpc-gel.inkonchain.com'
const ROUTER = '0xdC3dF64448fA5D6F005cd3f0f3Fce7Afe7682b0E'
const PERMIT2 = '0x5588d72a123472067a644756a3eef50034b9f16b'
const USDC = '0x2D270e6886d130D724215A266106e6832161EAEd'
const USDT0 = '0x0200C29006150606B650577BBE7B6248F58470c1'

async function main() {
  const provider = new ethers.JsonRpcProvider(INK_RPC)
  const wallet = new ethers.Wallet(process.env.PRIVATE_KEY, provider)
  console.log('Wallet:', wallet.address)

  // 1. Check what functions the Permit2 contract has
  const code = await provider.getCode(PERMIT2)
  console.log('\nPermit2 code length:', code.length)

  // 2. Try calling allowance with raw call to see what happens
  const allowanceSel = ethers.id('allowance(address,address,address)').slice(0, 10)
  console.log('\nallowance selector:', allowanceSel)
  try {
    const result = await provider.call({
      to: PERMIT2,
      data: allowanceSel + ethers.AbiCoder.defaultAbiCoder().encode(
        ['address', 'address', 'address'],
        [wallet.address, USDC, ROUTER]
      ).slice(2)
    })
    console.log('allowance result:', result)
  } catch (e) {
    console.log('allowance call error:', e.message?.slice(0, 200))
  }

  // 3. Try the Permit2 "approve" - check if selector exists
  const approveSel = ethers.id('approve(address,address,uint160,uint48)').slice(0, 10)
  console.log('\napprove selector:', approveSel)

  // 4. Check USDC allowance: user → Permit2
  const erc20 = new ethers.Contract(USDC, [
    'function allowance(address,address) view returns (uint256)',
    'function balanceOf(address) view returns (uint256)',
  ], provider)
  const allowPermit2 = await erc20.allowance(wallet.address, PERMIT2)
  const allowRouter = await erc20.allowance(wallet.address, ROUTER)
  const balance = await erc20.balanceOf(wallet.address)
  console.log('\nUSDC balance:', ethers.formatUnits(balance, 6))
  console.log('USDC allowance → Permit2:', ethers.formatUnits(allowPermit2, 6))
  console.log('USDC allowance → Router:', ethers.formatUnits(allowRouter, 6))

  // 5. Check if Velodrome Permit2 might use a different allowance signature
  // Try: allowance(address,address) — simpler form
  const allowance2Sel = ethers.id('allowance(address,address)').slice(0, 10)
  console.log('\nTrying allowance(address,address) selector:', allowance2Sel)
  try {
    const result = await provider.call({
      to: PERMIT2,
      data: allowance2Sel + ethers.AbiCoder.defaultAbiCoder().encode(
        ['address', 'address'],
        [wallet.address, USDC]
      ).slice(2)
    })
    console.log('allowance(a,a) result:', result)
  } catch (e) {
    console.log('allowance(a,a) error:', e.message?.slice(0, 200))
  }

  // 6. Try nonces(address,address,address) to verify it's a permit2-like contract
  const noncesSel = ethers.id('nonces(address,address,address)').slice(0, 10)
  try {
    const result = await provider.call({
      to: PERMIT2,
      data: noncesSel + ethers.AbiCoder.defaultAbiCoder().encode(
        ['address', 'address', 'address'],
        [wallet.address, USDC, ROUTER]
      ).slice(2)
    })
    console.log('\nnonces result:', result)
  } catch (e) {
    console.log('nonces error:', e.message?.slice(0, 200))
  }

  // 7. Check common function selectors against the bytecode
  const sigs = [
    'transferFrom(address,address,uint160,address)',     // Permit2 transferFrom
    'permit(address,((address,uint160,uint48,uint48),address,uint256),bytes)', // permit single
    'approve(address,address,uint160,uint48)',
    'lockdown((address,address)[])',
    'invalidateNonces(address,address,uint48)',
  ]
  console.log('\nChecking function selectors in bytecode:')
  for (const sig of sigs) {
    const sel = ethers.id(sig).slice(2, 10) // 4 bytes without 0x
    const found = code.includes(sel)
    console.log(`  ${sig.slice(0, 50).padEnd(50)} | ${sel} | ${found ? '✓ FOUND' : '✗ not found'}`)
  }

  // 8. If USDC balance > 0, try estimate gas for approve → permit2.approve → swap
  if (balance > 0n) {
    console.log('\n--- Simulating swap flow ---')
    
    // Step A: approve USDC → Permit2 (if needed)
    if (allowPermit2 < balance) {
      console.log('Need to approve USDC → Permit2')
    } else {
      console.log('USDC → Permit2 allowance OK')
    }

    // Step B: permit2.approve USDC → Router
    // Try to estimate gas for this call
    try {
      const permit2Contract = new ethers.Contract(PERMIT2, [
        'function approve(address token, address spender, uint160 amount, uint48 expiration) external',
      ], wallet)
      
      const MAX_UINT160 = BigInt('0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF')
      const MAX_UINT48 = 281474976710655n
      
      const gasEstimate = await permit2Contract.approve.estimateGas(USDC, ROUTER, MAX_UINT160, MAX_UINT48)
      console.log('permit2.approve estimateGas OK:', gasEstimate.toString())
    } catch (e) {
      console.log('permit2.approve estimateGas FAILED:', e.message?.slice(0, 300))
    }

    // Step C: Try to estimate the actual swap
    // Build calldata manually
    const tokenInHex = USDC.replace(/^0x/i, '').toLowerCase().padStart(40, '0')
    const feeHex = (1).toString(16).padStart(6, '0')  // tickSpacing = 1
    const tokenOutHex = USDT0.replace(/^0x/i, '').toLowerCase().padStart(40, '0')
    const path = '0x' + tokenInHex + feeHex + tokenOutHex
    
    const amountOutMin = (balance * 9950n) / 10000n
    const deadline = BigInt(Math.floor(Date.now() / 1000) + 1200)

    const swapInput = ethers.AbiCoder.defaultAbiCoder().encode(
      ['address', 'uint256', 'uint256', 'bytes', 'bool'],
      [wallet.address, balance, amountOutMin, path, true]
    )
    const commands = '0x00'

    try {
      const routerContract = new ethers.Contract(ROUTER, [
        'function execute(bytes commands, bytes[] inputs, uint256 deadline) external payable',
      ], wallet)
      
      // First: make sure permit2 allowance is set
      const permit2Contract = new ethers.Contract(PERMIT2, [
        'function approve(address token, address spender, uint160 amount, uint48 expiration) external',
      ], wallet)
      const MAX_UINT160 = BigInt('0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF')
      const MAX_UINT48 = 281474976710655n
      
      console.log('Sending permit2.approve tx for USDC → Router...')
      const approveTx = await permit2Contract.approve(USDC, ROUTER, MAX_UINT160, MAX_UINT48)
      const approveReceipt = await approveTx.wait()
      console.log('permit2.approve tx hash:', approveReceipt?.hash ?? approveTx.hash)
      
      // Now try swap estimate
      const gasEstimate = await routerContract.execute.estimateGas(commands, [swapInput], deadline)
      console.log('router.execute estimateGas OK:', gasEstimate.toString())
    } catch (e) {
      console.log('swap flow FAILED:', e.message?.slice(0, 500))
    }
  }
}

main().catch(console.error)
