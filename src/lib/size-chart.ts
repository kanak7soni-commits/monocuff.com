/**
 * The size guide as data: conversion lines under the size buttons, the summary line before a
 * size is chosen, and the size guide table in centimetres or inches. Body measurements come from
 * the size charts in src/content/help.ts (the same figures as /help/size-guide); garment
 * measurements come from each product.
 */

import { sizeCharts } from '@/content/help'
import { heightLabel, sizeConversionLine, type SizeSystem } from './sizes'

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

function knitwearRow(size: string) {
  return sizeCharts.menKnitwear.find((r) => r.size === size)
}

/**
 * The line under the size buttons once a size is chosen:
 * "S is UK 8 and EU 36.", "Size 40 fits a 40 in (102 cm) chest.",
 * "M fits a 38 to 40 in (97 to 102 cm) chest.",
 * "Size 8 fits a hand measuring 8 in (20 cm) around the knuckles."
 */
export function conversionLine(system: SizeSystem, size: string): string | null {
  switch (system) {
    case 'women-letter':
      return sizeConversionLine(system, size)
    case 'men-chest': {
      const inches = Number(size)
      return Number.isFinite(inches) ? `Size ${size} fits a ${size} in (${inchesToCm(inches)} cm) chest.` : null
    }
    case 'men-letter': {
      const row = knitwearRow(size)
      if (!row) return null
      const [a, b] = row.chestIn
      return `${size} fits a ${a} to ${b} in (${inchesToCm(a)} to ${inchesToCm(b)} cm) chest.`
    }
    case 'glove': {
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
export function sizeRangeLine(system: SizeSystem, sizes: readonly string[]): string | null {
  const first = sizes[0]
  const last = sizes.at(-1)
  if (!first || !last) return null
  switch (system) {
    case 'women-letter': {
      const a = sizeCharts.women.find((r) => r.size === first)
      const b = sizeCharts.women.find((r) => r.size === last)
      if (!a || !b) return null
      if (a === b) return sizeConversionLine(system, first)
      return `Sizes ${first} to ${last} are UK ${a.uk} to ${b.uk} and EU ${a.eu} to ${b.eu}.`
    }
    case 'men-chest':
      return 'Sizes are chest measurements, in inches.'
    case 'men-letter': {
      const a = knitwearRow(first)
      const b = knitwearRow(last)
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
}

/** "Chest, measured flat" → "Chest"; "Shoulder width" → "Shoulder". */
export function garmentColumnLabel(label: string): string {
  const word = label.split(/[\s,]+/)[0] ?? label
  return word.charAt(0).toUpperCase() + word.slice(1)
}

function chartSizes(system: SizeSystem): string[] {
  switch (system) {
    case 'women-letter':
      return sizeCharts.women.map((r) => r.size)
    case 'men-chest':
      return sizeCharts.menCoats.map((r) => r.size)
    case 'men-letter':
      return sizeCharts.menKnitwear.map((r) => r.size)
    case 'glove':
      return sizeCharts.gloves.map((r) => r.size)
    default:
      return []
  }
}

/** Leading columns (the size and its equivalents) and body measurements for one size. */
function bodyPart(system: SizeSystem, size: string, unit: Unit): { lead: string[]; body: string[] } {
  switch (system) {
    case 'women-letter': {
      const r = sizeCharts.women.find((row) => row.size === size)
      if (!r) return { lead: [size, MISSING, MISSING], body: [MISSING, MISSING, MISSING] }
      return {
        lead: [size, String(r.uk), String(r.eu)],
        body: [r.bust, r.waist, r.hip].map((cm) => formatMeasure(cm, unit)),
      }
    }
    case 'men-chest': {
      const r = sizeCharts.menCoats.find((row) => row.size === size)
      if (!r) return { lead: [size, MISSING], body: [MISSING] }
      return { lead: [size, String(r.eu)], body: [unit === 'in' ? String(r.chestIn) : String(r.chestCm)] }
    }
    case 'men-letter': {
      const r = knitwearRow(size)
      if (!r) return { lead: [size], body: [MISSING] }
      const [a, b] = r.chestIn
      return { lead: [size], body: [unit === 'in' ? `${a}–${b}` : `${inchesToCm(a)}–${inchesToCm(b)}`] }
    }
    case 'glove': {
      const r = sizeCharts.gloves.find((row) => row.size === size)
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
export function sizeGuideTable({ system, sizes, measurements, unit, garment = 'Garment' }: SizeGuideInput): SizeGuideTable | null {
  if (system === 'one-size') return null
  const order = sizes?.length ? [...sizes] : chartSizes(system)
  if (!order.length) return null
  const head = headings(system)
  const garmentRows = (measurements ?? []).filter((m) => order.some((size) => m.bySize[size] != null))

  const columns: SizeGuideColumn[] = [
    ...head.lead.map((label, i) => ({ label, numeric: i > 0 })),
    ...head.body.map((label) => ({ label, numeric: true })),
    ...garmentRows.map((m) => ({ label: garmentColumnLabel(m.label), point: m.point, numeric: true })),
  ]

  const rows = order.map((size) => {
    const part = bodyPart(system, size, unit)
    const flat = garmentRows.map((m) => {
      const cm = m.bySize[size]
      return cm == null ? MISSING : formatMeasure(cm, unit)
    })
    return { size, cells: [...part.lead, ...part.body, ...flat] }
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
