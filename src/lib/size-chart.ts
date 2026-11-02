/**
 * The size guide as data: conversion lines under the size buttons, the summary line before a
 * size is chosen, the size guide table in centimetres or inches, how each point is measured, and
 * Find your size (a recommendation from the size usually worn and the fit preferred, and where a
 * long garment falls for a height). Body measurements come from the size charts as edited in the
 * office (Catalogue, Size guide; `getSizeCharts()`, passed down by the product page as
 * `SizeHelp.charts`), the same figures as /help/size-guide; without them, the starting charts of
 * src/content/size-charts.ts. Garment measurements come from each product.
 */

import { sizeCharts as startingCharts } from '@/content/size-charts'
import { heightLabel, type SizeSystem } from './sizes'
import { LOW_SIZE_STOCK } from './product-display'

/** A measurement staff added to a chart (Catalogue, Size guide): its name and unit. */
export interface AddedMeasurement {
  label: string
  unit: 'cm' | 'in'
}

/**
 * The four body-measurement charts (the shape of src/lib/site/size-charts.ts's `SizeCharts`), each
 * row with the numbers of the measurements staff added (`more`, in the order of `extra`).
 */
export interface BodyCharts {
  women: readonly { size: string; uk: number; eu: number; bust: number; waist: number; hip: number; more?: readonly number[] }[]
  menCoats: readonly { size: string; chestIn: number; chestCm: number; eu: number; more?: readonly number[] }[]
  menKnitwear: readonly { size: string; chestIn: readonly [number, number]; more?: readonly number[] }[]
  gloves: readonly { size: string; aroundIn: number; aroundCm: number; more?: readonly number[] }[]
  extra?: Partial<Record<'women' | 'menCoats' | 'menKnitwear' | 'gloves', readonly AddedMeasurement[]>>
}

/** The chart a size system reads. */
const CHART_OF: Partial<Record<SizeSystem, 'women' | 'menCoats' | 'menKnitwear' | 'gloves'>> = {
  'women-letter': 'women',
  'men-chest': 'menCoats',
  'men-letter': 'menKnitwear',
  glove: 'gloves',
}

