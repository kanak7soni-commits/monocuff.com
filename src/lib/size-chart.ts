/**
 * The size guide as data: the line under the size buttons once a size is chosen, the summary line
 * before, the size guide table in centimetres or inches, how each point is measured, and Find your
 * size (a recommendation from the size usually worn and the fit preferred). The Indian size and the
 * chest each size fits come from the product's own chart, shirts or T-shirts, as edited in the
 * office (Catalogue, Size guide; `getSizeCharts()`, passed down by the product page as
 * `SizeHelp.charts`), the same figures as /help/size-guide; without it, the starting charts of
 * src/content/size-charts.ts. The garment's own measurements, laid flat, come from each product.
 */

import { sizeCharts as startingCharts } from '@/content/size-charts'
import type { SizeChartKey } from '@/content/types'
import { nameInSentence } from './listing'
import { cmToHalfInch, formatInches, halfInches, heightLabel, isAddedChart, ONE_SIZE, type AddedChartKey, type SizeSystem } from './sizes'
import { STARTING_LOW_STOCK } from './product-display'

export { cmToHalfInch, formatInches }

/** A measurement staff added to a chart (Catalogue, Size guide): its name and unit. */
export interface AddedMeasurement {
  label: string
  unit: 'cm' | 'in'
}

/** One size of a chart: the Indian size, the body chest it fits and the garment's own measurements, in centimetres. */
export interface BodyChartRow {
  size: string
  chestIn: number
  fitsChestCm: readonly [number, number]
  chestCm: number
  lengthCm: number
  shoulderCm: number
  sleeveCm: number
  more?: readonly number[]
}

/**
 * The size charts (the shape of src/lib/site/size-charts.ts's `SizeCharts`): one for each kind of
 * garment, each row with the numbers of the measurements staff added (`more`, in the order of `extra`).
 */
export interface BodyCharts extends Record<SizeChartKey, readonly BodyChartRow[]> {
  extra?: Partial<Record<SizeChartKey, readonly AddedMeasurement[] | undefined>>
  /** The charts the owner added, for other garments. */
  added?: readonly AddedChart[]
}

/** One column of an added chart: its name, and what it is measured in ('none' for a size by another name, "UK size"). */
export interface AddedChartColumn {
  label: string
  unit: 'cm' | 'in' | 'none'
}

/** One measurement of an added chart, or a range ("98 to 102"), in its column's unit. */
export type AddedChartValue = number | readonly [number, number]

/** A size chart the owner added (Catalogue, Size guide): a garment's sizes and the measurements named for it. */
export interface AddedChart {
  key: AddedChartKey
  /** "Kurta sizes" */
  name: string
  /** The drawing beside How to measure; null for none. */
  drawing: 'shirt' | null
  /** How to measure, in the owner's words. */
  note?: string
  columns: readonly AddedChartColumn[]
  sizes: readonly { size: string; values: readonly AddedChartValue[] }[]
}

/** The added chart a size system names, if there is one. */
export function addedChart(system: SizeSystem, charts: Pick<BodyCharts, 'added'>): AddedChart | null {
  return isAddedChart(system) ? (charts.added?.find((chart) => chart.key === system) ?? null) : null
}

/** An added chart's figure in a unit: "98", "98–102" in centimetres, "38½–40" in inches; a size by another name as it is. */
export function addedValue(value: AddedChartValue | undefined, from: AddedChartColumn['unit'], to: Unit, between = '–', inches: (value: number) => string = formatInches): string {
  if (value === undefined) return MISSING
  const one = (n: number) => {
    if (from === 'none' || (from === 'cm' && to === 'cm')) return String(n)
    if (to === 'cm') return formatMeasure(n * CM_PER_INCH, 'cm')
    return inches(from === 'in' ? Math.round(n * 2) / 2 : cmToHalfInch(n))
  }
  return typeof value === 'number' ? one(value) : `${one(value[0])}${between}${one(value[1])}`
}

/** The letters of the shirt drawing (src/lib/drawings/shirt-flat.ts) and what each marks. */
const DRAWN = { chest: 'A', length: 'B', sleeve: 'C', shoulder: 'D' } as const

