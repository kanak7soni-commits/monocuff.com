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
