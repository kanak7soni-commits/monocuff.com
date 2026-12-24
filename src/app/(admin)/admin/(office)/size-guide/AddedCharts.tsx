'use client'

import type { FocusEvent } from 'react'
import { nameInSentence } from '@/lib/listing'
import type { AddedChartColumn } from '@/lib/size-chart'
import type { AddedChartKey } from '@/lib/sizes'
import { blankChart, type AddedChartCells } from '@/lib/site/size-chart-editing'
import { ADDED_CHART_LIMITS } from '@/lib/site/size-charts'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { Select } from '@/ui/Select'
import { Textarea } from '@/ui/Textarea'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import { useFocusOnceDrawn } from '@/ui/useFocusOnceDrawn'
import { RowTools, rowTool } from './RowTools'
import styles from './size-guide.module.css'

const UNITS: readonly { value: AddedChartColumn['unit']; label: string; suffix: string; words: string }[] = [
  { value: 'cm', label: 'Centimetres', suffix: ' (cm)', words: ' in centimetres' },
  { value: 'in', label: 'Inches', suffix: ' (in)', words: ' in inches' },
  { value: 'none', label: 'No unit', suffix: '', words: '' },
]
const unitOf = (unit: AddedChartColumn['unit']) => UNITS.find((u) => u.value === unit) ?? UNITS[0]!

export interface AddedChartsProps {
  id: string
  charts: AddedChartCells[]
  /** The sizes a new chart starts with. */
  startSizes: readonly string[]
  /** Where each saved chart is chosen, in words ("2 products and the category Kurtas"); a chart in use cannot be removed. */
  uses: Record<AddedChartKey, string>
  readOnly: boolean
  /** The problem to show at a path ("added.0.name"), once the field was left or the form sent. */
  problemFor: (path: string) => string | undefined
  leave: (path: string) => (event: FocusEvent<HTMLElement>) => void
  onChange: (change: (charts: AddedChartCells[]) => AddedChartCells[]) => void
  announce: (message: string) => void
}

const without = <T,>(list: readonly T[], index: number) => list.filter((_, at) => at !== index)
const moved = <T,>(list: readonly T[], index: number, by: -1 | 1) => {
  const next = [...list]
  const [item] = next.splice(index, 1)
  next.splice(index + by, 0, item!)
  return next
}
const changed = <T,>(list: readonly T[], index: number, change: (item: T) => T) => list.map((item, at) => (at === index ? change(item) : item))

/**
 * The charts the owner adds for other garments: a name, the measurements (each with its unit), a row
 * for each size, an optional drawing and how to measure. A value is a number or a range. Each is
 * chosen on a category or a product as its size system; the size guide page shows it while a product
 * on the shop uses it.
 */
