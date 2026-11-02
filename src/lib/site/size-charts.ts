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

/** A column that must grow from each size to the next: where its cell is, its value, and what it is called ("Bust", "Chest in inches"). */
interface Growing<Row> {
  /** The cell's path within the row: 'bust', or ['chestIn', 0]. */
  path: readonly (string | number)[]
  value: (row: Row) => number
  /** Starts a sentence: "Bust for size M must be larger than for size S." */
  name: string
  /** For a range, the sentence says it must start higher. */
  range?: boolean
}

/**
 * Each size once, and every growing column larger from each size to the next, each problem on the
 * cell that shows it: "Bust for size M must be larger than for size S."
 */
function inOrder<Row extends { size: string }>(columns: readonly Growing<Row>[]) {
  return (rows: Row[], ctx: z.RefinementCtx) => {
    const seen = new Set<string>()
    rows.forEach((row, index) => {
      if (seen.has(row.size)) ctx.addIssue({ code: 'custom', path: [index, 'size'], message: `Size ${row.size} is in the chart twice. Give each size its own name.` })
      seen.add(row.size)
      if (index === 0) return
      const before = rows[index - 1]!
      for (const column of columns) {
        const [now, then] = [column.value(row), column.value(before)]
        if (!Number.isFinite(now) || !Number.isFinite(then) || now > then) continue
        ctx.addIssue({
          code: 'custom',
          path: [index, ...column.path],
          message: column.range ? `${column.name} for size ${row.size} must start higher than for size ${before.size}.` : `${column.name} for size ${row.size} must be larger than for size ${before.size}.`,
        })
      }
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

export const menKnitwearRowSchema = z
  .object({
    size,
    /** From and to, in inches. */
    chestIn: z.tuple([measure('smallest chest', 20, 70), measure('largest chest', 20, 70)]),
  })
  .superRefine((row, ctx) => {
    if (row.chestIn[0] >= row.chestIn[1]) ctx.addIssue({ code: 'custom', path: ['chestIn', 1], message: `The chest for size ${row.size} must run from the smaller measurement to the larger.` })
  })

export const gloveRowSchema = z.object({
  size,
  aroundIn: measure('measurement in inches', 4, 14),
  aroundCm: whole('measurement in centimetres', 10, 36),
})

type WomenRow = z.output<typeof womenRowSchema>
type MenCoatRow = z.output<typeof menCoatRowSchema>
type KnitwearRow = z.output<typeof menKnitwearRowSchema>
type GloveRow = z.output<typeof gloveRowSchema>

export const sizeChartsSchema = z.object({
  women: rows(womenRowSchema, 'the women’s chart').superRefine(
    inOrder<WomenRow>([
      { path: ['uk'], value: (r) => r.uk, name: 'The UK size' },
      { path: ['eu'], value: (r) => r.eu, name: 'The EU size' },
      { path: ['bust'], value: (r) => r.bust, name: 'Bust' },
      { path: ['waist'], value: (r) => r.waist, name: 'Waist' },
      { path: ['hip'], value: (r) => r.hip, name: 'Hip' },
    ]),
  ),
  menCoats: rows(menCoatRowSchema, 'the men’s coat chart').superRefine(
    inOrder<MenCoatRow>([
      { path: ['chestIn'], value: (r) => r.chestIn, name: 'Chest in inches' },
      { path: ['chestCm'], value: (r) => r.chestCm, name: 'Chest in centimetres' },
      { path: ['eu'], value: (r) => r.eu, name: 'The EU size' },
    ]),
  ),
  menKnitwear: rows(menKnitwearRowSchema, 'the men’s knitwear chart').superRefine(inOrder<KnitwearRow>([{ path: ['chestIn', 0], value: (r) => r.chestIn[0], name: 'The chest', range: true }])),
  gloves: rows(gloveRowSchema, 'the glove chart').superRefine(
    inOrder<GloveRow>([
      { path: ['aroundIn'], value: (r) => r.aroundIn, name: 'The measurement in inches' },
      { path: ['aroundCm'], value: (r) => r.aroundCm, name: 'The measurement in centimetres' },
    ]),
  ),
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
