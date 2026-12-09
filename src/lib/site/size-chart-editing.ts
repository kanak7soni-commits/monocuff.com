/**
 * The size charts as the office edits them (Catalogue, Size guide): each chart a table of text
 * cells, as typed, so nothing typed is lost when a number is not yet right, with the measurements
 * staff added as columns of their own (`more.0`, `more.1`…); turned into the stored charts
 * (numbers) when sent, and the server's problems found again by cell. Pure.
 */

import type { SizeChartKey } from '@/content/types'
import { EXTRA_MEASUREMENTS_MAX, type ExtraColumn, type SizeCharts } from './size-charts'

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
/** The measurements added to each chart, as typed (a name may still be empty). */
export type AddedColumns = Record<SizeChartKey, ExtraColumn[]>

/** Everything the size guide editor holds: the cells and the measurements added. */
export interface ChartsInEditor {
  rows: EditableCharts
  extra: AddedColumns
}

const UNIT_WORDS = { cm: 'centimetres', in: 'inches' } as const

/** A chart's columns in the editor: its own, then the measurements added ("Inside leg (cm)"). */
export function editorColumns(chart: ChartDefinition, added: readonly ExtraColumn[]): ChartColumn[] {
  return [
    ...chart.columns,
    ...added.map((column, index): ChartColumn => {
      const name = column.label.trim() || `Measurement ${index + 1}`
      return { key: `more.${index}`, label: `${name} (${column.unit})`, long: `${name} in ${UNIT_WORDS[column.unit]}`, kind: 'number' }
    }),
  ]
}

function cellOf(row: Record<string, unknown>, key: string): unknown {
  const [head, index] = key.split('.')
  const value = row[head!]
  return index === undefined ? value : Array.isArray(value) ? value[Number(index)] : undefined
}

/** The stored charts as text cells and added measurements for the editor. */
export function chartsToCells(charts: SizeCharts): ChartsInEditor {
  const rows = {} as EditableCharts
  const extra = {} as AddedColumns
  for (const chart of CHART_DEFINITIONS) {
    extra[chart.key] = (charts.extra?.[chart.key] ?? []).map((column) => ({ ...column }))
    const columns = editorColumns(chart, extra[chart.key])
    rows[chart.key] = (charts[chart.key] as unknown as Record<string, unknown>[]).map((row) =>
      Object.fromEntries(columns.map((column) => [column.key, String(cellOf(row, column.key) ?? '')])),
    )
  }
  return { rows, extra }
}

/** "38.5" → 38.5, " 7½ " → 7.5; text that is not a number stays text, so the schema says so beside the cell. */
export function numberOrText(text: string): number | string {
  const value = text.trim().replace(/½$/, '.5').replace(/,/g, '.')
  return /^-?\d+(\.\d+)?$/.test(value) ? Number(value) : text.trim()
}

/** The editor's cells as the charts to store (numbers where numbers go); `extra` only for charts with added measurements. */
export function cellsToCharts(editor: ChartsInEditor): unknown {
  const out: Record<string, unknown> = {}
  const extra: Record<string, ExtraColumn[]> = {}
  for (const chart of CHART_DEFINITIONS) {
    const added = editor.extra[chart.key] ?? []
    if (added.length) extra[chart.key] = added.map((column) => ({ label: column.label.trim(), unit: column.unit }))
    const columns = editorColumns(chart, added)
    out[chart.key] = (editor.rows[chart.key] ?? []).map((row) => {
      const stored: Record<string, unknown> = {}
      for (const column of columns) {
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
  if (Object.keys(extra).length) out.extra = extra
  return out
}

/** A new row: empty cells, the added measurements' too. */
export function blankRow(chart: ChartDefinition, added: readonly ExtraColumn[] = []): Record<string, string> {
  return Object.fromEntries(editorColumns(chart, added).map((column) => [column.key, '']))
}

/** Adds a measurement to a chart (centimetres to start with), with an empty cell for each size. Unchanged at the most a chart may have. */
export function addMeasurement(editor: ChartsInEditor, key: SizeChartKey): ChartsInEditor {
  const added = editor.extra[key] ?? []
  if (added.length >= EXTRA_MEASUREMENTS_MAX) return editor
  const cell = `more.${added.length}`
  return { rows: { ...editor.rows, [key]: editor.rows[key].map((row) => ({ ...row, [cell]: '' })) }, extra: { ...editor.extra, [key]: [...added, { label: '', unit: 'cm' }] } }
}

/** Removes a measurement from a chart with its cells; the ones after it move up a place. */
export function removeMeasurement(editor: ChartsInEditor, key: SizeChartKey, index: number): ChartsInEditor {
  const added = editor.extra[key] ?? []
  const rows = editor.rows[key].map((row) => {
    const next: Record<string, string> = {}
    for (const [cell, value] of Object.entries(row)) {
      const match = /^more\.(\d+)$/.exec(cell)
      if (!match) next[cell] = value
      else if (Number(match[1]) < index) next[cell] = value
      else if (Number(match[1]) > index) next[`more.${Number(match[1]) - 1}`] = value
    }
    return next
  })
  return { rows: { ...editor.rows, [key]: rows }, extra: { ...editor.extra, [key]: added.filter((_, at) => at !== index) } }
}

/** Puts a removed measurement back where it was, with its cells (Undo). */
export function restoreMeasurement(editor: ChartsInEditor, key: SizeChartKey, index: number, column: ExtraColumn, cells: readonly string[]): ChartsInEditor {
  const added = [...(editor.extra[key] ?? [])]
  added.splice(index, 0, column)
  const rows = editor.rows[key].map((row, at) => {
    const next: Record<string, string> = {}
    for (const [cell, value] of Object.entries(row)) {
      const match = /^more\.(\d+)$/.exec(cell)
      if (!match || Number(match[1]) < index) next[cell] = value
      else next[`more.${Number(match[1]) + 1}`] = value
    }
    next[`more.${index}`] = cells[at] ?? ''
    return next
  })
  return { rows: { ...editor.rows, [key]: rows }, extra: { ...editor.extra, [key]: added } }
}