/** The letter an added chart's column has on its drawing: "Kurta length" is B. Each letter once, for its first column. */
export function drawnPoints(chart: AddedChart): (string | undefined)[] {
  const taken = new Set<string>()
  return chart.columns.map((column) => {
    if (chart.drawing !== 'shirt' || column.unit === 'none') return undefined
    const words = column.label.toLowerCase().split(/[^a-z]+/)
    // "Fits chest" is measured on the body, not on the garment.
    if (words.includes('fits') || words.includes('body')) return undefined
    const point = Object.entries(DRAWN).find(([word]) => words.includes(word))?.[1]
    if (!point || taken.has(point)) return undefined
    taken.add(point)
    return point
  })
}

/** The chart a size system reads; one size has none. */
export const CHART_OF: Partial<Record<SizeSystem, SizeChartKey>> = {
  shirt: 'shirts',
  't-shirt': 'tShirts',
}

/** The rows of a size system's chart, smallest size first; none for one size. */
export function chartRows(system: SizeSystem, charts: BodyCharts = STARTING_BODY_CHARTS): readonly BodyChartRow[] {
  const key = CHART_OF[system]
  return key ? charts[key] : []
}

/** The chart's sizes in order: where a new product starts, and how the size filter is ordered. */
export function chartSizes(system: SizeSystem, charts: BodyCharts = STARTING_BODY_CHARTS): string[] {
  return (addedChart(system, charts)?.sizes ?? chartRows(system, charts)).map((row) => row.size)
}

const chartRow = (system: SizeSystem, size: string, charts: BodyCharts) => chartRows(system, charts).find((row) => row.size === size)

/** The Indian size of a size, the chest in inches it is named for, from the live chart; null when the chart does not have the size. */
export function indianSize(system: SizeSystem, size: string, charts: BodyCharts): number | null {
  return chartRow(system, size, charts)?.chestIn ?? null
}

/**
 * How a chosen size reads in the bag, on orders and in returns: "Size M (40)", "Size 4XL" for a size
 * the chart does not have, "One size". The number is the live chart's (Catalogue, Size guide); an
 * order keeps the words it was placed with (`order_lines.size_label`).
 */
export function sizeLabel(system: SizeSystem, size: string, charts: BodyCharts): string {
  if (system === 'one-size' || /^one size$/i.test(size)) return 'One size'
  const indian = indianSize(system, size, charts)
  return indian ? `Size ${size} (${indian})` : `Size ${size}`
}

/**
 * The size as the bag and an order write it for a product sold in packs (`details.piecesInPack`): "Size
 * M (40), pack of 3"; "Pack of 3" for one that comes in one size. The order keeps these words, so its
 * summary, messages and invoice all say what one of the item is.
 */
export function packedSizeLabel(label: string, piecesInPack: number | undefined): string {
  if (!piecesInPack) return label
  return label === ONE_SIZE ? `Pack of ${piecesInPack}` : `${label}, pack of ${piecesInPack}`
}

/** The measurements staff added to a system's chart, with each size's value in centimetres. */
function addedMeasurements(system: SizeSystem, charts: BodyCharts): { label: string; cmBySize: Record<string, number> }[] {
  const key = CHART_OF[system]
  if (!key) return []
  const rows = charts[key]
  return (charts.extra?.[key] ?? []).map((column, index) => ({
    label: column.label,
    cmBySize: Object.fromEntries(
      rows.flatMap((row) => {
        const value = row.more?.[index]
        return value === undefined ? [] : [[row.size, column.unit === 'in' ? value * 2.54 : value]]
      }),
    ),
  }))
}

/**
 * A product's own measurements as its size chart gives them, laid flat, for the sizes the chart has:
 * half the garment's chest, its length, sleeve and shoulder, lettered as on the technical drawings.
 */
export function chartMeasurements(system: SizeSystem, sizes: readonly string[], charts: BodyCharts): GarmentMeasurement[] {
  const rows = chartRows(system, charts).filter((row) => sizes.includes(row.size))
  if (!rows.length) return []
  const bySize = (value: (row: BodyChartRow) => number) => Object.fromEntries(rows.map((row) => [row.size, value(row)]))
  return [
    { label: 'Chest, laid flat', point: 'A', bySize: bySize((r) => Math.round(r.chestCm * 5) / 10) },
    { label: system === 't-shirt' ? 'Length, from the shoulder' : 'Length, centre back', point: 'B', bySize: bySize((r) => r.lengthCm) },
    { label: 'Sleeve, from the shoulder seam', point: 'C', bySize: bySize((r) => r.sleeveCm) },
    { label: 'Shoulder, seam to seam', point: 'D', bySize: bySize((r) => r.shoulderCm) },
  ]
}

