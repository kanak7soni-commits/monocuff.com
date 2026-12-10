/** The shirt size chart for the size guide page and the size guide drawer (kept apart from the
 * help pages so the drawer does not ship their text to the browser). Stand-in figures until the
 * shirts are measured (design/MONOCUFF.md §4.4); the owner edits them in Catalogue, Size guide. */

import { SHIRT_INDIAN_SIZES } from '@/lib/sizes'

const CM_PER_INCH = 2.54
/** Centimetres to inches, to the nearest half inch, as a tape measure reads. */
export const toHalfInch = (cm: number) => Math.round((cm / CM_PER_INCH) * 2) / 2
export const inchesToCm = (inches: number) => Math.round(inches * CM_PER_INCH)

/** One size of the shirt chart. Every measurement is in centimetres; the guide gives inches too. */
export interface ShirtSizeRow {
  size: string
  /** The Indian size: the chest in inches the size is named for, so M reads "M (40)". */
  chestIn: number
  /** The body chest the size fits, from and to. */
  fitsChestCm: [number, number]
  /** The shirt's own measurements: chest all round, length from the collar, shoulder, full sleeve. */
  chestCm: number
  lengthCm: number
  shoulderCm: number
  sleeveCm: number
}

const shirt = (size: string, fitsChestCm: [number, number], chestCm: number, lengthCm: number, shoulderCm: number, sleeveCm: number): ShirtSizeRow => ({
  size,
  chestIn: SHIRT_INDIAN_SIZES[size]!,
  fitsChestCm,
  chestCm,
  lengthCm,
  shoulderCm,
  sleeveCm,
})

export const sizeCharts = {
  /**
   * Regular-fit shirts, full sleeve. A half sleeve is about 23 cm from the shoulder seam, and a
   * boxy Cuban shirt is wider and shorter: each product gives its own measurements, laid flat.
   */
  shirts: [
    shirt('S', [91, 96], 102, 72, 43, 62),
    shirt('M', [97, 102], 107, 74, 44.5, 63.5),
    shirt('L', [103, 108], 112, 76, 46, 65),
    shirt('XL', [109, 114], 117, 78, 47.5, 65.5),
    shirt('XXL', [115, 120], 122, 79, 49, 66),
    shirt('3XL', [121, 126], 127, 80, 50.5, 66.5),
  ] satisfies ShirtSizeRow[],
}
