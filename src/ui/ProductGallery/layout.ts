import { coverSizes } from '@/lib/images'

/**
 * How the product photographs sit in the two-column grid from 1080 px (Product board): portrait
 * photographs one to a cell, landscape photographs across both columns ("Worn closed"), and the
 * technical drawing last, beside the measurements when the photographs fill their rows.
 */

export interface GalleryFrame {
  width: number
  height: number
  /** main, gallery, detail, alternate or flat (the technical drawing). */
  role?: string | null
}

export type FrameKind = 'cell' | 'wide' | 'flat'

/** Landscape frames at least this much wider than tall run across both columns. */
const WIDE_RATIO = 1.2

/**
 * A cell, a wide frame or the drawing. Close-ups of the fabric stay in a cell whatever their
 * shape: the weave crops without losing anything.
 */
export function frameKind(image: GalleryFrame): FrameKind {
  if (image.role === 'flat') return 'flat'
  if (image.role !== 'detail' && image.width / image.height >= WIDE_RATIO) return 'wide'
  return 'cell'
}

export type FlatLayout = 'beside' | 'below' | 'cell'

export interface GalleryArrangement<T> {
  /** The frames in the order shown everywhere (grid, phone track, enlarged view). */
  images: T[]
  /**
   * Where the drawing goes: `beside` the measurements across both columns when the cells fill
   * their rows; in the free `cell` with the measurements `below` when they do not; a plain
   * `cell` when there is nothing to put beside it. Null without a drawing.
   */
  flatLayout: FlatLayout | null
}

/**
 * Keeps the given order, except that a wide frame waits until the cells before it fill their
 * row, so the grid has no holes; the drawing comes last (or fills the last free cell, when wide
 * frames are still waiting).
 */
export function arrangeGallery<T extends GalleryFrame>(images: readonly T[], hasAside: boolean): GalleryArrangement<T> {
  const placed: T[] = []
  const waiting: T[] = []
  const flats: T[] = []
  let cells = 0
  for (const image of images) {
    const kind = frameKind(image)
    if (kind === 'flat') flats.push(image)
    else if (kind === 'wide') (cells % 2 === 0 ? placed : waiting).push(image)
    else {
      placed.push(image)
      cells += 1
      if (cells % 2 === 0) placed.push(...waiting.splice(0))
    }
  }

  const [flat, ...otherFlats] = flats
  if (!flat) return { images: [...placed, ...waiting], flatLayout: null }
  const odd = cells % 2 === 1
  const flatLayout: FlatLayout = !hasAside ? 'cell' : odd ? 'below' : 'beside'
  const ordered = odd && waiting.length ? [...placed, flat, ...waiting, ...otherFlats] : [...placed, ...waiting, flat, ...otherFlats]
  return { images: ordered, flatLayout }
}

/**
 * How each frame is announced: images are counted among the images ("Image 2 of 5"), a word that
 * is true of a photograph and of a generated picture; the technical drawing is named as a drawing
 * ("Technical drawing"), never counted among them.
 */
export function frameNames(images: readonly Pick<GalleryFrame, 'role'>[]): string[] {
  const photos = images.filter((image) => image.role !== 'flat').length
  let seen = 0
  return images.map((image) => {
    if (image.role === 'flat') return 'Technical drawing'
    seen += 1
    return `Image ${seen} of ${photos}`
  })
}

/** A photograph's place among the photographs ({ number: 2, of: 5 }); null for the drawing. */
export function photoPosition(images: readonly Pick<GalleryFrame, 'role'>[], index: number): { number: number; of: number } | null {
  const image = images[index]
  if (!image || image.role === 'flat') return null
  const photos = images.filter((i) => i.role !== 'flat')
  return { number: images.slice(0, index + 1).filter((i) => i.role !== 'flat').length, of: photos.length }
}

/** A cell's `sizes` on the product page: a 4 : 5 frame, two to a row from 1080 px and one at a time below (STITCHFORD.md §2.7). */
export const CELL_SIZES_DESKTOP = '(min-width: 1440px) 380px, (min-width: 1080px) 27vw'
export const CELL_SIZES_SMALL = '(min-width: 768px) 48vw, calc(100vw - 68px)'
export const CELL_SIZES = `${CELL_SIZES_DESKTOP}, ${CELL_SIZES_SMALL}`

/** The gallery's frame: 4 : 5, the shape of the product images (1600 × 2000). */
export const CELL_FRAME = 4 / 5

/**
 * The `sizes` for a photograph in a cell. The frame crops it (`object-fit: cover`), so a
 * photograph wider than the frame, such as a landscape close-up of the fabric, is drawn wider
 * than the cell and is fetched wider to stay sharp. A 4 : 5 image fills its frame exactly.
 */
export function cellSizes(image: { width: number; height: number }, sizes: string = CELL_SIZES): string {
  if (sizes !== CELL_SIZES) return coverSizes(sizes, image, CELL_FRAME)
  return `${coverSizes(CELL_SIZES_DESKTOP, image, CELL_FRAME)}, ${coverSizes(CELL_SIZES_SMALL, image, CELL_FRAME)}`
}
