/**
 * The size charts as a document (Catalogue, Size guide in the office): the women's chart, men's
 * coats and tailoring, men's knitwear and gloves, with checks that keep them readable (numbers,
 * each size once, ranges in order, measurements growing with the size). Each chart keeps its own
 * columns (the size finder and the line under the size buttons read them) and may have up to three
 * measurements staff add (`extra`: "Inside leg", in centimetres or inches), each a column after the
 * chart's own, with a number for every size (`more` on each row). `sizeChartTable()` turns a chart
 * into the table the size guide page shows, exactly as it was drawn from src/content before.
 */

import { z } from 'zod'
import { inchesToCm, toHalfInch } from '@/content/size-charts'
import type { Block, ShopState, SizeChartKey } from '@/content/types'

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

export const womenRowSchema = z.object({
  size,
  uk: whole('UK size', 0, 40),
  eu: whole('EU size', 20, 70),
  /** Body measurements in centimetres. */
  bust: whole('bust', 50, 200),
  waist: whole('waist', 40, 200),
  hip: whole('hip', 50, 200),
  more,
})

export const menCoatRowSchema = z.object({
  size,
  chestIn: measure('chest in inches', 20, 70),
  chestCm: whole('chest in centimetres', 50, 180),
  eu: whole('EU size', 30, 80),
  more,
})

export const menKnitwearRowSchema = z
  .object({
    size,
    /** From and to, in inches. */
    chestIn: z.tuple([measure('smallest chest', 20, 70), measure('largest chest', 20, 70)]),
    more,
  })
  .superRefine((row, ctx) => {
    if (row.chestIn[0] >= row.chestIn[1]) ctx.addIssue({ code: 'custom', path: ['chestIn', 1], message: `The chest for size ${row.size} must run from the smaller measurement to the larger.` })
  })

export const gloveRowSchema = z.object({
  size,
  aroundIn: measure('measurement in inches', 4, 14),
  aroundCm: whole('measurement in centimetres', 10, 36),
  more,
})

type WomenRow = z.output<typeof womenRowSchema>
type MenCoatRow = z.output<typeof menCoatRowSchema>
type KnitwearRow = z.output<typeof menKnitwearRowSchema>
type GloveRow = z.output<typeof gloveRowSchema>

/** The four charts, in the order the office lists them. */
export const SIZE_CHART_KEYS = ['women', 'menCoats', 'menKnitwear', 'gloves'] as const satisfies readonly SizeChartKey[]

/** How many measurements staff may add to one chart (the drawer has room for three more columns). */
export const EXTRA_MEASUREMENTS_MAX = 3

/** A measurement staff added to a chart: its name ("Inside leg") and whether it is in centimetres or inches. */
export const extraColumnSchema = z.object({
  label: z
    .string({ error: 'Name the measurement, for example Inside leg.' })
    .trim()
    .min(1, 'Name the measurement, for example Inside leg.')
    .max(24, 'Keep the name to 24 characters.')
    .refine((value) => !/[\r\n()]/.test(value), 'Write the name without brackets or line breaks: the unit is added for you.'),
  unit: z.enum(['cm', 'in'], { error: 'Choose centimetres or inches.' }),
})
export type ExtraColumn = z.output<typeof extraColumnSchema>

/** The columns each chart has of its own, which an added measurement may not repeat. */
const OWN_COLUMNS: Record<SizeChartKey, readonly string[]> = {
  women: ['size', 'uk and india', 'uk', 'eu', 'bust', 'waist', 'hip'],
  menCoats: ['size', 'chest', 'eu'],
  menKnitwear: ['size', 'chest'],
  gloves: ['size', 'around the knuckles'],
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

export const sizeChartsSchema = z
  .object({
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
    /** The measurements staff added to each chart, as columns after its own. */
    extra: z.object({ women: extraColumns, menCoats: extraColumns, menKnitwear: extraColumns, gloves: extraColumns }).optional(),
  })
  .superRefine(checkExtraColumns)

export type SizeCharts = z.output<typeof sizeChartsSchema>

export const SIZE_CHART_LABELS: Record<SizeChartKey, string> = {
  women: 'Women’s clothing',
  menCoats: 'Men’s coats and tailoring',
  menKnitwear: 'Men’s knitwear',
  gloves: 'Gloves',
}

type TableBlock = Extract<Block, { type: 'table' }>

const range = ([a, b]: readonly [number, number]) => `${a}–${b}`

/** A chart's own columns as the size guide page's table. */
function ownTable(charts: SizeCharts, chart: SizeChartKey, unit: 'cm' | 'in'): TableBlock {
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

/** An added measurement in a unit: "81", "32", "32.5" (inches to the nearest half, as a tape measure reads). */
export function extraValue(value: number | undefined, from: 'cm' | 'in', to: 'cm' | 'in'): string {
  if (value === undefined) return '—'
  if (from === to) return String(value)
  return String(to === 'in' ? toHalfInch(value) : inchesToCm(value))
}

/**
 * A chart's caption while the shop sells one side (SIDES.md §12.4): the side's name only told the
 * women's sizes from the men's, so with one side it goes ("Sizes, body measurements in centimetres",
 * "Coat and jacket sizes", "Knitwear sizes"). Null: the caption as built.
 */
function oneSideCaption(chart: SizeChartKey, unit: 'cm' | 'in', state: ShopState): string | null {
  if (state === 'women' && chart === 'women') return unit === 'in' ? 'Sizes, body measurements in inches' : 'Sizes, body measurements in centimetres'
  if (state === 'men' && chart === 'menCoats') return 'Coat and jacket sizes'
  if (state === 'men' && chart === 'menKnitwear') return 'Knitwear sizes'
  return null
}

/**
 * A size chart as the size guide page's table: caption, headings, rows and which columns are
 * figures, with the measurements staff added after the chart's own columns. The women's chart is
 * drawn in centimetres or inches, so its added measurements are given in that unit under their
 * name; the other charts name the unit beside each ("Sleeve (cm)").
 */
export function sizeChartTable(charts: SizeCharts, chart: SizeChartKey, unit: 'cm' | 'in' = 'cm', state: ShopState = 'both'): TableBlock {
  const own = ownTable(charts, chart, unit)
  const table = { ...own, caption: oneSideCaption(chart, unit, state) ?? own.caption }
  const columns = charts.extra?.[chart] ?? []
  if (!columns.length) return table
  const rows = charts[chart] as { more?: number[] }[]
  return {
    ...table,
    head: [...table.head, ...columns.map((column) => (chart === 'women' ? column.label : `${column.label} (${column.unit})`))],
    rows: table.rows.map((cells, index) => [...(Array.isArray(cells) ? cells : cells.cells), ...columns.map((column, at) => extraValue(rows[index]?.more?.[at], column.unit, chart === 'women' ? unit : column.unit))]),
    numeric: [...(table.numeric ?? []), ...columns.map(() => true)],
  }
}
