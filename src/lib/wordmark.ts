/**
 * Whether the wordmark is drawn or set as text (STITCHFORD.md §2.2). The store's drawing
 * (src/theme/logo.ts) is used only while the wordmark in Settings, Store details is exactly the word
 * it spells; a wordmark staff type instead ("LOOM") is set as text in the house face, so the header
 * never shows a name the store no longer uses. Pure.
 */

import { WORDMARK, type WordmarkDrawing } from '@/theme/logo'

/** The drawing to show for this wordmark, or null to set it as text. */
export function wordmarkDrawing(wordmark: string, drawing: WordmarkDrawing = WORDMARK): (WordmarkDrawing & { path: string }) | null {
  return drawing.path !== null && wordmark.trim() === drawing.word ? { ...drawing, path: drawing.path } : null
}

/** A drawing's width for a height, from its proportions: 24 px tall → about 143 px wide. */
export function wordmarkWidth(height: number, drawing: WordmarkDrawing = WORDMARK): number {
  const [, , width, tall] = drawing.viewBox
  return Math.round(((height * width) / tall) * 100) / 100
}

/**
 * How much taller than the wordmark a logo of these proportions is set, so both cover the same area
 * and look the same size: a round or square emblem grows (to 1.8 times at most, the header's room),
 * a long name written on one line shrinks (to 0.7).
 */
export function logoScale({ width, height }: { width: number; height: number }, drawing: WordmarkDrawing = WORDMARK): number {
  const scale = Math.sqrt(wordmarkWidth(1, drawing) / (width / height))
  return Math.round(Math.min(1.8, Math.max(0.7, scale)) * 100) / 100
}
