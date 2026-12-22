/**
 * The size charts as the office edits them (Catalogue, Size guide): each chart a table of text
 * cells, as typed, so nothing typed is lost when a number is not yet right, with the measurements
 * staff added as columns of their own (`more.0`, `more.1`…); turned into the stored charts
 * (numbers) when sent, and the server's problems found again by cell. Pure.
 */

import type { SizeChartKey } from '@/content/types'
import type { AddedChart, AddedChartColumn, AddedChartValue } from '@/lib/size-chart'
import type { AddedChartKey } from '@/lib/sizes'
import { ADDED_CHART_LIMITS, EXTRA_MEASUREMENTS_MAX, type ExtraColumn, type SizeCharts } from './size-charts'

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

/** A chart's columns, its garment named in the one that measures it. */
const columnsOf = (garment: string, sleeve: string): ChartColumn[] => [
  { key: 'size', label: 'Size', long: 'Size', kind: 'size' },
  { key: 'chestIn', label: 'Indian size', long: 'Indian size, the chest in inches', kind: 'number' },
  { key: 'fitsChestCm.0', label: 'Fits chest from (cm)', long: 'Fits chest from, in centimetres', kind: 'number' },
  { key: 'fitsChestCm.1', label: 'Fits chest to (cm)', long: 'Fits chest to, in centimetres', kind: 'number' },
  { key: 'chestCm', label: `${garment} chest (cm)`, long: `${garment} chest, all round, in centimetres`, kind: 'number' },
  { key: 'lengthCm', label: 'Length (cm)', long: 'Length in centimetres', kind: 'number' },
  { key: 'shoulderCm', label: 'Shoulder (cm)', long: 'Shoulder in centimetres', kind: 'number' },
  { key: 'sleeveCm', label: 'Sleeve (cm)', long: `${sleeve} in centimetres`, kind: 'number' },
]

export const CHART_DEFINITIONS: readonly ChartDefinition[] = [
  {
    key: 'shirts',
    title: 'Shirts',
    note: 'Enter measurements in centimetres; the size guide also shows them in inches, to the nearest half inch. The Indian size is the chest in inches (M is 40). Fits chest is the body measurement; the others are taken on the shirt.',
    columns: columnsOf('Shirt', 'Full sleeve'),
  },
  {
    key: 'tShirts',
    title: 'T-shirts',
    note: 'Enter measurements in centimetres. Fits chest is the body measurement; the others are taken on the T-shirt, with a short sleeve.',
    columns: columnsOf('T-shirt', 'Short sleeve'),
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
  /** The charts the owner added, as typed. */
  added: AddedChartCells[]
}

/** A chart the owner added, as typed: every value as text, by row and column. */
export interface AddedChartCells {
  key: AddedChartKey
  name: string
  drawing: 'shirt' | ''
  note: string
  columns: AddedChartColumn[]
  sizes: { size: string; values: string[] }[]
}

const UNIT_WORDS = { cm: 'centimetres', in: 'inches' } as const

/** A chart's columns in the editor: its own, then the measurements added ("Collar (cm)"). */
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
  return { rows, extra, added: (charts.added ?? []).map(addedToCells) }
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
  if (editor.added.length) out.added = editor.added.map(cellsToAdded)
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
  return { ...editor, rows: { ...editor.rows, [key]: editor.rows[key].map((row) => ({ ...row, [cell]: '' })) }, extra: { ...editor.extra, [key]: [...added, { label: '', unit: 'cm' }] } }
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
  return { ...editor, rows: { ...editor.rows, [key]: rows }, extra: { ...editor.extra, [key]: added.filter((_, at) => at !== index) } }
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
  return { ...editor, rows: { ...editor.rows, [key]: rows }, extra: { ...editor.extra, [key]: added } }
}

/* ───────────────────────── Charts the owner adds ───────────────────────── */

const addedToCells = (chart: AddedChart): AddedChartCells => ({
  key: chart.key,
  name: chart.name,
  drawing: chart.drawing ?? '',
  note: chart.note ?? '',
  columns: chart.columns.map((column) => ({ ...column })),
  sizes: chart.sizes.map((row) => ({ size: row.size, values: row.values.map((value) => (typeof value === 'number' ? String(value) : value.join('–'))) })),
})

/** "98" → 98, "98-102", "98–102" or "98 to 102" → [98, 102]; anything else stays text, so the schema says so beside the cell. */
export function valueOrText(text: string): AddedChartValue | string {
  const [from, to, ...rest] = text.split(/\s*(?:–|—|-|to)\s*/i)
  if (!from || to === undefined || rest.length) return numberOrText(text)
  const range = [numberOrText(from), numberOrText(to)] as const
  return typeof range[0] === 'number' && typeof range[1] === 'number' ? [range[0], range[1]] : text.trim()
}

const cellsToAdded = (chart: AddedChartCells): unknown => ({
  key: chart.key,
  name: chart.name.trim(),
  drawing: chart.drawing || null,
  ...(chart.note.trim() ? { note: chart.note.trim() } : {}),
  columns: chart.columns.map((column) => ({ label: column.label.trim(), unit: column.unit })),
  sizes: chart.sizes.map((row) => ({ size: row.size.trim(), values: chart.columns.map((_, index) => valueOrText(row.values[index] ?? '')) })),
})

/** A new chart with a key of its own (`id`: 8 letters and digits), the sizes given, and Chest and Length to fill in or rename. */
export function blankChart(id: string, sizes: readonly string[]): AddedChartCells {
  const columns: AddedChartColumn[] = [
    { label: 'Chest', unit: 'cm' },
    { label: 'Length', unit: 'cm' },
  ]
  return { key: `chart:${id}`, name: '', drawing: '', note: '', columns, sizes: sizes.slice(0, ADDED_CHART_LIMITS.sizes).map((size) => ({ size, values: columns.map(() => '') })) }
}
