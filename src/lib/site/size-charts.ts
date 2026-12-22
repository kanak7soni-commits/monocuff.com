/**
 * The size charts as a document (Catalogue, Size guide in the office): shirts and T-shirts, with
 * checks that keep each readable (numbers, each size once, ranges in order, the Indian size and the
 * chests growing with the size). A chart's own columns are read by the size finder and the line under
 * the size buttons; staff may add up to three measurements to each (`extra`: "Collar", in centimetres
 * or inches), each a column after the chart's own, with a number for every size (`more` on each row).
 * `sizeChartTable()` turns a chart into the table the size guide page shows.
 */

import { z } from 'zod'
import { inchesToCm, sizeCharts as startingCharts, toHalfInch } from '@/content/size-charts'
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

/** A measurement staff added, one number for each size, in the order of the chart's `extra` columns. */
const more = z.array(z.number({ error: 'Enter a number, for example 81 or 81.5.' }).positive('Enter a measurement larger than 0.')).max(3).optional()

const rows = <T extends z.ZodTypeAny>(row: T, what: string) => z.array(row).min(1, `Keep at least one size in ${what}.`).max(12, `Keep ${what} to 12 sizes.`)

/**
 * One size of a chart, every measurement in centimetres: the Indian size (the chest in inches the
 * size is named for, "M (40)"), the body chest it fits from and to, and the garment's own chest all
 * round, length, shoulder and sleeve.
 */
const rowFields = (garment: 'shirt' | 'T-shirt') =>
  z.object({
    size,
    chestIn: whole('Indian size', 30, 70),
    fitsChestCm: z.tuple([whole('smallest chest', 60, 180), whole('largest chest', 60, 180)]),
    chestCm: measure(`${garment}’s chest`, 60, 200),
    lengthCm: measure('length', 40, 120),
    shoulderCm: measure('shoulder', 30, 70),
    sleeveCm: measure('sleeve', garment === 'shirt' ? 15 : 10, 90),
    more,
  })
type ChartRow = z.output<ReturnType<typeof rowFields>>

const chestRunsUp = (row: ChartRow, ctx: z.RefinementCtx) => {
  if (row.fitsChestCm[0] >= row.fitsChestCm[1]) ctx.addIssue({ code: 'custom', path: ['fitsChestCm', 1], message: `The chest for size ${row.size} must run from the smaller measurement to the larger.` })
}

/** A shirt buttons, so its chest is larger than any chest it is said to fit. */
export const shirtRowSchema = rowFields('shirt').superRefine((row, ctx) => {
  chestRunsUp(row, ctx)
  if (row.chestCm <= row.fitsChestCm[1]) ctx.addIssue({ code: 'custom', path: ['chestCm'], message: `The shirt’s chest for size ${row.size} must be larger than the largest chest it fits, or it will not button.` })
})

/** A T-shirt is knitted and stretches, so a close fit may measure less than the largest chest it fits, though never less than the smallest. */
export const tShirtRowSchema = rowFields('T-shirt').superRefine((row, ctx) => {
  chestRunsUp(row, ctx)
  if (row.chestCm < row.fitsChestCm[0]) ctx.addIssue({ code: 'custom', path: ['chestCm'], message: `The T-shirt’s chest for size ${row.size} must be at least the smallest chest it fits.` })
})

/** The charts, in the order the office lists them. */
export const SIZE_CHART_KEYS = ['shirts', 'tShirts'] as const satisfies readonly SizeChartKey[]

/** How many measurements staff may add to one chart (the drawer has room for three more columns). */
export const EXTRA_MEASUREMENTS_MAX = 3

/** A measurement staff added to a chart: its name ("Collar") and whether it is in centimetres or inches. */
export const extraColumnSchema = z.object({
  label: z
    .string({ error: 'Name the measurement, for example Collar.' })
    .trim()
    .min(1, 'Name the measurement, for example Collar.')
    .max(24, 'Keep the name to 24 characters.')
    .refine((value) => !/[\r\n()]/.test(value), 'Write the name without brackets or line breaks: the unit is added for you.'),
  unit: z.enum(['cm', 'in'], { error: 'Choose centimetres or inches.' }),
})
export type ExtraColumn = z.output<typeof extraColumnSchema>

/** The columns each chart has of its own, which an added measurement may not repeat. */
const OWN_COLUMNS: Record<SizeChartKey, readonly string[]> = {
  shirts: ['size', 'indian size', 'fits chest', 'chest', 'shirt chest', 'length', 'shoulder', 'sleeve'],
  tShirts: ['size', 'indian size', 'fits chest', 'chest', 't-shirt chest', 'length', 'shoulder', 'sleeve'],
}

/** The largest number an added measurement may hold, by its unit. */
const EXTRA_MAX = { cm: 300, in: 120 } as const

/**
 * The measurements staff added: each named once and not after one of the chart's own columns,
 * and a number for every size within reason, each problem on the field or cell that shows it.
 */