/** The charts the shop started with, for callers without the live ones (the styleguide, tests). */
export const STARTING_BODY_CHARTS: BodyCharts = startingCharts

export type Unit = 'cm' | 'in'

/** A garment measurement from the product: centimetres by size, against a point on the flat. */
export interface GarmentMeasurement {
  /** "Chest, measured flat" */
  label: string
  /** "A" to "D", as marked on the technical drawing. */
  point: string
  bySize: Record<string, number>
}

const CM_PER_INCH = 2.54
const MISSING = '—'

/** Clothing is bought in inches in India, shirts and T-shirts by the chest, so the guide opens in inches; centimetres are a tap away. */
export function defaultUnit(system: SizeSystem): Unit {
  return system === 'one-size' ? 'cm' : 'in'
}

export function inchesToCm(inches: number): number {
  return Math.round(inches * CM_PER_INCH)
}

/**
 * A measurement held in centimetres, written in the chosen unit (no unit name). Centimetres keep
 * a half, as the shirt chart and the products' own measurements do (a 44.5 cm shoulder), so the
 * drawer and the size guide page give the same figure.
 */
export function formatMeasure(cm: number, unit: Unit): string {
  return unit === 'cm' ? String(Math.round(cm * 2) / 2) : halfInches(cm)
}

/**
 * A product's note as the guide is read: written in centimetres, as every measurement of a product is, and
 * read in inches with the table above it. "The shirt is 5 to 9 cm bigger around the chest" → "The shirt is
 * 2 to 3½ inches bigger around the chest". A note that gives inches of its own stays as written.
 */
export function noteInUnit(note: string, unit: Unit): string {
  if (unit === 'cm' || /[\d½]\s?(?:in|inch|inches)\b/i.test(note)) return note
  return note.replace(/(\d+(?:\.\d+)?)(?: ?(to|and|–|-) ?(\d+(?:\.\d+)?))? ?cm\b/g, (_, from: string, between: string | undefined, to: string | undefined) => {
    const [a, b] = [halfInches(Number(from)), to === undefined ? null : halfInches(Number(to))]
    const last = b ?? a
    const inches = last === '1' || last === '½' ? 'inch' : 'inches'
    if (b === null || a === b) return `${a} ${inches}`
    return `${a}${between === 'to' || between === 'and' ? ` ${between} ` : '–'}${b} ${inches}`
  })
}

/**
 * The line under the size buttons once a size is chosen, from the product's chart:
 * "M (40) fits a chest of 38½ to 40 in (98 to 102 cm)."; from a chart the owner added, what it says
 * first: "Size M: fits waist 31 to 32½ in, length 40 in." Null for a size the chart does not have.
 */
export function conversionLine(system: SizeSystem, size: string, charts: BodyCharts = STARTING_BODY_CHARTS): string | null {
  const own = addedChart(system, charts)
  if (own) {
    const row = own.sizes.find((s) => s.size === size)
    if (!row) return null
    const said = own.columns.slice(0, 3).map((column, index) => `${nameInSentence(column.label)} ${addedValue(row.values[index], column.unit, 'in', ' to ')}${column.unit === 'none' ? '' : ' in'}`)
    return `Size ${size}: ${said.join(', ')}.`
  }
  const row = chartRow(system, size, charts)
  if (!row) return null
  const [a, b] = row.fitsChestCm
  return `${size} (${row.chestIn}) fits a chest of ${halfInches(a)} to ${halfInches(b)} in (${a} to ${b} cm).`
}

/**
 * The line under the size buttons before a size is chosen: "Sizes S (38) to 3XL (48) fit a chest of
 * 36½ to 48 in." Null when the first or last size is not in the chart.
 */
export function sizeRangeLine(system: SizeSystem, sizes: readonly string[], charts: BodyCharts = STARTING_BODY_CHARTS): string | null {
  const first = sizes[0]
  const last = sizes.at(-1)
  if (!first || !last) return null
  const a = chartRow(system, first, charts)
  const b = chartRow(system, last, charts)
  if (!a || !b) return null
  if (a === b) return conversionLine(system, first, charts)
  return `Sizes ${first} (${a.chestIn}) to ${last} (${b.chestIn}) fit a chest of ${halfInches(a.fitsChestCm[0])} to ${halfInches(b.fitsChestCm[1])} in.`
}

