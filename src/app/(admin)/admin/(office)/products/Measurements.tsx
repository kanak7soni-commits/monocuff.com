'use client'

import { useState } from 'react'
import { MEASUREMENT_ROWS } from '@/lib/admin-products'
import { chartMeasurements, type BodyCharts, type GarmentMeasurement } from '@/lib/size-chart'
import type { SizeSystem } from '@/lib/sizes'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Select } from '@/ui/Select'
import { WordsInput } from '@/ui/TextInput/WordsInput'
import { toast } from '@/ui/Toast'
import styles from './details.module.css'

/** One measurement as it is typed: centimetres by size. */
export interface MeasurementRow {
  label: string
  point: string
  bySize: Record<string, string>
}

/** Another product, with the measurements that can be copied from it. */
export interface MeasuredProduct {
  slug: string
  name: string
  fabricLine: string
  measurements: GarmentMeasurement[]
}

export interface MeasurementsProps {
  id: string
  sizes: string[]
  /** The size system chosen in the form now, for its chart. */
  system: SizeSystem
  charts: BodyCharts
  products: MeasuredProduct[]
  initial: MeasurementRow[]
  errors: Record<string, string>
  /** Told when the rows are filled or copied (typing is seen by the form itself). */
  onEdit: () => void
}

const EMPTY: MeasurementRow = { label: '', point: '', bySize: {} }

/** Measurements as rows of the form, for this product's sizes only. */
function rowsFrom(measurements: readonly GarmentMeasurement[], sizes: readonly string[]): MeasurementRow[] {
  return measurements.map((m) => ({ label: m.label, point: m.point, bySize: Object.fromEntries(sizes.flatMap((size) => (m.bySize[size] === undefined ? [] : [[size, String(m.bySize[size])]]))) }))
}

/**
 * Garment measurements for the size guide: what is measured, its letter on the drawing, and
 * centimetres by size. They can be filled from the size chart or copied from another product, then
 * corrected; nothing is stored until the form is saved.
 */
export function Measurements({ id, sizes, system, charts, products, initial, errors, onEdit }: MeasurementsProps) {
  const [rows, setRows] = useState<MeasurementRow[]>(initial.length ? initial : [EMPTY])
  const [from, setFrom] = useState('')
  const chart = rowsFrom(chartMeasurements(system, sizes, charts), sizes)
  const sources = products.filter((p) => p.measurements.some((m) => sizes.some((size) => m.bySize[size] !== undefined)))

  function fill(next: MeasurementRow[], said: string) {
    const before = rows
    setRows(next.slice(0, MEASUREMENT_ROWS))
    onEdit()
    toast({ message: `${said} Save to update the product.`, action: { label: 'Undo', onClick: () => setRows(before) } })
  }

  const update = (index: number, change: Partial<MeasurementRow>) => setRows((now) => now.map((row, i) => (i === index ? { ...row, ...change } : row)))

  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>Garment measurements</legend>
      <p className={styles.hint}>In centimetres, laid flat, with the letter shown on the technical drawing. Clear a row to remove it.</p>
      {chart.length || sources.length ? (
        <div className={styles.fill}>
          {chart.length ? (
            <Button variant="secondary" onClick={() => fill(chart, 'Measurements filled from the size chart.')}>
              Fill from the size chart
            </Button>
          ) : null}
          {sources.length ? (
            <>
              <Field id={`${id}-copy-from`} label="Copy from another product">
                {(f) => (
                  <Select {...f} value={from} onChange={(e) => setFrom(e.currentTarget.value)}>
                    <option value="">Choose a product</option>
                    {sources.map((p) => (
                      <option key={p.slug} value={p.slug}>
                        {p.name} {p.fabricLine}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Button
                variant="secondary"
                disabled={!from}
                onClick={() => {
                  const source = sources.find((p) => p.slug === from)
                  if (source) fill(rowsFrom(source.measurements, sizes), `Measurements copied from ${source.name.replace(/^The /, 'the ')}.`)
                }}
              >
                Copy
              </Button>
            </>
          ) : null}
        </div>
      ) : null}
      <div className={styles.measureWrap}>
        <table aria-label="Measurements" className={styles.measureTable}>
          <thead>
            <tr>
              <th scope="col">Measurement</th>
              <th scope="col">Letter</th>
              {sizes.map((size) => (
                <th key={size} scope="col">
                  {size}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              // The row's first problem, under its name; a size's problem says which size.
              const sizeError = sizes
                .map((s) => (errors[`measurements.${index}.size.${s}`] ? `${s === 'One size' ? s : `Size ${s}`}: ${errors[`measurements.${index}.size.${s}`]}` : null))
                .find(Boolean)
              const rowError = errors[`measurements.${index}.label`] ?? errors[`measurements.${index}.point`] ?? sizeError
              const errorId = rowError ? `${id}-m-${index}-error` : undefined
              return (
                <tr key={index}>
                  <td>
                    <label htmlFor={`${id}-m-${index}-label`} className="visually-hidden">
                      Measurement {index + 1}
                    </label>
                    <WordsInput
                      id={`${id}-m-${index}-label`}
                      name={`measurements.${index}.label`}
                      value={row.label}
                      onChange={(e) => update(index, { label: e.target.value })}
                      className={styles.cellInput}
                      maxLength={60}
                      autoComplete="off"
                      aria-invalid={errors[`measurements.${index}.label`] ? true : undefined}
                      aria-describedby={errorId}
                    />
                    {rowError ? (
                      <span id={`${id}-m-${index}-error`} role="alert" className={styles.cellError}>
                        {rowError}
                      </span>
                    ) : null}
                  </td>
                  <td>
                    <label htmlFor={`${id}-m-${index}-point`} className="visually-hidden">
                      Letter on the technical drawing for measurement {index + 1}
                    </label>
                    <input
                      id={`${id}-m-${index}-point`}
                      name={`measurements.${index}.point`}
                      value={row.point}
                      onChange={(e) => update(index, { point: e.target.value })}
                      className={`${styles.cellInput} ${styles.pointInput}`}
                      maxLength={1}
                      autoComplete="off"
                      autoCapitalize="characters"
                      aria-invalid={errors[`measurements.${index}.point`] ? true : undefined}
                      aria-describedby={errors[`measurements.${index}.point`] ? errorId : undefined}
                    />
                  </td>
                  {sizes.map((size) => (
                    <td key={size}>
                      <label htmlFor={`${id}-m-${index}-${size}`} className="visually-hidden">
                        Measurement {index + 1} in size {size}, in centimetres
                      </label>
                      <input
                        id={`${id}-m-${index}-${size}`}
                        name={`measurements.${index}.size.${size}`}
                        value={row.bySize[size] ?? ''}
                        onChange={(e) => update(index, { bySize: { ...row.bySize, [size]: e.target.value } })}
                        className={`${styles.cellInput} num`}
                        inputMode="decimal"
                        maxLength={5}
                        autoComplete="off"
                        aria-invalid={errors[`measurements.${index}.size.${size}`] ? true : undefined}
                        aria-describedby={errors[`measurements.${index}.size.${size}`] ? errorId : undefined}
                      />
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {rows.length < MEASUREMENT_ROWS ? (
        <Button variant="text" onClick={() => setRows((now) => [...now, EMPTY])}>
          Add measurement
        </Button>
      ) : null}
    </fieldset>
  )
}
