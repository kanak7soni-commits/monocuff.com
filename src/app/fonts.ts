import { Baskervville, Schibsted_Grotesk } from 'next/font/google'

// House voice: headings, product names, editorial text. It has no rupee sign, so amounts never use it.
export const houseFont = Baskervville({
  subsets: ['latin'],
  weight: 'variable',
  style: ['normal', 'italic'],
  display: 'swap',
  variable: '--font-house',
  fallback: ['Georgia', 'Times New Roman', 'serif'],
})

// Shop voice: interface, body text below 20 px and every price (it carries ₹, U+20B9).
export const shopFont = Schibsted_Grotesk({
  subsets: ['latin', 'latin-ext'],
  weight: 'variable',
  style: ['normal', 'italic'],
  display: 'swap',
  variable: '--font-shop',
  fallback: ['system-ui', 'Segoe UI', 'Helvetica Neue', 'Arial', 'sans-serif'],
})