/** "The model is 5 ft 10 in (177 cm) and wears size S." */
export function modelNote(model: { heightCm: number; size: string } | null | undefined): string | null {
  if (!model) return null
  return `The model is ${heightLabel(model.heightCm)}${model.size === ONE_SIZE ? '' : ` and wears size ${model.size}`}.`
}

/* ───────────────────────── The size guide table ───────────────────────── */

export interface SizeGuideColumn {
  label: string
  /** The letter on the technical drawing, for garment measurements. */
  point?: string
  /** Figures are right-aligned in tabular numerals. */
  numeric: boolean
}

export interface SizeGuideTable {
  /** "All measurements in centimetres" */
  caption: string
  /** Whether it may be read in centimetres or in inches (an added chart may hold nothing measured). */
  measured: boolean
  /** Column groups over the header ("Body measurements", "Shirt measurements, laid flat"); null when there is one group. */
  groups: { label: string; span: number }[] | null
  columns: SizeGuideColumn[]
  rows: { size: string; cells: string[] }[]
}

export interface SizeGuideInput {
  system: SizeSystem
  /** The product's sizes, in order. Defaults to every size in the chart. */
  sizes?: readonly string[]
  measurements?: readonly GarmentMeasurement[] | null
  unit: Unit
  /** "Shirt": heads the garment group as "Shirt measurements, laid flat". */
  garment?: string
  /** The live size charts (Catalogue, Size guide); the starting ones when left out. */
  charts?: BodyCharts
}

/** "Chest, measured flat" → "Chest"; "Shoulder width" → "Shoulder". */
export function garmentColumnLabel(label: string): string {
  const word = label.split(/[\s,]+/)[0] ?? label
  return word.charAt(0).toUpperCase() + word.slice(1)
}

/** Leading columns (the size and its Indian size) and the body chest it fits, for one size. */
function bodyPart(system: SizeSystem, size: string, unit: Unit, charts: BodyCharts): { lead: string[]; body: string[] } {
  if (!CHART_OF[system]) return { lead: [size], body: [] }
  const r = chartRow(system, size, charts)
  if (!r) return { lead: [size, MISSING], body: [MISSING] }
  const [a, b] = r.fitsChestCm
  return { lead: [size, String(r.chestIn)], body: [`${formatMeasure(a, unit)}–${formatMeasure(b, unit)}`] }
}

function headings(system: SizeSystem): { lead: string[]; body: string[] } {
  return CHART_OF[system] ? { lead: ['Size', 'Indian size'], body: ['Fits chest'] } : { lead: ['Size'], body: [] }
}

/**
 * The size guide table for a product: its sizes with their Indian equivalents, the body
 * measurements each size fits, and the garment's own measurements laid flat. Null for one-size
 * products, which have nothing to chart.
 */
