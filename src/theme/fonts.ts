/*
 * The two typefaces (DESIGN.md §5; STITCHFORD.md §2.4), loaded and self-hosted by next/font. The
 * shop face carries every price and stays.
 *
 * The house face is chosen in the office (Settings, Appearance; src/theme/faces.ts), starting with
 * Albert Sans, the face Stitchford's wordmark is cut from. The others (the four serifs of the
 * Reskin board) are loaded in src/theme/house-faces.ts, which the root layout imports after
 * globals.css: their stylesheets then come after the shop's own, so adding them leaves the order
 * of every other stylesheet (and so the shop's look) exactly as it was. next/font needs each face
 * named in code, so offering a different face means editing this file, faces.ts and
 * house-faces.ts together; amounts stay in the shop face whichever is chosen.
 *
 * Every page asks for these upright letters at once; the italics are in src/theme/italics.ts.
 */

import { Albert_Sans, Schibsted_Grotesk } from 'next/font/google'

// House voice: headings, product names, editorial text. Never an amount: every ₹ is set in the shop face.
export const houseFont = Albert_Sans({
  subsets: ['latin'],
  weight: 'variable',
  style: 'normal',
  display: 'swap',
  variable: '--font-house',
  fallback: ['system-ui', 'Segoe UI', 'Helvetica Neue', 'Arial', 'sans-serif'],
})

// Shop voice: interface, body text below 20 px and every price (it carries ₹, U+20B9, in latin-ext).
export const shopFont = Schibsted_Grotesk({
  subsets: ['latin', 'latin-ext'],
  weight: 'variable',
  style: 'normal',
  display: 'swap',
  variable: '--font-shop',
  fallback: ['system-ui', 'Segoe UI', 'Helvetica Neue', 'Arial', 'sans-serif'],
})
