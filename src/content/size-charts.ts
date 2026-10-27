/** Body-measurement charts for the size guide page and the size guide drawer (kept apart from
 * the help pages so the drawer does not ship their text to the browser). */

const CM_PER_INCH = 2.54
/** Centimetres to inches, to the nearest half inch, as a tape measure reads. */
export const toHalfInch = (cm: number) => Math.round((cm / CM_PER_INCH) * 2) / 2
export const inchesToCm = (inches: number) => Math.round(inches * CM_PER_INCH)

export interface WomenSizeRow {
  size: string
  uk: number
  eu: number
  /** Body measurements in centimetres. */
  bust: number
  waist: number
  hip: number
}

export const sizeCharts = {
  /** Body measurements from the approved size guide board. India follows UK numbering. */
  women: [
    { size: 'XS', uk: 6, eu: 34, bust: 80, waist: 62, hip: 87 },
    { size: 'S', uk: 8, eu: 36, bust: 84, waist: 66, hip: 91 },
    { size: 'M', uk: 10, eu: 38, bust: 88, waist: 70, hip: 95 },
    { size: 'L', uk: 12, eu: 40, bust: 93, waist: 75, hip: 100 },
    { size: 'XL', uk: 14, eu: 42, bust: 98, waist: 80, hip: 105 },
  ] satisfies WomenSizeRow[],
  /** Men's coats and tailoring: the size is the chest measurement in inches. */
  menCoats: [36, 38, 40, 42, 44, 46].map((chest) => ({
    size: String(chest),
    chestIn: chest,
    chestCm: inchesToCm(chest),
    eu: chest + 10,
  })),
  /** Men's knitwear: chest ranges in inches. */
  menKnitwear: [
    { size: 'S', chestIn: [36, 38] },
    { size: 'M', chestIn: [38, 40] },
    { size: 'L', chestIn: [40, 42] },
    { size: 'XL', chestIn: [42, 44] },
  ] as { size: string; chestIn: [number, number] }[],
  /** Gloves: the size is the measurement around the knuckles in inches. */
  gloves: [7, 7.5, 8, 8.5, 9].map((inches) => ({ size: String(inches), aroundIn: inches, aroundCm: inchesToCm(inches) })),
}
