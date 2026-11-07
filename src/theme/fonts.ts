/*
 * The two typefaces (DESIGN.md §5), loaded and self-hosted by next/font. The shop face carries
 * every price and stays.
 *
 * The house face is chosen in the office from the four of the Reskin board (Settings, Appearance;
 * src/theme/faces.ts, starting with Baskervville). The other three are loaded in
 * src/theme/house-faces.ts, which the root layout imports after globals.css: their stylesheets then
 * come after the shop's own, so adding them leaves the order of every other stylesheet (and so the
 * shop's look) exactly as it was. next/font needs each face named in code, so offering a different
 * face means editing this file, faces.ts and house-faces.ts together; check that it has the rupee
 * sign, or keep amounts in the shop face as now.
 */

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
