import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'On-Chain Swap Tool',
  description: 'Automated USDC ↔ USDT swap tool for Inkonchain & Base',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang='en'>
      <body>{children}</body>
    </html>
  )
}
