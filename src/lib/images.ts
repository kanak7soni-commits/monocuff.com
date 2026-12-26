import dims from '@/data/images.json'
import { store } from '@/theme/store'

export interface StaticImage {
  src: string
  width: number
  height: number
}

/**
 * A built-in picture's entry in src/data/images.json. Photographs (scripts/images/grade.mjs) carry
 * what the frame shows, the photographer, the page they came from and the licence; the store's own
 * pictures (the generated shirt images and swatches, the drawings and the share image) carry the
 * store's name as their credit and nothing more.
 */
export interface BuiltInImage {
  width: number
  height: number
  credit?: string
  alt?: string
  source?: string
  licence?: string
}

const table = dims as Record<string, BuiltInImage>

/**
 * What a caption says after what the frame shows, under a generated stand-in for a photograph
 * (STITCHFORD.md §2.7, design/brand/imagery.md): the approved line of design/brand/voice.md.
 */
export const ILLUSTRATION_NOTE = 'Image for illustration purposes only.'

/** Whether `src` is a technical drawing. */
export const isDrawing = (src: string): boolean => /\.svg$/i.test(src)

/**
 * Whether `src` is a generated stand-in for a photograph (STITCHFORD.md §4.5): a built-in picture
 * credited to the store itself in src/data/images.json, such as a shirt's flat-lay or a fabric's
 * swatch, until photographs replace them. A technical drawing (SVG) is a drawing by design, and
 * a photograph uploaded in the office is a photograph: neither is one.
 */
export function isIllustration(src: string): boolean {
  const credit = isBuiltInImage(src) ? table[src]?.credit : undefined
  return credit === store.name && !isDrawing(src)
}

/**
 * The end of a built-in picture's caption: "Photograph by Caleb Oquendo." for a photograph, so a
 * photographer is credited under their work as well as on /credits (DESIGN.md §14: captions end with
 * the credit); "Image for illustration purposes only." for a generated stand-in (the store's
 * own flat-lays, STITCHFORD.md §2.7); nothing for a drawing, the store's own photographs or generic
 * stock.
 */
export function photoCredit(src: string): string | null {
  if (isIllustration(src)) return ILLUSTRATION_NOTE
  const name = isBuiltInImage(src) ? table[src]?.credit?.trim() : undefined
  return name && !/pexels/i.test(name) && name !== store.name ? `Photograph by ${name}${/[.!?]$/.test(name) ? '' : '.'}` : null
}

/**
 * Dimensions of an image in /public/images, for next/image: a graded photograph
 * (scripts/images/grade.mjs) or a generated shirt image or drawing (scripts/shirtgen/publish.mjs,
 * scripts/drawings).
 */
export function staticImage(src: string): StaticImage {
  const d = table[src]
  if (!d) throw new Error(`Unknown image ${src}. Add a photograph to scripts/images/manifest.json and run scripts/images/grade.mjs, or publish a shirt image with scripts/shirtgen/publish.mjs.`)
  return { src, width: d.width, height: d.height }
}

/** Whether `src` is a built-in photograph (a key of src/data/images.json). */
export function isBuiltInImage(src: string): boolean {
  return Object.hasOwn(table, src)
}

/** A built-in photograph's size, or null when `src` is not one. */
export function builtInImageSize(src: string): { width: number; height: number } | null {
  const d = isBuiltInImage(src) ? table[src] : undefined
  return d ? { width: d.width, height: d.height } : null
}

/**
 * Dimensions of any editorial photograph for next/image: a built-in one (src/data/images.json,
 * as `staticImage`) or one uploaded to the office's photographs library, whose width and height
 * are kept with it wherever it is used (`{ src, width, height }`, filled in by the office's
 * photograph picker). Throws for a built-in key that does not exist and for an uploaded
 * photograph without its size, as `staticImage` does, so a mistake shows at build time.
 */
export function editorialImage(photo: { src: string; width?: number | null; height?: number | null }): StaticImage {
  if (isBuiltInImage(photo.src)) return staticImage(photo.src)
  if (photo.src.startsWith('/images/')) return staticImage(photo.src)
  if (photo.width && photo.height) return { src: photo.src, width: photo.width, height: photo.height }
  throw new Error(`No size for the photograph ${photo.src}. Choose it again from the office's photographs library.`)
}

/**
 * The `sizes` of a journal story's opening photograph (StoryArticle and journal.module.css): the
 * page's width, 92vw and 1312 px from 1440 px, in a 4 : 3 frame on phones and, from 768 px, a
 * frame clamp(420px, 47vw, 680px) tall, at its narrowest 706 × 420 at 768 px. A 3 : 2 photograph
 * fills the phone's frame an eighth wider than the page, so it is fetched that much wider there.
 */
export function storyHeroSizes(image: { width: number; height: number }): string {
  return coverSizes('(min-width: 1440px) 1312px, (min-width: 768px) 92vw, 92vw', image, [1312 / 680, 706 / 420, 4 / 3])
}

/** The crop staff chose for a product's photograph ("50% 20%", the point kept in view), for a frame it fills; none is the centre. */
export function cropStyle(image: { position?: string | null }): { objectPosition: string } | undefined {
  return image.position ? { objectPosition: image.position } : undefined
}

/** The media conditions in front of a `sizes` entry, and the length after them. */
const SIZES_ENTRY = /^((?:\([^)]*\)\s*(?:and\s+|or\s+)?)*)(.+)$/
const PLAIN_LENGTH = /^(\d+(?:\.\d+)?)(px|vw)$/

/**
 * The `sizes` for a photograph cropped to fill a frame of another shape (`object-fit: cover`).
 * `sizes` gives the frame's width, but a 3 : 2 photograph filling a square frame is drawn half as
 * wide again as the frame, so the browser would fetch a file too small and the photograph would
 * look soft. Each width is scaled by how much wider the photograph is than the frame
 * (`frameAspect` is the frame's width over its height); a photograph no wider than its frame keeps
 * the widths as given.
 *
 * Where the layout changes the frame's shape with the width of the screen (the journal index's
 * tiles: 4 : 5 in two columns on phones, 3 : 2 across both), `frameAspect` gives one shape per
 * entry of `sizes`, in the same order; the last shape stands for any entries after it.
 */
export function coverSizes(sizes: string, image: { width: number; height: number }, frameAspect: number | readonly number[] = 1): string {
  const entries = sizes.split(',')
  const scales = entries.map((_, index) => {
    const frame = typeof frameAspect === 'number' ? frameAspect : (frameAspect[Math.min(index, frameAspect.length - 1)] ?? 1)
    const factor = image.width / image.height / frame
    return Number.isFinite(factor) && factor > 1.01 ? Math.round(factor * 1000) / 1000 : 1
  })
  if (scales.every((scale) => scale === 1)) return sizes
  return entries
    .map((entry, index) => {
      const scale = scales[index]!
      if (scale === 1) return entry.trim()
      const [, media = '', length = ''] = SIZES_ENTRY.exec(entry.trim()) ?? []
      const plain = PLAIN_LENGTH.exec(length.trim())
      const scaled = plain ? `${Math.ceil(Number(plain[1]) * scale)}${plain[2]}` : `calc(${length.trim()} * ${scale})`
      return `${media}${scaled}`
    })
    .join(', ')
}
