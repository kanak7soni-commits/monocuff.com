/*
 * The two typefaces (DESIGN.md §5), loaded and self-hosted by next/font. Another store swaps the
 * house face here (next/font needs the face named in code, so it cannot live in tokens.css); check
 * that the new face has the rupee sign, or keep amounts in the shop face as now. The shop face
 * carries every price and stays.
 *
 * The office can choose the house face from the four of the Reskin board (Settings, Appearance;
 * src/theme/faces.ts). All four are loaded here; only the starting face is preloaded, and the
 * others are fetched by the browser only when a page uses them (their @font-face rules cost
 * nothing until then). Each has its own CSS variable, `--font-house-<key>`; the root layout points
 * `--font-house-face` (tokens.css) at the one chosen.
 */

import { Baskervville, Bona_Nova, Brygada_1918, Castoro, Schibsted_Grotesk } from 'next/font/google'
import type { HouseFaceKey } from './faces'

// House voice: headings, product names, editorial text. It has no rupee sign, so amounts never use it.
export const houseFont = Baskervville({
  subsets: ['latin'],
  weight: 'variable',
  style: ['normal', 'italic'],
  display: 'swap',
  variable: '--font-house',
  fallback: ['Georgia', 'Times New Roman', 'serif'],
})

// The other house faces the office can choose (none has the rupee sign either). Not preloaded.
const brygada = Brygada_1918({
  subsets: ['latin'],
  weight: 'variable',
  style: ['normal', 'italic'],
  display: 'swap',
  variable: '--font-house-brygada-1918',
  fallback: ['Georgia', 'Times New Roman', 'serif'],
  preload: false,
})

const bonaNova = Bona_Nova({
  subsets: ['latin'],
  weight: ['400', '700'],
  style: ['normal', 'italic'],
  display: 'swap',
  variable: '--font-house-bona-nova',
  fallback: ['Georgia', 'Times New Roman', 'serif'],
  preload: false,
})

const castoro = Castoro({
  subsets: ['latin'],
  weight: '400',
  style: ['normal', 'italic'],
  display: 'swap',
  variable: '--font-house-castoro',
  fallback: ['Georgia', 'Times New Roman', 'serif'],
  preload: false,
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

/** The CSS variable each house face is loaded under (the starting face is `--font-house`). */
export const HOUSE_FACE_VARIABLES: Record<HouseFaceKey, string> = {
  baskervville: '--font-house',
  'brygada-1918': '--font-house-brygada-1918',
  'bona-nova': '--font-house-bona-nova',
  castoro: '--font-house-castoro',
}

/** The classes that define every face's variable, for the root element. */
export const fontClasses = [houseFont.variable, brygada.variable, bonaNova.variable, castoro.variable, shopFont.variable].join(' ')
