'use client'

import { useId, useMemo, useState, type FocusEvent, type FormEvent } from 'react'
import { restoreDocumentAction, saveDocumentAction } from '@/app/actions/admin/site/documents'
import { nameInSentence } from '@/lib/listing'
import {
  addMeasurement,
  blankRow,
  CHART_DEFINITIONS,
  cellsToCharts,
  chartsToCells,
  editorColumns,
  removeMeasurement,
  restoreMeasurement,
  type ChartDefinition,
  type ChartRows,
  type ChartsInEditor,
} from '@/lib/site/size-chart-editing'
import { EXTRA_MEASUREMENTS_MAX, sizeChartsSchema, type ExtraColumn, type SizeCharts } from '@/lib/site/size-charts'
import type { AddedChartKey } from '@/lib/sizes'
import type { HistoryRow } from '@/lib/site/versions'
import type { SiteResult } from '@/server/admin/site/engine'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { ConflictNotice, DraftBar, useDocumentState } from '@/ui/admin/DraftBar'
import { OfficeForm } from '@/ui/admin/OfficeForm'
import { VersionHistory } from '@/ui/admin/VersionHistory'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { Select } from '@/ui/Select'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import { AddedCharts } from './AddedCharts'
import styles from './size-guide.module.css'

const KEY = 'size-charts'

export interface SizeChartsEditorProps {
  value: SizeCharts
  version: number
  history: readonly HistoryRow[]
  /** Where each added chart is chosen, in words. */
  uses: Record<AddedChartKey, string>
  readOnly: string | null
}

/** The schema's problems for the cells as typed, by cell path ("shirts.2.chestCm"), the first for each. */
function liveProblems(editor: ChartsInEditor): Record<string, string> {
  const parsed = sizeChartsSchema.safeParse(cellsToCharts(editor))
  const out: Record<string, string> = {}
  if (parsed.success) return out
  for (const issue of parsed.error.issues) out[issue.path.map(String).join('.')] ??= issue.message
  return out
}

/**
 * Catalogue, Size guide: the shirt chart as a table, a row per size: add a size at the end, move one
 * up or down, remove one (with Undo); add up to three measurements of the shop's own to a chart
 * ("Collar", in centimetres or inches), each a column
 * after the chart's, renamed or removed (with Undo); below them, the charts the owner adds for other
 * garments (./AddedCharts.tsx). Each cell is checked as it is left (numbers,
 * each size once, every measurement larger than the size before), with the problem beside the cell;
 * the server checks again on saving. Saved at once: the size guide page, the size guide on product
 * pages, its size finder and the line under the size buttons follow.
 */
