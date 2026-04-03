const { ethers } = require('ethers')
const fs = require('fs')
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

  // Check balances
  const usdc = new ethers.Contract(USDC, [
    'function balanceOf(address) view returns (uint256)',
    'function allowance(address,address) view returns (uint256)',
  ], provider)
  const balance = await usdc.balanceOf(wallet.address)
  console.log('USDC balance:', ethers.formatUnits(balance, 6))

  // Check allowances
  const allowPermit2 = await usdc.allowance(wallet.address, PERMIT2)
  const allowRouter = await usdc.allowance(wallet.address, ROUTER)
  console.log('USDC → Permit2 allowance:', allowPermit2 > 0n ? 'OK' : 'ZERO')
  console.log('USDC → Router allowance:', allowRouter > 0n ? 'OK' : 'ZERO')

  // Build swap calldata  
  const tokenInHex = USDC.replace(/^0x/i, '').toLowerCase().padStart(40, '0')
  const feeHex = (1).toString(16).padStart(6, '0')
  const tokenOutHex = USDT0.replace(/^0x/i, '').toLowerCase().padStart(40, '0')
  const path = '0x' + tokenInHex + feeHex + tokenOutHex

  const amountIn = balance
  const amountOutMin = (balance * 9950n) / 10000n
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 1200)

  const swapInput = ethers.AbiCoder.defaultAbiCoder().encode(
    ['address', 'uint256', 'uint256', 'bytes', 'bool'],
    [wallet.address, amountIn, amountOutMin, path, true]
  )
  const commands = '0x00'
  
  const routerIface = new ethers.Interface([
    'function execute(bytes commands, bytes[] inputs, uint256 deadline) external payable',
  ])
  const calldata = routerIface.encodeFunctionData('execute', [commands, [swapInput], deadline])

  console.log('\n--- Attempt 1: eth_call (staticCall) ---')
  try {
    const result = await provider.call({
      to: ROUTER,
      from: wallet.address,
      data: calldata,
      gasLimit: 500000,
    })
    console.log('eth_call result:', result)
  } catch (e) {
    console.log('eth_call error:', e.message?.slice(0, 500))
    if (e.data) console.log('revert data:', e.data)
  }

  console.log('\n--- Attempt 2: Try with gasLimit set (skip estimation) ---')
  try {
    const router = new ethers.Contract(ROUTER, [
      'function execute(bytes commands, bytes[] inputs, uint256 deadline) external payable',
    ], wallet)
    
    const tx = await router.execute(commands, [swapInput], deadline, { gasLimit: 500000 })
    console.log('TX sent:', tx.hash)
    const receipt = await tx.wait()
    console.log('TX status:', receipt.status === 1 ? 'SUCCESS' : 'REVERTED')
    console.log('Gas used:', receipt.gasUsed.toString())
  } catch (e) {
    console.log('Send error:', e.message?.slice(0, 500))
    if (e.receipt) {
      console.log('TX hash:', e.receipt.hash)
      console.log('TX status:', e.receipt.status)
    }
  }
}

main().catch(console.error)
