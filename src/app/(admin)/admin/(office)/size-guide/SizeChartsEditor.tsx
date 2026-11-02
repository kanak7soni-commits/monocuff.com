'use client'

import { useId, useMemo, useState, type FormEvent } from 'react'
import { restoreDocumentAction, saveDocumentAction } from '@/app/actions/admin/site/documents'
import { blankRow, CHART_DEFINITIONS, cellsToCharts, chartsToCells, type ChartDefinition, type EditableCharts } from '@/lib/site/size-chart-editing'
import { sizeChartsSchema, type SizeCharts } from '@/lib/site/size-charts'
import type { HistoryRow } from '@/lib/site/versions'
import type { SiteResult } from '@/server/admin/site/engine'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { ConflictNotice, DraftBar, useDocumentState } from '@/ui/admin/DraftBar'
import { VersionHistory } from '@/ui/admin/VersionHistory'
import { Icon } from '@/ui/Icon'
import { toast } from '@/ui/Toast'
import styles from './size-guide.module.css'

const KEY = 'size-charts'

export interface SizeChartsEditorProps {
  value: SizeCharts
  version: number
  history: readonly HistoryRow[]
  readOnly: string | null
}

/** The schema's problems for the cells as typed, by cell path ("women.2.bust"), the first for each cell. */
function liveProblems(cells: EditableCharts): Record<string, string> {
  const parsed = sizeChartsSchema.safeParse(cellsToCharts(cells))
  const out: Record<string, string> = {}
  if (parsed.success) return out
  for (const issue of parsed.error.issues) out[issue.path.map(String).join('.')] ??= issue.message
  return out
}

/**
 * Catalogue, Size guide: the women's chart, men's coats, men's knitwear and gloves as tables, a row
 * per size: add a size at the end, move one up or down, remove one (with Undo). Each cell is checked
 * as it is left (numbers, each size once, every measurement larger than the size before), with the
 * problem beside the cell; the server checks again on saving. Saved at once: the size guide page,
 * the size guide on product pages, its size finder and the line under the size buttons follow.
 */
export function SizeChartsEditor({ value: stored, version, history, readOnly }: SizeChartsEditorProps) {
  const formId = useId()
  const doc = useDocumentState(chartsToCells(stored), version)
  const { value: cells, setValue } = doc
  const [touched, setTouched] = useState<Set<string>>(() => new Set())
  const [announce, setAnnounce] = useState('')
  const form = useAdminForm<SiteResult>(saveDocumentAction, {
    onSuccess: (result) => {
      doc.saved(result)
      setTouched(new Set())
      toast({ message: result.message ?? 'Saved.' })
    },
  })
  const failed = form.result && !form.result.ok ? form.result : null
  const live = useMemo(() => liveProblems(cells), [cells])
  const problemFor = (path: string) => form.errors[path] ?? (touched.has(path) ? live[path] : undefined)

  const setRows = (chart: ChartDefinition, rows: EditableCharts[typeof chart.key]) => setValue((v) => ({ ...v, [chart.key]: rows }))
  const setCell = (chart: ChartDefinition, index: number, key: string, text: string) =>
    setRows(
      chart,
      cells[chart.key].map((row, i) => (i === index ? { ...row, [key]: text } : row)),
    )
  const move = (chart: ChartDefinition, index: number, by: -1 | 1) => {
    const rows = [...cells[chart.key]]
    const [row] = rows.splice(index, 1)
    rows.splice(index + by, 0, row!)
    setRows(chart, rows)
    setAnnounce(`Size ${row!.size || index + 1} moved to row ${index + by + 1} of ${rows.length}.`)
  }
  const remove = (chart: ChartDefinition, index: number) => {
    const before = cells[chart.key]
    const row = before[index]!
    setRows(
      chart,
      before.filter((_, i) => i !== index),
    )
    toast({ message: `Size ${row.size || index + 1} removed from ${chart.title.toLowerCase()}.`, action: { label: 'Undo', onClick: () => setValue((v) => ({ ...v, [chart.key]: [...v[chart.key].slice(0, index), row, ...v[chart.key].slice(index)] })) } })
  }
  const add = (chart: ChartDefinition) => {
    setRows(chart, [...cells[chart.key], blankRow(chart)])
    setAnnounce(`A new size added at the end of ${chart.title.toLowerCase()}.`)
    requestAnimationFrame(() => document.getElementById(`${formId}-${chart.key}-${cells[chart.key].length}-size`)?.focus())
  }

  return (
    <>
      <form id={`${formId}-form`} onSubmit={(event: FormEvent<HTMLFormElement>) => form.onSubmit(event)} noValidate className={styles.form}>
        <input type="hidden" name="key" value={KEY} />
        <input type="hidden" name="version" value={doc.version} />
        <input type="hidden" name="value" value={JSON.stringify(cellsToCharts(cells))} />
        <p className="visually-hidden" aria-live="polite">
          {announce}
        </p>
        <fieldset disabled={Boolean(readOnly)} className={styles.fieldset}>
          <legend className="visually-hidden">Size charts</legend>
          {CHART_DEFINITIONS.map((chart) => {
            const rows = cells[chart.key]
            const chartProblem = form.errors[chart.key] ?? live[chart.key]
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
                        {chart.columns.map((column) => (
                          <th key={column.key} scope="col">
                            {column.label}
                          </th>
                        ))}
                        {readOnly ? null : (
                          <th scope="col">
                            <span className="visually-hidden">Change the row</span>
                          </th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row, index) => {
                        const name = row.size?.trim() || `row ${index + 1}`
                        return (
                          <tr key={index}>
                            {chart.columns.map((column) => {
                              const path = `${chart.key}.${index}.${column.key}`
                              const problem = problemFor(path)
                              const cellId = `${formId}-${chart.key}-${index}-${column.key.replace('.', '-')}`
                              return (
                                <td key={column.key} data-invalid={problem ? true : undefined}>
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
                                    onBlur={() => setTouched((t) => (t.has(path) ? t : new Set(t).add(path)))}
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
                    Add a size to {chart.title.toLowerCase()}
                  </button>
                )}
              </section>
            )
          })}
        </fieldset>
        {failed?.conflict ? <ConflictNotice message={failed.message} /> : <FormAlert form={form} summary />}
      </form>

      <DraftBar form={`${formId}-form`} version={doc.version} state="What you see is on the shop. Saving changes the size guide page and the size guide on product pages at once." drafts={false} pending={form.pending} readOnly={readOnly} />

      <div className={styles.history}>
        <VersionHistory
          versions={history}
          outcome="The size guide page and the size guide on product pages show it at once."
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