function checkExtraColumns(charts: { [K in SizeChartKey]: { size: string; more?: number[] }[] } & { extra?: Partial<Record<SizeChartKey, ExtraColumn[]>> }, ctx: z.RefinementCtx) {
  for (const key of SIZE_CHART_KEYS) {
    const columns = charts.extra?.[key] ?? []
    const seen = new Set<string>()
    columns.forEach((column, index) => {
      const name = column.label.toLowerCase()
      if (OWN_COLUMNS[key].includes(name)) ctx.addIssue({ code: 'custom', path: ['extra', key, index, 'label'], message: `${column.label} is already a column of this chart. Choose another name.` })
      else if (seen.has(name)) ctx.addIssue({ code: 'custom', path: ['extra', key, index, 'label'], message: `${column.label} is in this chart twice. Give each measurement its own name.` })
      seen.add(name)
    })
    charts[key].forEach((row, at) => {
      columns.forEach((column, index) => {
        const value = row.more?.[index]
        if (value === undefined) ctx.addIssue({ code: 'custom', path: [key, at, 'more', index], message: `Enter ${column.label.toLowerCase()} for size ${row.size}.` })
        else if (value > EXTRA_MAX[column.unit]) ctx.addIssue({ code: 'custom', path: [key, at, 'more', index], message: `Enter ${column.label.toLowerCase()} for size ${row.size} of ${EXTRA_MAX[column.unit]} ${column.unit} at most.` })
      })
    })
  }
}

const extraColumns = z.array(extraColumnSchema).max(EXTRA_MEASUREMENTS_MAX, `Add ${EXTRA_MEASUREMENTS_MAX} measurements at most to a chart.`).optional()

/** The Indian size, the chest a size fits and the garment's own chest all grow with the size. */
const growing = (garment: 'shirt' | 'T-shirt') =>
  inOrder<ChartRow>([
    { path: ['chestIn'], value: (r) => r.chestIn, name: 'The Indian size' },
    { path: ['fitsChestCm', 0], value: (r) => r.fitsChestCm[0], name: 'The chest', range: true },
    { path: ['chestCm'], value: (r) => r.chestCm, name: `The ${garment}’s chest` },
  ])

/**
 * The size charts document. A document stored before the shop had a T-shirt chart reads with the
 * starting one, so it still opens and saves; one stored before the shop sold shirts (its charts for
 * women, men's coats and knitwear, and gloves) no longer parses, so the shop reads the starting
 * charts in its place until staff save the size guide (src/server/site/stored.ts), and the seed
 * writes the new shape.
 */
export const sizeChartsSchema = z
  .object({
    shirts: rows(shirtRowSchema, 'the shirt chart').superRefine(growing('shirt')),
    tShirts: rows(tShirtRowSchema, 'the T-shirt chart').superRefine(growing('T-shirt')).default(() => structuredClone(startingCharts.tShirts)),
    /** The measurements staff added to each chart, as columns after its own. */
    extra: z.object({ shirts: extraColumns, tShirts: extraColumns }).optional(),
  })
  .superRefine(checkExtraColumns)

export type SizeCharts = z.output<typeof sizeChartsSchema>

export const SIZE_CHART_LABELS: Record<SizeChartKey, string> = {
  shirts: 'Shirts',
  tShirts: 'T-shirts',
}

/** What a chart measures, as its headings and captions name it. */
export const SIZE_CHART_GARMENTS: Record<SizeChartKey, string> = {
  shirts: 'Shirt',
  tShirts: 'T-shirt',
}

type TableBlock = Extract<Block, { type: 'table' }>

const range = ([a, b]: readonly [number, number]) => `${a}–${b}`

/** A chart's own columns as the size guide page's table, in centimetres or in inches to the nearest half. */
function ownTable(charts: SizeCharts, chart: SizeChartKey, unit: 'cm' | 'in'): TableBlock {
  const garment = SIZE_CHART_GARMENTS[chart]
  const length = (cm: number) => String(unit === 'in' ? toHalfInch(cm) : cm)
  return {
    type: 'table',
    caption: `${garment} sizes, measurements in ${unit === 'in' ? 'inches' : 'centimetres'}`,
    head: ['Size', 'Indian size', 'Fits chest', `${garment} chest`, 'Length', 'Shoulder', 'Sleeve'],
    rows: charts[chart].map((r) => [
      r.size,
      String(r.chestIn),
      unit === 'in' ? range([toHalfInch(r.fitsChestCm[0]), toHalfInch(r.fitsChestCm[1])]) : range(r.fitsChestCm),
      length(r.chestCm),
      length(r.lengthCm),
      length(r.shoulderCm),
      length(r.sleeveCm),
    ]),
    numeric: [false, true, true, true, true, true, true],
  }
}

/** An added measurement in a unit: "81", "32", "32.5" (inches to the nearest half, as a tape measure reads). */
export function extraValue(value: number | undefined, from: 'cm' | 'in', to: 'cm' | 'in'): string {
  if (value === undefined) return '—'
  if (from === to) return String(value)
  return String(to === 'in' ? toHalfInch(value) : inchesToCm(value))
}

/**
 * A size chart as the size guide page's table: caption, headings, rows and which columns are
 * figures, with the measurements staff added after the chart's own columns, given in the unit the
 * table is drawn in under their name.
 */
export function sizeChartTable(charts: SizeCharts, chart: SizeChartKey, unit: 'cm' | 'in' = 'cm'): TableBlock {
  const table = ownTable(charts, chart, unit)
  const columns = charts.extra?.[chart] ?? []
  if (!columns.length) return table
  const rows = charts[chart]
  return {
    ...table,
    head: [...table.head, ...columns.map((column) => column.label)],
    rows: table.rows.map((cells, index) => [...(Array.isArray(cells) ? cells : cells.cells), ...columns.map((column, at) => extraValue(rows[index]?.more?.[at], column.unit, unit))]),
    numeric: [...(table.numeric ?? []), ...columns.map(() => true)],
  }
}