export function sizeGuideTable({ system, sizes, measurements, unit, garment = 'Garment', charts = STARTING_BODY_CHARTS }: SizeGuideInput): SizeGuideTable | null {
  if (system === 'one-size') return null
  const order = sizes?.length ? [...sizes] : chartSizes(system, charts)
  if (!order.length) return null
  const garmentRows = (measurements ?? []).filter((m) => order.some((size) => m.bySize[size] != null))
  const flatColumns = garmentRows.map((m): SizeGuideColumn => ({ label: garmentColumnLabel(m.label), point: m.point, numeric: true }))
  const flatCells = (size: string) =>
    garmentRows.map((m) => {
      const cm = m.bySize[size]
      return cm == null ? MISSING : formatMeasure(cm, unit)
    })
  const caption = unit === 'cm' ? 'All measurements in centimetres' : 'All measurements in inches'

  const chart = addedChart(system, charts)
  if (chart) {
    // The product's own measurements, when it has them, are the ones lettered on the drawing.
    const points = garmentRows.length ? [] : drawnPoints(chart)
    const measured = garmentRows.length > 0 || chart.columns.some((column) => column.unit !== 'none')
    return {
      caption: measured ? caption : chart.name,
      measured,
      groups: garmentRows.length
        ? [
            { label: '', span: 1 },
            { label: chart.name, span: chart.columns.length },
            { label: `${garment} measurements, laid flat`, span: garmentRows.length },
          ]
        : null,
      columns: [{ label: 'Size', numeric: false }, ...chart.columns.map((column, index) => ({ label: column.label, point: points[index], numeric: true })), ...flatColumns],
      rows: order.map((size) => {
        const values = chart.sizes.find((s) => s.size === size)?.values ?? []
        return { size, cells: [size, ...chart.columns.map((column, index) => addedValue(values[index], column.unit, unit)), ...flatCells(size)] }
      }),
    }
  }

  const own = headings(system)
  // The measurements staff added follow the chart's own body measurements, in the unit shown.
  const added = addedMeasurements(system, charts)
  const head = { lead: own.lead, body: [...own.body, ...added.map((m) => m.label)] }

  const columns: SizeGuideColumn[] = [
    ...head.lead.map((label, i) => ({ label, numeric: i > 0 })),
    ...head.body.map((label) => ({ label, numeric: true })),
    ...flatColumns,
  ]

  const rows = order.map((size) => {
    const part = bodyPart(system, size, unit, charts)
    const more = added.map((m) => (m.cmBySize[size] == null ? MISSING : formatMeasure(m.cmBySize[size]!, unit)))
    return { size, cells: [...part.lead, ...part.body, ...more, ...flatCells(size)] }
  })

  const groups = garmentRows.length
    ? [
        { label: '', span: head.lead.length },
        { label: 'Body measurements', span: head.body.length },
        { label: `${garment} measurements, laid flat`, span: garmentRows.length },
      ]
    : null

  return {
    caption,
    measured: true,
    groups,
    columns,
    rows,
  }
}

/* ───────────────────────── How to measure ───────────────────────── */

export interface MeasureNote {
  name: string
  text: string
}

/** How each lettered point on the drawing is measured on the garment laid flat (SizeGuide board). */
const POINT_NOTES: Record<string, string> = {
  chest: 'across the front, from armpit to armpit.',
  // True of a full sleeve and a half one, which has no cuff.
  sleeve: 'from the shoulder seam to the end of the sleeve.',
  shoulder: 'straight across the back, from one shoulder seam to the other.',
  waist: 'straight across the waistband.',
  hip: 'straight across, at the widest point.',
  hem: 'straight across the hem.',
}

/**
 * "Chest: across the front, from armpit to armpit." for a garment measurement's label; null for
 * a measurement this guide does not describe, which is then shown by its own label.
 */
export function measurePointNote(label: string): MeasureNote | null {
  const name = garmentColumnLabel(label)
  const key = name.toLowerCase()
  if (key === 'sleeve' && /\bhem\b/i.test(label)) return { name, text: 'from the shoulder seam to the hem of the sleeve.' }
  if (key === 'length') {
    return {
      name,
      text: /centre back/i.test(label)
        ? 'from the centre back of the collar to the hem.'
        : 'from the top of the shoulder, beside the collar, to the hem.',
    }
  }
  const text = POINT_NOTES[key]
  return text ? { name, text } : null
}

/** How to take the body measurement a size system is charted by (wording as /help/size-guide). */
export function bodyMeasureNotes(system: SizeSystem): MeasureNote[] {
  if (!CHART_OF[system]) return []
  return [
    {
      name: 'Chest',
      text: 'around the fullest part of the chest, under the arms and across the shoulder blades, with the tape level.',
    },
  ]
}

/* ───────────────────────── Find your size ───────────────────────── */

/** How the shopper likes a piece to fit, from the size finder (SizeGuide board). */
export type FitPreference = 'closer' | 'regular' | 'relaxed'

export const FIT_PREFERENCES: { value: FitPreference; label: string }[] = [
  { value: 'closer', label: 'Slim' },
  { value: 'regular', label: 'Regular' },
  { value: 'relaxed', label: 'Relaxed' },
]

export interface HeightBand {
  id: string
  /** "5 ft 5 in to 5 ft 7 in (165 to 170 cm)" */
  label: string
  /** The middle of the band, used for the length estimate. */
  cm: number
}