export function AddedCharts({ id, charts, startSizes, uses, readOnly, problemFor, leave, onChange, announce }: AddedChartsProps) {
  const update = (at: number, change: (chart: AddedChartCells) => AddedChartCells) => onChange((all) => changed(all, at, change))
  const focus = useFocusOnceDrawn()

  function add() {
    onChange((all) => [...all, blankChart(crypto.randomUUID().slice(0, 8), startSizes)])
    announce('Size chart added. Enter its name.')
    focus(() => document.getElementById(`${id}-added-${charts.length}-name`))
  }

  function remove(at: number) {
    const chart = charts[at]!
    onChange((all) => without(all, at))
    toast({ message: `${chart.name.trim() || 'The new size chart'} removed. Save to update the size guide.`, action: { label: 'Undo', onClick: () => onChange((all) => [...all.slice(0, at), chart, ...all.slice(at)]) } })
  }

  const rowId = (at: number, index: number) => `${id}-added-${at}-row-${index}`

  function moveSize(at: number, index: number, by: -1 | 1) {
    const { sizes } = charts[at]!
    update(at, (c) => ({ ...c, sizes: moved(c.sizes, index, by) }))
    announce(`Size ${sizes[index]!.size.trim() || index + 1} moved to row ${index + by + 1} of ${sizes.length}.`)
    focus(rowTool(rowId(at, index + by), by < 0 ? 'up' : 'down'))
  }

  function removeSize(at: number, index: number) {
    const chart = charts[at]!
    const row = chart.sizes[index]!
    update(at, (c) => ({ ...c, sizes: without(c.sizes, index) }))
    focus(rowTool(rowId(at, Math.min(index, chart.sizes.length - 2)), 'remove'))
    toast({
      message: `Size ${row.size.trim() || index + 1} removed from ${chart.name.trim() || 'the new size chart'}.`,
      action: {
        label: 'Undo',
        // A measurement added or removed meanwhile has changed the length of every row.
        onClick: () => onChange((all) => all.map((c) => (c.key === chart.key ? { ...c, sizes: [...c.sizes.slice(0, index), { ...row, values: c.columns.map((_, place) => row.values[place] ?? '') }, ...c.sizes.slice(index)] } : c))),
      },
    })
  }

  return (
    <>
      {charts.map((chart, at) => {
        const base = `added.${at}`
        const chartId = `${id}-added-${at}`
        const name = chart.name.trim() || 'New size chart'
        const use = uses[chart.key]
        const chartProblem = problemFor(`${base}.columns`) ?? problemFor(`${base}.sizes`) ?? problemFor(`${base}.key`)
        return (
          <section key={chart.key} aria-labelledby={`${chartId}-title`} className={styles.chart}>
            <h2 id={`${chartId}-title`} className={styles.title}>
              {name}
            </h2>
            <p className={styles.note}>{use ? `Used by ${use}.` : 'Not used yet. Choose it as the size system of a category or a product.'}</p>
            <div className={styles.pair}>
              <Field id={`${chartId}-name`} label="Chart name" hint="Shown on the size guide page, for example Kurta sizes." error={problemFor(`${base}.name`)}>
                {(p) => <TextInput {...p} name={`${base}.name`} value={chart.name} maxLength={ADDED_CHART_LIMITS.name} autoComplete="off" onChange={(e) => update(at, (c) => ({ ...c, name: e.target.value }))} onBlur={leave(`${base}.name`)} />}
              </Field>
              <Field id={`${chartId}-drawing`} label="Drawing" hint="Shown beside How to measure in the size guide." error={problemFor(`${base}.drawing`)}>
                {(p) => (
                  <Select {...p} name={`${base}.drawing`} value={chart.drawing} onChange={(e) => update(at, (c) => ({ ...c, drawing: e.target.value === 'shirt' ? 'shirt' : '' }))}>
                    <option value="">None</option>
                    <option value="shirt">Shirt, laid flat</option>
                  </Select>
                )}
              </Field>
            </div>

            <div className={styles.measures} role="group" aria-labelledby={`${chartId}-measures`}>
              <h3 id={`${chartId}-measures`} className={styles.measuresTitle}>
                Measurements
              </h3>
              <p className={styles.note}>
                Up to {ADDED_CHART_LIMITS.columns}, each a column of the chart, such as Fits waist or Length.{chart.drawing ? ' Chest, length, sleeve and shoulder are marked on the drawing.' : ''}
              </p>
              {chart.columns.map((column, index) => (
                <div key={index} className={styles.measure}>
                  <Field id={`${chartId}-column-${index}`} label={`Measurement ${index + 1}`} error={problemFor(`${base}.columns.${index}.label`)}>
                    {(p) => (
                      <TextInput
                        {...p}
                        name={`${base}.columns.${index}.label`}
                        value={column.label}
                        maxLength={24}
                        autoComplete="off"
                        onChange={(e) => update(at, (c) => ({ ...c, columns: changed(c.columns, index, (old) => ({ ...old, label: e.target.value })) }))}
                        onBlur={leave(`${base}.columns.${index}.label`)}
                      />
                    )}
                  </Field>
                  <Field id={`${chartId}-unit-${index}`} label="Unit" error={problemFor(`${base}.columns.${index}.unit`)}>
                    {(p) => (
                      <Select {...p} name={`${base}.columns.${index}.unit`} value={column.unit} onChange={(e) => update(at, (c) => ({ ...c, columns: changed(c.columns, index, (old) => ({ ...old, unit: unitOf(e.target.value as AddedChartColumn['unit']).value })) }))}>
                        {UNITS.map((unit) => (
                          <option key={unit.value} value={unit.value}>
                            {unit.label}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                  {readOnly ? null : (
                    <button
                      type="button"
                      className={styles.removeMeasure}
                      disabled={chart.columns.length <= 1}
                      onClick={() => {
                        update(at, (c) => ({ ...c, columns: without(c.columns, index), sizes: c.sizes.map((row) => ({ ...row, values: without(row.values, index) })) }))
                        toast({
                          message: `${column.label.trim() || `Measurement ${index + 1}`} removed from ${name}.`,
                          action: { label: 'Undo', onClick: () => onChange((all) => all.map((c) => (c.key === chart.key ? { ...c, columns: chart.columns, sizes: chart.sizes } : c))) },
                        })
                      }}
                    >
                      Remove<span className="visually-hidden"> {column.label.trim() ? nameInSentence(column.label.trim()) : `measurement ${index + 1}`}</span>
                    </button>
                  )}
                </div>
              ))}
              {readOnly ? null : (
                <button
                  type="button"
                  className={styles.add}
                  disabled={chart.columns.length >= ADDED_CHART_LIMITS.columns}
                  onClick={() => {
                    update(at, (c) => ({ ...c, columns: [...c.columns, { label: '', unit: 'cm' }], sizes: c.sizes.map((row) => ({ ...row, values: [...row.values, ''] })) }))
                    announce(`Measurement added to ${name}. Enter its name, then a value for each size.`)
                    focus(() => document.getElementById(`${chartId}-column-${chart.columns.length}`))
                  }}
                >
                  <Icon name="plus" size={16} />
                  Add a measurement
                </button>
              )}
            </div>

            <p className={styles.note}>Enter a number for each size, or a range such as 98-102. Customers may read centimetres or inches, to the nearest half inch.</p>
            <div className={styles.scroll}>
              <table className={styles.table}>
                <caption className="visually-hidden">{name}: one row for each size</caption>
                <thead>
                  <tr>
                    <th scope="col">Size</th>
                    {chart.columns.map((column, index) => (
                      <th key={index} scope="col">
                        {column.label.trim() || `Measurement ${index + 1}`}
                        {unitOf(column.unit).suffix}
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
                  {chart.sizes.map((row, index) => {
                    const size = row.size.trim() || `row ${index + 1}`
                    const sizePath = `${base}.sizes.${index}.size`
                    return (
                      <tr key={index} id={rowId(at, index)}>
                        <Cell id={`${chartId}-size-${index}`} name={sizePath} heading="Size" label={`Size, row ${index + 1}`} value={row.size} maxLength={12} text problem={problemFor(sizePath)} onBlur={leave(sizePath)} onChange={(value) => update(at, (c) => ({ ...c, sizes: changed(c.sizes, index, (old) => ({ ...old, size: value })) }))} />
                        {chart.columns.map((column, place) => {
                          const path = `${base}.sizes.${index}.values.${place}`
                          const label = column.label.trim() || `Measurement ${place + 1}`
                          return (
                            <Cell
                              key={place}
                              id={`${chartId}-value-${index}-${place}`}
                              name={path}
                              heading={`${label}${unitOf(column.unit).suffix}`}
                              label={`${label}${unitOf(column.unit).words}, size ${size}`}
                              value={row.values[place] ?? ''}
                              maxLength={11}
                              problem={problemFor(path)}
                              onBlur={leave(path)}
                              onChange={(value) => update(at, (c) => ({ ...c, sizes: changed(c.sizes, index, (old) => ({ ...old, values: changed(old.values, place, () => value) })) }))}
                            />
                          )
                        })}
                        {readOnly ? null : <RowTools name={size} index={index} count={chart.sizes.length} onMove={(by) => moveSize(at, index, by)} onRemove={() => removeSize(at, index)} />}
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
              <button
                type="button"
                className={styles.add}
                disabled={chart.sizes.length >= ADDED_CHART_LIMITS.sizes}
                onClick={() => {
                  update(at, (c) => ({ ...c, sizes: [...c.sizes, { size: '', values: c.columns.map(() => '') }] }))
                  announce(`New size added to the end of ${name}.`)
                  focus(() => document.getElementById(`${chartId}-size-${chart.sizes.length}`))
                }}
              >
                <Icon name="plus" size={16} />
                Add a size
              </button>
            )}

            <Field id={`${chartId}-note`} label="How to measure" optional hint="Shown above the measurements in the size guide, for example where to measure the waist." error={problemFor(`${base}.note`)}>
              {(p) => <Textarea {...p} name={`${base}.note`} value={chart.note} rows={3} maxLength={ADDED_CHART_LIMITS.note} onChange={(e) => update(at, (c) => ({ ...c, note: e.target.value }))} onBlur={leave(`${base}.note`)} />}
            </Field>
            {readOnly ? null : use ? (
              <p className={styles.note}>To remove this chart, first choose another size system for everything that uses it.</p>
            ) : (
              <button type="button" className={styles.removeMeasure} onClick={() => remove(at)}>
                Remove this size chart
              </button>
            )}
          </section>
        )
      })}

      <section aria-labelledby={`${id}-add-chart`} className={styles.chart}>
        <h2 id={`${id}-add-chart`} className={styles.title}>
          Other garments
        </h2>
        <p className={styles.note}>
          Add a size chart for another garment, such as a kurta or trousers, then choose it as the size system of the category. It appears on the size guide page while a product in the shop uses it.
        </p>
        {readOnly ? null : (
          <button type="button" className={styles.add} onClick={add} disabled={charts.length >= ADDED_CHART_LIMITS.charts}>
            <Icon name="plus" size={16} />
            Add a size chart
          </button>
        )}
      </section>
    </>
  )
}

interface CellProps {
  id: string
  /** Its path in the document ("added.0.sizes.2.size"), as every field here is named, so that its problem goes once it is corrected. */
  name: string
  heading: string
  label: string
  value: string
  maxLength: number
  /** A size name rather than figures. */
  text?: boolean
  problem?: string
  onBlur: (event: FocusEvent<HTMLElement>) => void
  onChange: (value: string) => void
}

function Cell({ id, name, heading, label, value, maxLength, text, problem, onBlur, onChange }: CellProps) {
  return (
    <td data-label={heading} data-invalid={problem ? true : undefined}>
      <input
        id={id}
        name={name}
        className={text ? `${styles.input} ${styles.sizeInput}` : `${styles.input} num`}
        value={value}
        autoComplete="off"
        spellCheck={false}
        maxLength={maxLength}
        aria-label={label}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? `${id}-problem` : undefined}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
      />
      {problem ? (
        <span id={`${id}-problem`} role="alert" className={styles.problem}>
          {problem}
        </span>
      ) : null}
    </td>
  )
}
