/**
 * The photographs library (Site, Photographs): what staff type about a photograph and how the
 * library names and finds them. Built-in photographs come with the shop (src/data/images.json,
 * read only); uploaded ones are rows of the `media` table. Pure, so the office's forms, the upload
 * route and the tests share it.
 */

import { z } from 'zod'
import images from '@/data/images.json'
import type { BuiltInImage } from '@/lib/images'
import { altSchema, line } from './fields'

export const mediaDetailsSchema = z.object({
  /** What staff find it by ("Oxford shirt cuff, October"). */
  name: line('a name for the photograph', 80),
  /** The description offered when it is chosen; each use keeps its own. */
  alt: altSchema,
  /** Who took it: "Photograph by …" under it on the home pages (`photographCreditLine`). */
  credit: z
    .string()
    .trim()
    .max(80, 'Keep the credit to 80 characters.')
    .optional()
    .transform((value) => (value ? value : null)),
})
export type MediaDetails = z.output<typeof mediaDetailsSchema>

/** Where uploaded photographs are stored: "site/2026/<random>.jpg". */
export function mediaKey(id: string, at: Date = new Date()): string {
  return `site/${at.getUTCFullYear()}/${id}.jpg`
}

export interface LibraryPhoto {
  kind: 'built-in' | 'uploaded'
  /** The uploaded photograph's id (built-in photographs have none). */
  id: number | null
  src: string
  width: number
  height: number
  name: string
  /** A description to start from when it is chosen (empty when there is none yet). */
  alt: string
  credit: string | null
}

const table = images as Record<string, BuiltInImage>

/** "/images/fabrics/oxford-cotton.jpg" → "Oxford cotton"; "/images/products/the-oxford-shirt/sky-back.jpg" → "The oxford shirt, sky back". */
export function builtInName(src: string): string {
  const parts = src.replace(/^\/images\//, '').replace(/\.[a-z]+$/i, '').split('/')
  const words = (s: string) => s.replace(/^\d+-/, '').replace(/-/g, ' ')
  const name = parts.length > 2 ? `${words(parts[1]!)}, ${words(parts.at(-1)!)}` : words(parts.at(-1)!)
  return name.charAt(0).toUpperCase() + name.slice(1)
}

/**
 * Pictures never offered in the library: the drawing the shop stands in for a missing product
 * photograph and each product's technical drawing, which belong to their product. The shop's own
 * drawings (/images/drawings: the home page's cuff, the shirt with the tape) are offered, so a
 * picture changed for a photograph can be changed back.
 */
const STAND_INS = /^\/images\/products\/(placeholders\/|[^/]+\/[^/]+\.svg$)/

/**
 * The built-in photographs, as library entries. `alts` gives a description already used with each,
 * when there is one; otherwise a photograph starts from the description images.json keeps with it.
 */
export function builtInPhotos(alts: ReadonlyMap<string, string> = new Map()): LibraryPhoto[] {
  return Object.entries(table)
    .filter(([src]) => !STAND_INS.test(src))
    .map(([src, entry]) => ({
      kind: 'built-in' as const,
      id: null,
      src,
      width: entry.width,
      height: entry.height,
      name: builtInName(src),
      alt: alts.get(src) ?? entry.alt ?? '',
      credit: entry.credit ?? null,
    }))
}

/** Whether a photograph matches what was typed in the library's search (its name, description, credit or file). */
export function matchesSearch(photo: Pick<LibraryPhoto, 'name' | 'alt' | 'credit' | 'src'>, q: string): boolean {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const haystack = `${photo.name} ${photo.alt} ${photo.credit ?? ''} ${photo.src}`.toLowerCase()
  return words.every((w) => haystack.includes(w))
}

/**
 * The words under a photograph on the home pages: "Photograph by Magda Ehlers." for a credited
 * photographer; nothing without a credit, for generic stock (Pexels) or for the store's own
 * photographs (`ownNames`: the store's names).
 */
export function photographCreditLine(credit: string | null | undefined, ownNames: readonly string[]): string | null {
  const name = credit?.trim()
  if (!name || /pexels/i.test(name) || ownNames.some((own) => own.trim().toLowerCase() === name.toLowerCase())) return null
  return `Photograph by ${name}${/[.!?]$/.test(name) ? '' : '.'}`
}

