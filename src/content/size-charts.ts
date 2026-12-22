/** The size charts, shirts and T-shirts, for the size guide page and the size guide drawer (kept
 * apart from the help pages so the drawer does not ship their text to the browser). Stand-in figures
 * until the garments are measured (design/STITCHFORD.md §4.4 and §4.6); the owner edits them in
 * Catalogue, Size guide. */

import { SHIRT_INDIAN_SIZES } from '@/lib/sizes'

const CM_PER_INCH = 2.54
/** Centimetres to inches, to the nearest half inch, as a tape measure reads. */
export const toHalfInch = (cm: number) => Math.round((cm / CM_PER_INCH) * 2) / 2
export const inchesToCm = (inches: number) => Math.round(inches * CM_PER_INCH)

/** One size of a chart. Every measurement is in centimetres; the guide gives inches too. */
export interface SizeChartRow {
  size: string
  /** The Indian size: the chest in inches the size is named for, so M reads "M (40)". */
  chestIn: number
  /** The body chest the size fits, from and to. */
  fitsChestCm: [number, number]
  /** The garment's own measurements: chest all round, length from the collar or neckline, shoulder, sleeve (a shirt's full sleeve, a T-shirt's short one). */
  chestCm: number
  lengthCm: number
  shoulderCm: number
  sleeveCm: number
}

const row = (size: string, fitsChestCm: [number, number], chestCm: number, lengthCm: number, shoulderCm: number, sleeveCm: number): SizeChartRow => ({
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
    row('S', [93, 97], 102, 72, 43, 62),
    row('M', [98, 102], 107, 74, 44.5, 63.5),
    row('L', [103, 107], 112, 76, 46, 65),
    row('XL', [108, 112], 117, 78, 47.5, 65.5),
    row('XXL', [113, 117], 122, 79, 49, 66),
    row('3XL', [118, 122], 127, 80, 50.5, 66.5),
  ] satisfies SizeChartRow[],
  /**
   * Regular-fit T-shirts, short sleeve: the same sizes and the same chests as the shirts, so a
   * customer takes the size they wear, cut shorter and a little wider at the shoulder.
   */
  tShirts: [
    row('S', [93, 97], 102, 69, 44.5, 20),
    row('M', [98, 102], 107, 71, 46, 21),
    row('L', [103, 107], 112, 73, 47.5, 22),
    row('XL', [108, 112], 117, 75, 49, 23),
    row('XXL', [113, 117], 122, 77, 50.5, 23.5),
    row('3XL', [118, 122], 127, 78, 52, 24),
  ] satisfies SizeChartRow[],
}
