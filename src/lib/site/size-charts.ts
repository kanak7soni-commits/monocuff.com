/**
 * The size charts as a document (Catalogue, Size guide in the office): the women's chart, men's
 * coats and tailoring, men's knitwear and gloves, with checks that keep them readable (numbers,
 * each size once, ranges in order, measurements growing with the size). `sizeChartTable()` turns a
 * chart into the table the size guide page shows, exactly as it was drawn from src/content before.
 */

import { z } from 'zod'
import { inchesToCm, toHalfInch } from '@/content/size-charts'
import type { Block, SizeChartKey } from '@/content/types'

const size = z.string({ error: 'Name the size.' }).trim().min(1, 'Name the size.').max(8, 'Keep a size to 8 characters.')
const measure = (what: string, min: number, max: number) =>
  z.number({ error: `Enter the ${what} as a number.` }).min(min, `Enter a ${what} of at least ${min}.`).max(max, `Enter a ${what} of ${max} at most.`)
const whole = (what: string, min: number, max: number) => measure(what, min, max).int(`Enter the ${what} as a whole number.`)

/** Each size once, and every column growing from the first row to the last. */
function inOrder<Row extends { size: string }>(columns: ((row: Row) => number)[], names: string[]) {
  return (rows: Row[], ctx: z.RefinementCtx) => {
    const seen = new Set<string>()
    rows.forEach((row, index) => {
      if (seen.has(row.size)) ctx.addIssue({ code: 'custom', path: [index, 'size'], message: `${row.size} is in the chart twice.` })
      seen.add(row.size)
      if (index === 0) return
      columns.forEach((column, c) => {
        if (column(row) <= column(rows[index - 1]!)) {
          ctx.addIssue({ code: 'custom', path: [index], message: `The ${names[c]} for ${row.size} should be larger than for ${rows[index - 1]!.size}.` })
        }
      })
    })
  }
}

const rows = <T extends z.ZodTypeAny>(row: T, what: string) => z.array(row).min(1, `Keep at least one size in ${what}.`).max(12, `Keep ${what} to 12 sizes.`)

export const womenRowSchema = z.object({
  size,
  uk: whole('UK size', 0, 40),
  eu: whole('EU size', 20, 70),
  /** Body measurements in centimetres. */
  bust: whole('bust', 50, 200),
  waist: whole('waist', 40, 200),
  hip: whole('hip', 50, 200),
})

export const menCoatRowSchema = z.object({
  size,
  chestIn: measure('chest in inches', 20, 70),
  chestCm: whole('chest in centimetres', 50, 180),
  eu: whole('EU size', 30, 80),
})

export const menKnitwearRowSchema = z.object({
  size,
  /** From and to, in inches. */
  chestIn: z
    .tuple([measure('smallest chest', 20, 70), measure('largest chest', 20, 70)])
    .refine(([from, to]) => from < to, 'Write the chest range from the smaller to the larger measurement.'),
})

export const gloveRowSchema = z.object({
  size,
  aroundIn: measure('measurement in inches', 4, 14),
  aroundCm: whole('measurement in centimetres', 10, 36),
})

export const sizeChartsSchema = z.object({
  women: rows(womenRowSchema, 'the women’s chart').superRefine(inOrder([(r) => r.bust, (r) => r.waist, (r) => r.hip], ['bust', 'waist', 'hip'])),
  menCoats: rows(menCoatRowSchema, 'the men’s coat chart').superRefine(inOrder([(r) => r.chestIn, (r) => r.chestCm], ['chest in inches', 'chest in centimetres'])),
  menKnitwear: rows(menKnitwearRowSchema, 'the men’s knitwear chart').superRefine(inOrder([(r) => r.chestIn[0]], ['chest'])),
  gloves: rows(gloveRowSchema, 'the glove chart').superRefine(inOrder([(r) => r.aroundIn], ['measurement'])),
})
export type SizeCharts = z.output<typeof sizeChartsSchema>

export const SIZE_CHART_LABELS: Record<SizeChartKey, string> = {
  women: 'Women’s clothing',
  menCoats: 'Men’s coats and tailoring',
  menKnitwear: 'Men’s knitwear',
  gloves: 'Gloves',
}

type TableBlock = Extract<Block, { type: 'table' }>

const range = ([a, b]: readonly [number, number]) => `${a}–${b}`

/** A size chart as the size guide page's table: caption, headings, rows and which columns are figures. */
export function sizeChartTable(charts: SizeCharts, chart: SizeChartKey, unit: 'cm' | 'in' = 'cm'): TableBlock {
  switch (chart) {
    case 'women':
      return unit === 'in'
        ? {
            type: 'table',
            caption: 'Women’s sizes, body measurements in inches',
            head: ['Size', 'UK and India', 'EU', 'Bust', 'Waist', 'Hip'],
            rows: charts.women.map((r) => [r.size, r.uk, r.eu, toHalfInch(r.bust), toHalfInch(r.waist), toHalfInch(r.hip)].map(String)),
            numeric: [false, true, true, true, true, true],
          }
        : {
            type: 'table',
            caption: 'Women’s sizes, body measurements in centimetres',
            head: ['Size', 'UK and India', 'EU', 'Bust', 'Waist', 'Hip'],
            rows: charts.women.map((r) => [r.size, r.uk, r.eu, r.bust, r.waist, r.hip].map(String)),
            numeric: [false, true, true, true, true, true],
          }
    case 'menCoats':
      return {
        type: 'table',
        caption: 'Men’s coat and jacket sizes',
        head: ['Size', 'Chest (in)', 'Chest (cm)', 'EU'],
        rows: charts.menCoats.map((r) => [r.size, r.chestIn, r.chestCm, r.eu].map(String)),
        numeric: [false, true, true, true],
      }
    case 'menKnitwear':
      return {
        type: 'table',
        caption: 'Men’s knitwear sizes',
        head: ['Size', 'Chest (in)', 'Chest (cm)'],
        rows: charts.menKnitwear.map((r) => [r.size, range(r.chestIn), range([inchesToCm(r.chestIn[0]), inchesToCm(r.chestIn[1])])]),
        numeric: [false, true, true],
      }
    case 'gloves':
      return {
        type: 'table',
        caption: 'Glove sizes',
        head: ['Size', 'Around the knuckles (in)', 'Around the knuckles (cm)'],
        rows: charts.gloves.map((r) => [r.size, r.aroundIn, r.aroundCm].map(String)),
        numeric: [false, true, true],
      }
  }
}
