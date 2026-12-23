/*
 * The house faces the office can choose instead of Albert Sans (Settings, Appearance; the four
 * serifs of the Reskin board, src/theme/faces.ts), loaded and self-hosted by next/font. None has
 * the rupee sign, so amounts stay in the shop face whichever is chosen.
 *
 * None is preloaded: a face's @font-face rules cost nothing until a page uses it, so the browser
 * fetches one only when the shop's appearance chooses it. Each has its own CSS variable,
 * `--font-house-<key>` (`houseFaceVariable`, src/lib/site/appearance.ts); the root layout points
 * `--font-house-face` (tokens.css) at the one chosen.
 *
 * Kept apart from src/theme/fonts.ts and imported by the root layout after globals.css, so their
 * stylesheets join the end of the order and every stylesheet the shop had keeps its place.
 */

import { Baskervville, Bona_Nova, Brygada_1918, Castoro } from 'next/font/google'

const baskervville = Baskervville({
  subsets: ['latin'],
  weight: 'variable',
  style: ['normal', 'italic'],
  display: 'swap',
  variable: '--font-house-baskervville',
  fallback: ['Georgia', 'Times New Roman', 'serif'],
  preload: false,
})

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

/** The classes that define the other faces' variables, for the root element beside fonts.ts's. */
export const otherHouseFaceClasses = [baskervville.variable, brygada.variable, bonaNova.variable, castoro.variable].join(' ')
