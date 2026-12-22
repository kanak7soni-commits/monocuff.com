/** The shirt size chart for the size guide page and the size guide drawer (kept apart from the
 * help pages so the drawer does not ship their text to the browser). Stand-in figures until the
 * shirts are measured (design/STITCHFORD.md §4.4); the owner edits them in Catalogue, Size guide. */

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
   * Regular-fit shirts, full sleeve. A half sleeve is about 23 to 25 cm from the shoulder seam, by
   * size, and a boxy Cuban shirt is wider and shorter: each product gives its own measurements, laid
   * flat. The chest each size fits steps 5 cm, as the shirt's own chest does and as the Indian sizes
   * do (2 inches), so a shirt is 5 to 9 cm bigger than the chest it fits in every size (help and the
   * fit guide say so), each size's inch range reads apart from the next (36½–38, 38½–40), and the
   * chest a size is named for falls at the top of its range.
   */
  shirts: [
    shirt('S', [93, 97], 102, 72, 43, 62),
    shirt('M', [98, 102], 107, 74, 44.5, 63.5),
    shirt('L', [103, 107], 112, 76, 46, 65),
    shirt('XL', [108, 112], 117, 78, 47.5, 65.5),
    shirt('XXL', [113, 117], 122, 79, 49, 66),
    shirt('3XL', [118, 122], 127, 80, 50.5, 66.5),
  ] satisfies ShirtSizeRow[],
}