/** Height bands in feet and inches first, with centimetres in brackets (DESIGN.md §12). */
export const HEIGHT_BANDS: HeightBand[] = [
  { id: 'under-160', label: 'Under 5 ft 3 in (160 cm)', cm: 156 },
  { id: '160-165', label: '5 ft 3 in to 5 ft 5 in (160 to 165 cm)', cm: 162.5 },
  { id: '165-170', label: '5 ft 5 in to 5 ft 7 in (165 to 170 cm)', cm: 167.5 },
  { id: '170-175', label: '5 ft 7 in to 5 ft 9 in (170 to 175 cm)', cm: 172.5 },
  { id: '175-180', label: '5 ft 9 in to 5 ft 11 in (175 to 180 cm)', cm: 177.5 },
  { id: '180-185', label: '5 ft 11 in to 6 ft 1 in (180 to 185 cm)', cm: 182.5 },
  { id: '185-190', label: '6 ft 1 in to 6 ft 3 in (185 to 190 cm)', cm: 187.5 },
  { id: 'over-190', label: 'Over 6 ft 3 in (190 cm)', cm: 193 },
]

/** The band the finder starts on: the middle of the usual range for men's sizes. */
export function defaultHeightBand(): HeightBand {
  return HEIGHT_BANDS.find((band) => band.id === '175-180')!
}

/** Letter sizes in wearing order, one step apart. */
const LETTERS = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', '4XL', '5XL', '6XL']

/** Whether each size is one step larger than the size before: S to 3XL, or numbers that grow. "M" and "M Tall" are not. */
function onScale(sizes: readonly string[]): boolean {
  const places = sizes.map((size) => (/^\d+$/.test(size) ? Number(size) : LETTERS.indexOf(size.toUpperCase().replace(/^2XL$/, 'XXL'))))
  const letters = sizes.every((size) => !/^\d+$/.test(size))
  return (letters || sizes.every((size) => /^\d+$/.test(size))) && places.every((place, index) => place >= 0 && (index === 0 || place > places[index - 1]!))
}

/** Whether a size system has a scale to step along: shirt and T-shirt sizes do, one size does not, and a chart the owner added does when its sizes are letters or numbers in order. */
export function hasSizeFinder(system: SizeSystem, sizes: readonly string[]): boolean {
  return sizes.length > 1 && (CHART_OF[system] !== undefined || (isAddedChart(system) && onScale(sizes)))
}

/** The sizes a shopper can say they usually wear, each with its Indian size beneath ("M", "40"). */
export function usualSizeOptions(system: SizeSystem, sizes: readonly string[], charts: BodyCharts = STARTING_BODY_CHARTS): { size: string; note: string | null }[] {
  return sizes.map((size) => {
    const row = chartRow(system, size, charts)
    return { size, note: row ? String(row.chestIn) : null }
  })
}

export interface SizeRecommendation {
  /** The size to choose. */
  size: string
  /** "We recommend size S.", "We recommend size M. Only 2 left.", "Size L is sold out, so we recommend size XL for a slightly looser fit." */
  title: string
  /** The size is right and sold out, with no other near enough: choosing it offers Notify me. */
  soldOut?: true
  /** The size is right and the colour shown does not come in it, with no other near enough: another colour does. */
  otherColour?: true
}

/**
 * Whether a garment is cut relaxed, by its fit as the product page gives it: "Relaxed, boxy fit. We recommend
 * your usual size, or one size down for a closer fit." The usual size is then the relaxed fit already.
 */
export function cutRelaxed(fitNote: string | null | undefined): boolean {
  const [fit = ''] = (fitNote ?? '').split(/[.!?]/)
  return /\b(relaxed|loose|oversized|boxy)\b/i.test(fit) && !/\b(regular|slim|tailored)\b/i.test(fit)
}

/**
 * The size finder: the size the shopper usually wears, one size down for a closer fit or one up for a
 * relaxed fit (the usual size in a garment cut relaxed), kept within the product's sizes. When that size is
 * sold out, or the colour shown does not come in it, the one beside it takes its place, with how it fits: the
 * usual size, or one larger, never one smaller than the shopper wears, nor a looser one for a shopper of the
 * smallest size who asked for a closer fit. With neither in stock it still names the right size, and why it
 * cannot be had. Null when nothing is left in any size. `stock` is by size for the colour shown; without it
 * every size counts as available.
 */
