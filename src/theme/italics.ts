/*
 * The italics of the store's two typefaces (src/theme/fonts.ts), loaded by calls of their own so
 * that a page does not ask for them at once: many pages have no italic word, and a browser fetches
 * a face where it meets the first text set in it. Both calls of a face name the same family, so
 * `font-style: italic` finds these letters by itself (tests/e2e/a11y.spec.ts holds it).
 *
 * Imported by the root layout after globals.css, as src/theme/house-faces.ts is: every other
 * stylesheet keeps its place in the order.
 */

import { Albert_Sans, Schibsted_Grotesk } from 'next/font/google'

const houseItalic = Albert_Sans({
  subsets: ['latin'],
  weight: 'variable',
  style: 'italic',
  display: 'swap',
  variable: '--font-house-italic',
  fallback: ['system-ui', 'Segoe UI', 'Helvetica Neue', 'Arial', 'sans-serif'],
  preload: false,
})

const shopItalic = Schibsted_Grotesk({
  subsets: ['latin', 'latin-ext'],
  weight: 'variable',
  style: 'italic',
  display: 'swap',
  variable: '--font-shop-italic',
  fallback: ['system-ui', 'Segoe UI', 'Helvetica Neue', 'Arial', 'sans-serif'],
  preload: false,
})

/** The classes that bring the italics to the root element, beside fonts.ts's. */
export const italicFaceClasses = [houseItalic.variable, shopItalic.variable].join(' ')