/** The measurements staff added to a system's chart, with each size's value in centimetres. */
function addedMeasurements(system: SizeSystem, charts: BodyCharts): { label: string; cmBySize: Record<string, number> }[] {
  const key = CHART_OF[system]
  if (!key) return []
  const rows = charts[key] as readonly { size: string; more?: readonly number[] }[]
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

/** The charts the shop started with, for callers without the live ones (the styleguide, tests). */
export const STARTING_BODY_CHARTS: BodyCharts = startingCharts as BodyCharts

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

/** Men's chest sizes and gloves are sold in inches; women's sizes are charted in centimetres. */
export function defaultUnit(system: SizeSystem): Unit {
  return system === 'women-letter' ? 'cm' : 'in'
}

export function inchesToCm(inches: number): number {
  return Math.round(inches * CM_PER_INCH)
}

/** To the nearest half inch, as a tape measure reads: 58 cm → 23, 84 cm → 33. */
export function cmToHalfInch(cm: number): number {
  return Math.round((cm / CM_PER_INCH) * 2) / 2
}

/** 23 → "23", 7.5 → "7½", 0.5 → "½" */
export function formatInches(inches: number): string {
  const whole = Math.floor(inches)
  const half = inches - whole >= 0.5
  return `${whole > 0 || !half ? whole : ''}${half ? '½' : ''}`
}

/** A measurement held in centimetres, written in the chosen unit (no unit name). */
export function formatMeasure(cm: number, unit: Unit): string {
  return unit === 'cm' ? String(Math.round(cm)) : formatInches(cmToHalfInch(cm))
}

function knitwearRow(size: string, charts: BodyCharts) {
  return charts.menKnitwear.find((r) => r.size === size)
}

/**
 * The line under the size buttons once a size is chosen:
 * "S is UK 8 and EU 36.", "Size 40 fits a 40 in (102 cm) chest.",
 * "M fits a 38 to 40 in (97 to 102 cm) chest.",
 * "Size 8 fits a hand measuring 8 in (20 cm) around the knuckles."
 */
export function conversionLine(system: SizeSystem, size: string, charts: BodyCharts = STARTING_BODY_CHARTS): string | null {
  switch (system) {
    case 'women-letter': {
      const row = charts.women.find((r) => r.size === size)
      return row ? `${size} is UK ${row.uk} and EU ${row.eu}.` : null
    }
    case 'men-chest': {
      const row = charts.menCoats.find((r) => r.size === size)
      if (row) return `Size ${size} fits a ${row.chestIn} in (${row.chestCm} cm) chest.`
      const inches = Number(size)
      return Number.isFinite(inches) ? `Size ${size} fits a ${size} in (${inchesToCm(inches)} cm) chest.` : null
    }
    case 'men-letter': {
      const row = knitwearRow(size, charts)
      if (!row) return null
      const [a, b] = row.chestIn
      return `${size} fits a ${a} to ${b} in (${inchesToCm(a)} to ${inchesToCm(b)} cm) chest.`
    }
    case 'glove': {
      const row = charts.gloves.find((r) => r.size === size)
      if (row) return `Size ${size} fits a hand measuring ${row.aroundIn} in (${row.aroundCm} cm) around the knuckles.`
      const inches = Number(size)
      return Number.isFinite(inches)
        ? `Size ${size} fits a hand measuring ${size} in (${inchesToCm(inches)} cm) around the knuckles.`
        : null
    }
    default:
      return null
  }
}

/**
 * The line under the size buttons before a size is chosen:
 * "Sizes XS to XL are UK 6 to 14 and EU 34 to 42.", "Sizes are chest measurements, in inches."
 */
export function sizeRangeLine(system: SizeSystem, sizes: readonly string[], charts: BodyCharts = STARTING_BODY_CHARTS): string | null {
  const first = sizes[0]
  const last = sizes.at(-1)
  if (!first || !last) return null
  switch (system) {
    case 'women-letter': {
      const a = charts.women.find((r) => r.size === first)
      const b = charts.women.find((r) => r.size === last)
      if (!a || !b) return null
      if (a === b) return conversionLine(system, first, charts)
      return `Sizes ${first} to ${last} are UK ${a.uk} to ${b.uk} and EU ${a.eu} to ${b.eu}.`
    }
    case 'men-chest':
      return 'Sizes are chest measurements, in inches.'
    case 'men-letter': {
      const a = knitwearRow(first, charts)
      const b = knitwearRow(last, charts)
      if (!a || !b) return null
      return `Sizes ${first} to ${last} fit a ${a.chestIn[0]} to ${b.chestIn[1]} in chest.`
    }
    case 'glove':
      return 'Sizes are the measurement around the knuckles, in inches.'
    default:
      return null
  }
}

/** "The model is 5 ft 10 in (177 cm) and wears size S." */
export function modelNote(model: { heightCm: number; size: string } | null | undefined): string | null {
  if (!model) return null
  return `The model is ${heightLabel(model.heightCm)} and wears size ${model.size}.`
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
  /** Column groups over the header ("Body measurements", "Coat, laid flat"); null when there is one group. */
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
  /** "Coat": heads the garment group as "Coat, laid flat". */
  garment?: string
  /** The live size charts (Catalogue, Size guide); the starting ones when left out. */
  charts?: BodyCharts
}

/** "Chest, measured flat" → "Chest"; "Shoulder width" → "Shoulder". */
export function garmentColumnLabel(label: string): string {
  const word = label.split(/[\s,]+/)[0] ?? label
  return word.charAt(0).toUpperCase() + word.slice(1)
}

function chartSizes(system: SizeSystem, charts: BodyCharts): string[] {
  switch (system) {
    case 'women-letter':
      return charts.women.map((r) => r.size)
    case 'men-chest':
      return charts.menCoats.map((r) => r.size)
    case 'men-letter':
      return charts.menKnitwear.map((r) => r.size)
    case 'glove':
      return charts.gloves.map((r) => r.size)
    default:
      return []
  }
}

/** Leading columns (the size and its equivalents) and body measurements for one size. */
function bodyPart(system: SizeSystem, size: string, unit: Unit, charts: BodyCharts): { lead: string[]; body: string[] } {
  switch (system) {
    case 'women-letter': {
      const r = charts.women.find((row) => row.size === size)
      if (!r) return { lead: [size, MISSING, MISSING], body: [MISSING, MISSING, MISSING] }
      return {
        lead: [size, String(r.uk), String(r.eu)],
        body: [r.bust, r.waist, r.hip].map((cm) => formatMeasure(cm, unit)),
      }
    }
    case 'men-chest': {
      const r = charts.menCoats.find((row) => row.size === size)
      if (!r) return { lead: [size, MISSING], body: [MISSING] }
      return { lead: [size, String(r.eu)], body: [unit === 'in' ? String(r.chestIn) : String(r.chestCm)] }
    }
    case 'men-letter': {
      const r = knitwearRow(size, charts)
      if (!r) return { lead: [size], body: [MISSING] }
      const [a, b] = r.chestIn
      return { lead: [size], body: [unit === 'in' ? `${a}–${b}` : `${inchesToCm(a)}–${inchesToCm(b)}`] }
    }
    case 'glove': {
      const r = charts.gloves.find((row) => row.size === size)
      if (!r) return { lead: [size], body: [MISSING] }
      // Glove sizes are sold as decimals ("7.5"), so the inch column matches them.
      return { lead: [size], body: [unit === 'in' ? String(r.aroundIn) : String(r.aroundCm)] }
    }
    default:
      return { lead: [size], body: [] }
  }
}

function headings(system: SizeSystem): { lead: string[]; body: string[] } {
  switch (system) {
    case 'women-letter':
      return { lead: ['Size', 'UK and India', 'EU'], body: ['Bust', 'Waist', 'Hip'] }
    case 'men-chest':
      return { lead: ['Size', 'EU'], body: ['Your chest'] }
    case 'men-letter':
      return { lead: ['Size'], body: ['Your chest'] }
    case 'glove':
      return { lead: ['Size'], body: ['Around the knuckles'] }
    default:
      return { lead: ['Size'], body: [] }
  }
}

/**
 * The size guide table for a product: its sizes with their UK and EU equivalents, the body
 * measurements each size fits, and the garment's own measurements laid flat. Null for one-size
 * products, which have nothing to chart.
 */
export function sizeGuideTable({ system, sizes, measurements, unit, garment = 'Garment', charts = STARTING_BODY_CHARTS }: SizeGuideInput): SizeGuideTable | null {
  if (system === 'one-size') return null
  const order = sizes?.length ? [...sizes] : chartSizes(system, charts)
  if (!order.length) return null
  const own = headings(system)
  // The measurements staff added follow the chart's own body measurements, in the unit shown.
  const added = addedMeasurements(system, charts)
  const head = { lead: own.lead, body: [...own.body, ...added.map((m) => m.label)] }
  const garmentRows = (measurements ?? []).filter((m) => order.some((size) => m.bySize[size] != null))

  const columns: SizeGuideColumn[] = [
    ...head.lead.map((label, i) => ({ label, numeric: i > 0 })),
    ...head.body.map((label) => ({ label, numeric: true })),
    ...garmentRows.map((m) => ({ label: garmentColumnLabel(m.label), point: m.point, numeric: true })),
  ]

  const rows = order.map((size) => {
    const part = bodyPart(system, size, unit, charts)
    const more = added.map((m) => (m.cmBySize[size] == null ? MISSING : formatMeasure(m.cmBySize[size]!, unit)))
    const flat = garmentRows.map((m) => {
      const cm = m.bySize[size]
      return cm == null ? MISSING : formatMeasure(cm, unit)
    })
    return { size, cells: [...part.lead, ...part.body, ...more, ...flat] }
  })

  const groups = garmentRows.length
    ? [
        { label: '', span: head.lead.length },
        { label: 'Body measurements', span: head.body.length },
        { label: `${garment}, laid flat`, span: garmentRows.length },
      ]
    : null

  return {
    caption: unit === 'cm' ? 'All measurements in centimetres' : 'All measurements in inches',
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
  sleeve: 'from the shoulder seam to the end of the cuff.',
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

/** How to take the body measurements a size system is charted by (wording as /help/size-guide). */
export function bodyMeasureNotes(system: SizeSystem): MeasureNote[] {
  switch (system) {
    case 'women-letter':
      return [
        { name: 'Bust', text: 'around the fullest part, with the tape level under the arms.' },
        { name: 'Waist', text: 'around the narrowest part, usually just above the navel.' },
        { name: 'Hip', text: 'around the fullest part, with your feet together.' },
      ]
    case 'men-chest':
    case 'men-letter':
      return [
        {
          name: 'Chest',
          text: 'around the fullest part of the chest, under the arms and across the shoulder blades, with the tape level.',
        },
      ]
    case 'glove':
      return [{ name: 'Hand', text: 'around the knuckles of your writing hand, held flat, without the thumb.' }]
    default:
      return []
  }
}

/* ───────────────────────── Find your size ───────────────────────── */

/** How the shopper likes a piece to fit, from the size finder (SizeGuide board). */
export type FitPreference = 'closer' | 'regular' | 'relaxed'

export const FIT_PREFERENCES: { value: FitPreference; label: string }[] = [
  { value: 'closer', label: 'Closer' },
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

/** The band the finder starts on: the middle of the usual range for women's or men's sizes. */
export function defaultHeightBand(system: SizeSystem): HeightBand {
  const id = system === 'women-letter' ? '165-170' : '175-180'
  return HEIGHT_BANDS.find((band) => band.id === id)!
}

/** Whether a size system has a scale to step along: letters and chest sizes do, gloves and one size do not. */
export function hasSizeFinder(system: SizeSystem, sizes: readonly string[]): boolean {
  return (system === 'women-letter' || system === 'men-chest' || system === 'men-letter') && sizes.length > 1
}

/** The sizes a shopper can say they usually wear, each with its equivalent beneath ("S", "UK 8"). */
export function usualSizeOptions(system: SizeSystem, sizes: readonly string[], charts: BodyCharts = STARTING_BODY_CHARTS): { size: string; note: string | null }[] {
  return sizes.map((size) => {
    switch (system) {
      case 'women-letter': {
        const row = charts.women.find((r) => r.size === size)
        return { size, note: row ? `UK ${row.uk}` : null }
      }
      case 'men-chest': {
        const row = charts.menCoats.find((r) => r.size === size)
        return { size, note: row ? `EU ${row.eu}` : null }
      }
      case 'men-letter': {
        const row = knitwearRow(size, charts)
        return { size, note: row ? `${row.chestIn[0]}–${row.chestIn[1]} in` : null }
      }
      default:
        return { size, note: null }
    }
  })
}

export interface SizeRecommendation {
  /** The size to choose. */
  size: string
  /** "We recommend size S.", "We recommend size M. Only 2 left.", "Size L is sold out, so we recommend size M." */
  title: string
}

/**
 * The size finder: the size the shopper usually wears, one size down for a closer fit or one up
 * for a relaxed fit, kept within the product's sizes. When that size is sold out it offers the
 * nearest size in stock (towards the shopper's usual size when two are as near); null when
 * nothing is left in any size. `stock` is by size for the colour shown; without it every size
 * counts as available.
 */
export function recommendSize({
  sizes,
  usual,
  fit,
  stock,
}: {
  sizes: readonly string[]
  usual: string
  fit: FitPreference
  stock?: Readonly<Record<string, number>> | null
}): SizeRecommendation | null {
  const from = sizes.indexOf(usual)
  if (from < 0) return null
  const shift = fit === 'closer' ? -1 : fit === 'relaxed' ? 1 : 0
  const ideal = Math.min(sizes.length - 1, Math.max(0, from + shift))
  const left = (index: number) => (stock ? Math.max(0, stock[sizes[index]!] ?? 0) : Infinity)
  const lowNote = (index: number) => {
    const count = left(index)
    return count <= LOW_SIZE_STOCK ? ` Only ${count} left.` : ''
  }

  if (left(ideal) > 0) {
    return { size: sizes[ideal]!, title: `We recommend size ${sizes[ideal]}.${lowNote(ideal)}` }
  }
  for (let distance = 1; distance < sizes.length; distance++) {
    const candidates = [ideal - distance, ideal + distance]
      .filter((index) => index >= 0 && index < sizes.length && left(index) > 0)
      // Nearer the shopper's usual size first; the smaller size when both are as near.
      .sort((a, b) => Math.abs(a - from) - Math.abs(b - from) || a - b)
    const next = candidates[0]
    if (next !== undefined) {
      return {
        size: sizes[next]!,
        title: `Size ${sizes[ideal]} is sold out, so we recommend size ${sizes[next]}.${lowNote(next)}`,
      }
    }
  }
  return null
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
 * Where a long garment will fall on someone of this height: "It will fall about 23 cm below
 * your knee, at the lower calf.", "It will finish about 6 cm above your knee.", "It will reach
 * your ankle. We suggest shortening the hem by about 4 cm." Null for pieces that finish well
 * above the knee (jackets, knitwear), where the knee is no guide.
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
