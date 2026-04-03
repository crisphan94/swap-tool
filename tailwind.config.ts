import type { Config } from 'tailwindcss'

const config: Config = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        ink: {
          primary: '#6C5CE7',
          secondary: '#a29bfe',
        },
        base: {
          primary: '#0052FF',
          secondary: '#4d82ff',
        },
      },
    },
  },
  plugins: [],
}
export default config