export function recommendSize({
  sizes,
  usual,
  fit,
  relaxedCut = false,
  stock,
  offered = sizes,
  lowSize = STARTING_LOW_STOCK.size,
}: {
  sizes: readonly string[]
  usual: string
  fit: FitPreference
  /** The garment itself is cut relaxed (`cutRelaxed`). */
  relaxedCut?: boolean
  stock?: Readonly<Record<string, number>> | null
  /** Those of the sizes that the colour shown comes in; all of them when left out. */
  offered?: readonly string[]
  /** "Only 2 left." from this many left in the size (0: never said). */
  lowSize?: number
}): SizeRecommendation | null {
  const from = sizes.indexOf(usual)
  if (from < 0) return null
  const shift = fit === 'closer' ? -1 : fit === 'relaxed' && !relaxedCut ? 1 : 0
  const ideal = Math.min(sizes.length - 1, Math.max(0, from + shift))
  const made = (index: number) => offered.includes(sizes[index]!)
  const left = (index: number) => (!made(index) ? 0 : stock ? Math.max(0, stock[sizes[index]!] ?? 0) : Infinity)
  const lowNote = (index: number) => {
    const count = left(index)
    return count <= lowSize ? ` Only ${count} left.` : ''
  }

  if (left(ideal) > 0) {
    return { size: sizes[ideal]!, title: `We recommend size ${sizes[ideal]}.${lowNote(ideal)}` }
  }
  if (sizes.every((_, index) => left(index) <= 0)) return null
  const next = ideal === from ? from + 1 : from
  if (next < sizes.length && left(next) > 0 && !(fit === 'closer' && next > from)) {
    return {
      size: sizes[next]!,
      title: `Size ${sizes[ideal]} is ${made(ideal) ? 'sold out' : 'not available in this colour'}, so we recommend size ${sizes[next]} for a slightly ${next > ideal ? 'looser' : 'closer'} fit.${lowNote(next)}`,
    }
  }
  if (!made(ideal)) return { size: sizes[ideal]!, title: `We recommend size ${sizes[ideal]}, which is not available in this colour.`, otherColour: true }
  return { size: sizes[ideal]!, title: `We recommend size ${sizes[ideal]}, which is currently sold out in this colour.`, soldOut: true }
}

/** The garment's length (point B, "Length from the shoulder"), if the product gives one. */
export function garmentLength(measurements: readonly GarmentMeasurement[] | null | undefined): GarmentMeasurement | null {
  return measurements?.find((m) => /^length\b/i.test(m.label.trim())) ?? null
}

/*
 * Body proportions for the length estimate, as fractions of height: the base of the neck, where
 * a garment's length is measured from, and the knee. Average adult proportions; the estimate is
 * rounded and worded as "about".
 */
const NECK_BASE = 0.85
const KNEE = 0.285
/** A hem closer to the floor than this reaches the ankle and wants shortening. */
const ANKLE_CLEARANCE = 9
/** Where a shortened hem should sit, above the floor. */
const SHORTENED_HEM = 12

function lengthIn(cm: number, unit: Unit): string {
  return unit === 'cm' ? `${Math.max(1, Math.round(cm))} cm` : `${formatInches(Math.max(0.5, cmToHalfInch(cm)))} in`
}

/**
 * Where a long garment will fall on someone of this height: "It will finish just below your knee.",
 * "It will fall about 23 cm below your knee, at the lower calf.", "It will reach your ankle. We
 * suggest shortening the hem by about 4 cm." Null for a shirt, which finishes well above the knee,
 * where the knee is no guide: the size guide asks for a height only for a garment long enough (a
 * kurta, say, should the owner add one).
 */
export function lengthNote({ lengthCm, heightCm, unit }: { lengthCm: number; heightCm: number; unit: Unit }): string | null {
  const hem = NECK_BASE * heightCm - lengthCm
  const knee = KNEE * heightCm
  const below = knee - hem
  if (below < -20) return null
  if (hem < ANKLE_CLEARANCE) {
    return `It will reach your ankle. We suggest shortening the hem by about ${lengthIn(SHORTENED_HEM - hem, unit)}.`
  }
  if (below < -3) return `It will finish about ${lengthIn(-below, unit)} above your knee.`
  if (below <= 3) return 'It will finish at your knee.'
  if (below < 10) return 'It will finish just below your knee.'
  // Down the calf, as a share of the way from the floor to the knee.
  const rise = hem / knee
  const where = rise > 0.75 ? 'at the upper calf' : rise > 0.55 ? 'at mid-calf' : rise > 0.3 ? 'at the lower calf' : 'just above the ankle'
  return `It will fall about ${lengthIn(below, unit)} below your knee, ${where}.`
}
