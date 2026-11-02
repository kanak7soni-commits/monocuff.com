/**
 * The size charts as the office edits them (Catalogue, Size guide): each chart a table of text
 * cells, as typed, so nothing typed is lost when a number is not yet right; turned into the stored
 * charts (numbers) when sent, and the server's problems found again by cell. Pure.
 */

import type { SizeChartKey } from '@/content/types'
import type { SizeCharts } from './size-charts'

export interface ChartColumn {
  /** The cell's path in a row: "uk", "chestIn.0". */
  key: string
  /** The column's heading. */
  label: string
  /** Its heading said in full for a screen reader, with the unit ("Bust in centimetres"). */
  long: string
  /** A size name (text), or a measurement (a number). */
  kind: 'size' | 'number'
}

export interface ChartDefinition {
  key: SizeChartKey
  title: string
  /** What the chart is for, in a line. */
  note: string
  columns: readonly ChartColumn[]
}

const size: ChartColumn = { key: 'size', label: 'Size', long: 'Size', kind: 'size' }

export const CHART_DEFINITIONS: readonly ChartDefinition[] = [
  {
    key: 'women',
    title: 'Women’s clothing',
    note: 'Body measurements in centimetres; the size guide shows them in inches too, to the nearest half inch. India follows UK numbering.',
    columns: [
      size,
      { key: 'uk', label: 'UK and India', long: 'UK and India size', kind: 'number' },
      { key: 'eu', label: 'EU', long: 'EU size', kind: 'number' },
      { key: 'bust', label: 'Bust (cm)', long: 'Bust in centimetres', kind: 'number' },
      { key: 'waist', label: 'Waist (cm)', long: 'Waist in centimetres', kind: 'number' },
      { key: 'hip', label: 'Hip (cm)', long: 'Hip in centimetres', kind: 'number' },
    ],
  },
  {
    key: 'menCoats',
    title: 'Men’s coats and tailoring',
    note: 'The size is the chest measurement in inches.',
    columns: [
      size,
      { key: 'chestIn', label: 'Chest (in)', long: 'Chest in inches', kind: 'number' },
      { key: 'chestCm', label: 'Chest (cm)', long: 'Chest in centimetres', kind: 'number' },
      { key: 'eu', label: 'EU', long: 'EU size', kind: 'number' },
    ],
  },
  {
    key: 'menKnitwear',
    title: 'Men’s knitwear',
    note: 'The chest each size fits, from and to, in inches; the size guide works out the centimetres.',
    columns: [
      size,
      { key: 'chestIn.0', label: 'Chest from (in)', long: 'Chest from, in inches', kind: 'number' },
      { key: 'chestIn.1', label: 'Chest to (in)', long: 'Chest to, in inches', kind: 'number' },
    ],
  },
  {
    key: 'gloves',
    title: 'Gloves',
    note: 'The size is the measurement around the knuckles in inches.',
    columns: [
      size,
      { key: 'aroundIn', label: 'Around the knuckles (in)', long: 'Around the knuckles in inches', kind: 'number' },
      { key: 'aroundCm', label: 'Around the knuckles (cm)', long: 'Around the knuckles in centimetres', kind: 'number' },
    ],
  },
]

/** A chart's rows as typed: each cell as text, by its column key. */
export type ChartRows = Record<string, string>[]
export type EditableCharts = Record<SizeChartKey, ChartRows>

function cellOf(row: Record<string, unknown>, key: string): unknown {
  const [head, index] = key.split('.')
  const value = row[head!]
  return index === undefined ? value : Array.isArray(value) ? value[Number(index)] : undefined
}

/** The stored charts as text cells for the editor. */
export function chartsToCells(charts: SizeCharts): EditableCharts {
  const out = {} as EditableCharts
  for (const chart of CHART_DEFINITIONS) {
    out[chart.key] = (charts[chart.key] as unknown as Record<string, unknown>[]).map((row) =>
      Object.fromEntries(chart.columns.map((column) => [column.key, String(cellOf(row, column.key) ?? '')])),
    )
  }
  return out
}

/** "38.5" → 38.5, " 7½ " → 7.5; text that is not a number stays text, so the schema says so beside the cell. */
export function numberOrText(text: string): number | string {
  const value = text.trim().replace(/½$/, '.5').replace(/,/g, '.')
  return /^-?\d+(\.\d+)?$/.test(value) ? Number(value) : text.trim()
}

/** The editor's cells as the charts to store (numbers where numbers go). */
export function cellsToCharts(cells: EditableCharts): unknown {
  const out: Record<string, unknown[]> = {}
  for (const chart of CHART_DEFINITIONS) {
    out[chart.key] = (cells[chart.key] ?? []).map((row) => {
      const stored: Record<string, unknown> = {}
      for (const column of chart.columns) {
        const text = row[column.key] ?? ''
        const value = column.kind === 'size' ? text.trim() : numberOrText(text)
        const [head, index] = column.key.split('.')
        if (index === undefined) stored[head!] = value
        else {
          const list = (stored[head!] as unknown[] | undefined) ?? []
          list[Number(index)] = value
          stored[head!] = list
        }
      }
      return stored
    })
  }
  return out
}

/** A new row: empty cells. */
export function blankRow(chart: ChartDefinition): Record<string, string> {
  return Object.fromEntries(chart.columns.map((column) => [column.key, '']))
}
