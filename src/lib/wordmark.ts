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

/** How wide each letter of the house faces is at most, in letter heights (measured in every face of src/theme/faces.ts). */
const LETTER_WIDTHS: readonly [letters: string, width: number][] = [
  ['ijl .,:;!|\'’', 0.34],
  ['ftI', 0.4],
  ['rszJ1-', 0.53],
  ['abcdegkopquvxy2356789FS', 0.63],
  ['hn04PELZ', 0.67],
  ['ABCKRTUVXY', 0.78],
  ['wDGHNOQ&', 0.85],
  ['m', 0.95],
]

/** The width of some words set in the house face, in letter heights, without letter spacing: never less than any face sets them. */
export function lettersWidth(words: string): number {
  // An accent does not widen its letter; a letter not listed counts as the widest (W).
  const letters = [...words.normalize('NFD').replace(/\p{M}/gu, '')]
  return Math.round(letters.reduce((sum, letter) => sum + (LETTER_WIDTHS.find(([group]) => group.includes(letter))?.[1] ?? 1.09), 0) * 100) / 100
}

export interface WordmarkFit {
  /** The words of each line where there is little room (phones): two for a name of several words longer than 12 letters. */
  lines: string[]
  /** The width and number of letters on one line, and of the longer of the two. */
  one: { width: number; letters: number }
  two: { width: number; letters: number }
}

/** What src/ui/Wordmark needs to keep a wordmark set as text within its room: its width, on one line and on two. */
export function wordmarkFit(wordmark: string): WordmarkFit {
  const measure = (words: string) => ({ width: lettersWidth(words), letters: [...words].length })
  const words = wordmark.trim().split(/\s+/)
  const whole = words.join(' ')
  const one = measure(whole)
  if (words.length < 2 || one.letters <= 12) return { lines: [whole], one, two: one }
  const splits = words.slice(1).map((_, i) => [words.slice(0, i + 1).join(' '), words.slice(i + 1).join(' ')])
  const longer = (lines: string[]) => lines.map(measure).sort((a, b) => b.width - a.width)[0]!
  const lines = splits.sort((a, b) => longer(a).width - longer(b).width)[0]!
  return { lines, one, two: longer(lines) }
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