export function SizeChartsEditor({ value: stored, version, history, uses, readOnly }: SizeChartsEditorProps) {
  const formId = useId()
  const doc = useDocumentState<ChartsInEditor>(chartsToCells(stored), version)
  const { value: editor, setValue } = doc
  const [touched, setTouched] = useState<Set<string>>(() => new Set())
  const [announce, setAnnounce] = useState('')
  const form = useAdminForm<SiteResult>(saveDocumentAction, {
    onSuccess: (result) => {
      doc.saved(result)
      setTouched(new Set())
      toast({ message: result.message ?? 'Size guide saved.' })
    },
  })
  const failed = form.result && !form.result.ok ? form.result : null
  const live = useMemo(() => liveProblems(editor), [editor])
  const problemFor = (path: string) => form.errors[path] ?? (touched.has(path) ? live[path] : undefined)
  const touch = (path: string) => setTouched((t) => (t.has(path) ? t : new Set(t).add(path)))
  /*
   * A cell's problem shows once staff leave it, except when they leave it for this form's Save:
   * the problem would push the bar down between the press and the release, and the click would be
   * lost. The save shows the problem instead, beside the cell, with the focus back in it.
   */
  const leave = (path: string) => (event: FocusEvent<HTMLElement>) => {
    const next = event.relatedTarget
    if (next instanceof HTMLButtonElement && next.type === 'submit' && next.form === event.currentTarget.closest('form')) return
    touch(path)
  }

  const setRows = (chart: ChartDefinition, rows: ChartRows) => setValue((v) => ({ ...v, rows: { ...v.rows, [chart.key]: rows } }))
  const setCell = (chart: ChartDefinition, index: number, key: string, text: string) =>
    setValue((v) => ({ ...v, rows: { ...v.rows, [chart.key]: v.rows[chart.key].map((row, i) => (i === index ? { ...row, [key]: text } : row)) } }))
  const move = (chart: ChartDefinition, index: number, by: -1 | 1) => {
    const rows = [...editor.rows[chart.key]]
    const [row] = rows.splice(index, 1)
    rows.splice(index + by, 0, row!)
    setRows(chart, rows)
    setAnnounce(`Size ${row!.size || index + 1} moved to row ${index + by + 1} of ${rows.length}.`)
  }
  const remove = (chart: ChartDefinition, index: number) => {
    const row = editor.rows[chart.key][index]!
    setRows(
      chart,
      editor.rows[chart.key].filter((_, i) => i !== index),
    )
    toast({
      message: `Size ${row.size || index + 1} removed from ${nameInSentence(chart.title)}.`,
      action: { label: 'Undo', onClick: () => setValue((v) => ({ ...v, rows: { ...v.rows, [chart.key]: [...v.rows[chart.key].slice(0, index), row, ...v.rows[chart.key].slice(index)] } })) },
    })
  }
  const add = (chart: ChartDefinition) => {
    setRows(chart, [...editor.rows[chart.key], blankRow(chart, editor.extra[chart.key])])
    setAnnounce(`New size added to the end of ${nameInSentence(chart.title)}.`)
    requestAnimationFrame(() => document.getElementById(`${formId}-${chart.key}-${editor.rows[chart.key].length}-size`)?.focus())
  }
  const setMeasurement = (chart: ChartDefinition, index: number, change: Partial<ExtraColumn>) =>
    setValue((v) => ({ ...v, extra: { ...v.extra, [chart.key]: v.extra[chart.key].map((column, i) => (i === index ? { ...column, ...change } : column)) } }))
  const addColumn = (chart: ChartDefinition) => {
    const at = editor.extra[chart.key].length
    setValue((v) => addMeasurement(v, chart.key))
    setAnnounce(`Measurement added to ${nameInSentence(chart.title)}. Enter its name, then a value for each size.`)
    requestAnimationFrame(() => document.getElementById(`${formId}-${chart.key}-measure-${at}`)?.focus())
  }
  const removeColumn = (chart: ChartDefinition, index: number) => {
    const column = editor.extra[chart.key][index]!
    const cells = editor.rows[chart.key].map((row) => row[`more.${index}`] ?? '')
    setValue((v) => removeMeasurement(v, chart.key, index))
    toast({
      message: `${column.label.trim() || `Measurement ${index + 1}`} removed from ${nameInSentence(chart.title)}.`,
      action: { label: 'Undo', onClick: () => setValue((v) => restoreMeasurement(v, chart.key, index, column, cells)) },
    })
  }

  return (
    <>
      <OfficeForm id={`${formId}-form`} onSubmit={(event: FormEvent<HTMLFormElement>) => form.onSubmit(event)} noValidate className={styles.form}>
        <input type="hidden" name="key" value={KEY} />
        <input type="hidden" name="version" value={doc.version} />
        <input type="hidden" name="value" value={JSON.stringify(cellsToCharts(editor))} />
        <p className="visually-hidden" aria-live="polite">
          {announce}
        </p>
        <fieldset disabled={Boolean(readOnly)} className={styles.fieldset}>
          <legend className="visually-hidden">Size charts</legend>
          {CHART_DEFINITIONS.map((chart) => {
            const rows = editor.rows[chart.key]
            const added = editor.extra[chart.key]
            const columns = editorColumns(chart, added)
            const chartProblem = form.errors[chart.key] ?? live[chart.key] ?? form.errors[`extra.${chart.key}`]
            return (
              <section key={chart.key} aria-labelledby={`${formId}-${chart.key}`} className={styles.chart}>
                <h2 id={`${formId}-${chart.key}`} className={styles.title}>
                  {chart.title}
                </h2>
                <p className={styles.note}>{chart.note}</p>
                <div className={styles.scroll}>
                  <table className={styles.table}>
                    <caption className="visually-hidden">{chart.title}: one row for each size</caption>
                    <thead>
                      <tr>
                        {columns.map((column) => (
                          <th key={column.key} scope="col">
                            {column.label}
                          </th>
                        ))}
                        {readOnly ? null : (
                          <th scope="col">
                            <span className="visually-hidden">Row actions</span>
                          </th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row, index) => {
                        const name = row.size?.trim() || `row ${index + 1}`
                        return (
                          <tr key={index}>
                            {columns.map((column) => {
                              const path = `${chart.key}.${index}.${column.key}`
                              const problem = problemFor(path)
                              const cellId = `${formId}-${chart.key}-${index}-${column.key.replace('.', '-')}`
                              return (
                                <td key={column.key} data-label={column.label} data-invalid={problem ? true : undefined}>
                                  <input
                                    id={cellId}
                                    name={path}
                                    className={column.kind === 'size' ? `${styles.input} ${styles.sizeInput}` : `${styles.input} num`}
                                    value={row[column.key] ?? ''}
                                    inputMode={column.kind === 'number' ? 'decimal' : 'text'}
                                    autoComplete="off"
                                    spellCheck={false}
                                    maxLength={column.kind === 'size' ? 8 : 6}
                                    aria-label={column.kind === 'size' ? `Size, row ${index + 1}` : `${column.long}, size ${name}`}
                                    aria-invalid={problem ? true : undefined}
                                    aria-describedby={problem ? `${cellId}-problem` : undefined}
                                    onChange={(e) => setCell(chart, index, column.key, e.target.value)}
                                    onBlur={leave(path)}
                                  />
                                  {problem ? (
                                    <span id={`${cellId}-problem`} role="alert" className={styles.problem}>
                                      {problem}
                                    </span>
                                  ) : null}
                                </td>
                              )
                            })}
                            {readOnly ? null : (
                              <td className={styles.rowTools}>
                                <button type="button" className={styles.control} disabled={index === 0} onClick={() => move(chart, index, -1)} aria-label={`Move size ${name} up`}>
                                  <Icon name="chevron-down" size={16} className={styles.up} />
                                </button>
                                <button type="button" className={styles.control} disabled={index === rows.length - 1} onClick={() => move(chart, index, 1)} aria-label={`Move size ${name} down`}>
                                  <Icon name="chevron-down" size={16} />
                                </button>
                                <button type="button" className={styles.control} disabled={rows.length <= 1} onClick={() => remove(chart, index)} aria-label={`Remove size ${name}`}>
                                  <Icon name="close" size={16} />
                                </button>
                              </td>
                            )}
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                {chartProblem ? (
                  <p role="alert" className={styles.problem}>
                    {chartProblem}
                  </p>
                ) : null}
                {readOnly ? null : (
                  <button type="button" className={styles.add} onClick={() => add(chart)} disabled={rows.length >= 12}>
                    <Icon name="plus" size={16} />
                    Add a size to {nameInSentence(chart.title)}
                  </button>
                )}
                {added.length || !readOnly ? (
                  <div className={styles.measures} role="group" aria-labelledby={`${formId}-${chart.key}-measures`}>
                    <h3 id={`${formId}-${chart.key}-measures`} className={styles.measuresTitle}>
                      Additional measurements
                    </h3>
                    <p className={styles.note}>
                      Up to {EXTRA_MEASUREMENTS_MAX}, such as waist or hem width. Each is added as the last column on the size guide page and in the size guide on product pages.
                    </p>
                    {added.map((column, index) => {
                      const base = `extra.${chart.key}.${index}`
                      const name = column.label.trim() || `Measurement ${index + 1}`
                      return (
                        <div key={index} className={styles.measure}>
                          <Field id={`${formId}-${chart.key}-measure-${index}`} label={`Measurement ${index + 1}`} hint="For example Hem width. Up to 24 characters." error={form.errors[`${base}.label`] ?? (touched.has(`${base}.label`) ? live[`${base}.label`] : undefined)}>
                            {(p) => <TextInput {...p} name={`${base}.label`} value={column.label} maxLength={24} autoComplete="off" onChange={(e) => setMeasurement(chart, index, { label: e.target.value })} onBlur={leave(`${base}.label`)} />}
                          </Field>
                          <Field id={`${formId}-${chart.key}-unit-${index}`} label="Unit" error={form.errors[`${base}.unit`]}>
                            {(p) => (
                              <Select {...p} name={`${base}.unit`} value={column.unit} onChange={(e) => setMeasurement(chart, index, { unit: e.target.value === 'in' ? 'in' : 'cm' })}>
                                <option value="cm">Centimetres</option>
                                <option value="in">Inches</option>
                              </Select>
                            )}
                          </Field>
                          {readOnly ? null : (
                            <button type="button" className={styles.removeMeasure} onClick={() => removeColumn(chart, index)}>
                              Remove {name.toLowerCase()}
                            </button>
                          )}
                        </div>
                      )
                    })}
                    {readOnly ? null : (
                      <button type="button" className={styles.add} onClick={() => addColumn(chart)} disabled={added.length >= EXTRA_MEASUREMENTS_MAX}>
                        <Icon name="plus" size={16} />
                        Add a measurement to {nameInSentence(chart.title)}
                      </button>
                    )}
                  </div>
                ) : null}
              </section>
            )
          })}
          <AddedCharts
            id={formId}
            charts={editor.added}
            startSizes={editor.rows.shirts.map((row) => row.size?.trim() ?? '').filter(Boolean)}
            uses={uses}
            readOnly={Boolean(readOnly)}
            problemFor={problemFor}
            leave={leave}
            onChange={(change) => setValue((v) => ({ ...v, added: change(v.added) }))}
            announce={setAnnounce}
          />
        </fieldset>
        {failed?.conflict ? <ConflictNotice message={failed.message} /> : <FormAlert form={form} summary />}
      </OfficeForm>

      <DraftBar form={`${formId}-form`} version={doc.version} edited={doc.edited} state="Changes to the size guide page and product pages are published when you save." drafts={false} pending={form.pending} readOnly={readOnly} />

      <div className={styles.history}>
        <VersionHistory
          versions={history}
          of={{ kind: 'document', ref: KEY }}
          outcome="The size guide page and the size guide on product pages are updated immediately."
          restore={
            readOnly
              ? undefined
              : {
                  action: restoreDocumentAction,
                  hidden: { key: KEY, version: String(doc.version) },
                  onRestored: (result) => {
                    if (result.value && result.version) doc.replace(chartsToCells(result.value as SizeCharts), result.version)
                  },
                }
          }
        />
      </div>
    </>
  )
}
