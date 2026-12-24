/**
 * The photographs library (Site, Photographs): what staff type about a photograph and how the
 * library names and finds them. Built-in photographs come with the shop (src/data/images.json,
 * read only); uploaded ones are rows of the `media` table. Pure, so the office's forms, the upload
 * route and the tests share it.
 */

import { z } from 'zod'
import images from '@/data/images.json'
import { asSeen } from '@/lib/admin-products'
import type { BuiltInImage } from '@/lib/images'
import { altSchema, line, photoSrcSchema } from './fields'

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

/** A photograph's details as a form was opened with them, sent back with it as `seen`: a change saved since is not written over. */
export const mediaDetailsSeen = ({ name, alt, credit }: MediaDetails): string => asSeen(name, alt, credit)

/** What an upload must come with: a name (its file's, to start with). Its description may follow (Site, Photographs: several at once). */
export const mediaUploadSchema = mediaDetailsSchema.extend({ alt: z.union([z.string().trim().length(0), altSchema]) })

/** How many photographs the library, and the picker, show at a time. */
export const LIBRARY_PAGE = 48

/** Which photographs a list of the library holds: everything but the products' own, or one kind. */
export const LIBRARY_KINDS = ['uploaded', 'built-in', 'product', 'undescribed'] as const
export type LibraryKind = (typeof LIBRARY_KINDS)[number]

/** The name a photograph starts with, from its file's: "oxford_shirt-cuff.JPG" → "Oxford shirt cuff". */
export function nameFromFile(file: string): string {
  const words = file.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[-_\s{}]+/g, ' ').trim().slice(0, 80).trim()
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Photograph'
}

/** Where uploaded photographs are stored: "site/2026/<random>.jpg". */
export function mediaKey(id: string, at: Date = new Date()): string {
  return `site/${at.getUTCFullYear()}/${id}.jpg`
}

export interface LibraryPhoto {
  /** `product`: a photograph on a product's own page, changed there (Products). */
  kind: 'built-in' | 'uploaded' | 'product'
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

/** Whether a picture that came with the shop is a product's: listed with the product photographs, not with the library's. */
export function isProductPicture(src: string): boolean {
  return src.startsWith('/images/products/')
}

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


/** What takes a photograph's place everywhere it is used: its address, its size when it was uploaded, and its description. */
export const replacementSchema = z.object({
  src: photoSrcSchema,
  width: z.number().int().min(1).max(20_000).optional(),
  height: z.number().int().min(1).max(20_000).optional(),
  alt: altSchema,
})
export type Replacement = z.output<typeof replacementSchema>

/**
 * A stored document, page or story with one photograph in place of another wherever it is used: the
 * new one's address, size and description, kept in the middle of its frame until its crop is
 * chosen. Titles and captions stay as written. The same value when the photograph is not in it.
 */
export function withPhotographReplaced<T>(value: T, from: string, to: Replacement): T {
  const walk = (item: unknown): unknown => {
    if (Array.isArray(item)) {
      const next = item.map(walk)
      return next.some((part, i) => part !== item[i]) ? next : item
    }
    if (!item || typeof item !== 'object') return item
    if ((item as { src?: unknown }).src === from) {
      const { width, height, position, ...rest } = item as Record<string, unknown>
      void width
      void height
      return {
        ...rest,
        src: to.src,
        ...(to.width && to.height ? { width: to.width, height: to.height } : {}),
        ...('alt' in rest ? { alt: to.alt } : {}),
        ...(position === undefined ? {} : { position: '50% 50%' }),
      }
    }
    const entries = Object.entries(item).map(([key, part]) => [key, walk(part)] as const)
    return entries.some(([key, part]) => part !== (item as Record<string, unknown>)[key]) ? Object.fromEntries(entries) : item
  }
  return walk(value) as T
}
