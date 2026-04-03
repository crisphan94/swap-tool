// Permit2 chuẩn Uniswap — dùng cho Base
export const PERMIT2_ADDRESS = '0x000000000022D473030F116dDEE9F6B43aC78BA3'

// Permit2 riêng của Aerodrome/Velodrome — dùng cho Inkonchain
export const VELODROME_PERMIT2_ADDRESS = '0x5588d72a123472067a644756a3eef50034b9f16b'

export const CHAINS = {
  ink: {
    id: 57073,
    name: 'Inkonchain',
    rpcUrl: 'https://rpc-gel.inkonchain.com',
    // Aerodrome Universal Router — approve thẳng ERC-20 vào router, không qua Permit2
    universalRouter: '0xdC3dF64448fA5D6F005cd3f0f3Fce7Afe7682b0E',
    explorer: 'https://explorer.inkonchain.com',
    tokens: {
      tokenA: {
        address: '0x2D270e6886d130D724215A266106e6832161EAEd',
        symbol: 'USDC',
        decimals: 6,
      },
      tokenB: {
        address: '0x0200C29006150606B650577BBE7B6248F58470c1',
        symbol: 'USDT0',
        decimals: 6,
      },
    },
    // Aerodrome CL: path encoding dùng tickSpacing (= 1), KHÔNG phải fee (200)
    poolFee: 1,
    // Aerodrome Router: swap input cần thêm param isUni=false
    isAerodrome: true,
    // payOrPermit2Transfer thử direct transferFrom trước — chỉ cần approve thẳng vào router
    usePermit2: false,
    permit2Address: '0x5588d72a123472067a644756a3eef50034b9f16b',
  },
  base: {
    id: 8453,
    name: 'Base',
    rpcUrl: 'https://mainnet.base.org',
    // Uniswap Universal Router v2 — dùng Permit2
    universalRouter: '0x3fC91A3afd70395Cd496C647d5a6CC9D4B2b7FAD',
    explorer: 'https://basescan.org',
    tokens: {
      tokenA: {
        address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
        symbol: 'USDC',
        decimals: 6,
      },
      tokenB: {
        address: '0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2',
        symbol: 'USDT',
        decimals: 6,
      },
    },
    poolFee: 100,
    isAerodrome: false,
    usePermit2: true,
    permit2Address: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
  },
} as const

export type ChainKey = keyof typeof CHAINS
export type ChainConfig = (typeof CHAINS)[ChainKey]
