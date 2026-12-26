'use client'

import { useState, type ReactNode } from 'react'
import { listFrom, listText, rowsFrom } from '@/lib/site/settings-forms'
import { WEEK, WEEKDAYS } from '@/lib/working-days'
import { RepeatList } from '@/ui/admin/RepeatList'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { TextInput } from '@/ui/TextInput'
import { StatedLine, useSettingsForm } from './SettingsForm'
import styles from './settings-form.module.css'

/** Weekdays to tick, Monday first; one field in the form ("1, 2, 3"). */
export function WeekdaysField({ name, legend, hint }: { name: string; legend: string; hint?: string }) {
  const { doc, errors, set, stated } = useSettingsForm()
  const id = `setting-${name}`
  const chosen = listFrom(doc.value[name] ?? '').map(Number)
  const error = errors[name]
  return (
    <fieldset id={id} className={`${styles.days} ${styles.wide}`} aria-describedby={[hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined}>
      <legend className={styles.daysLegend}>{legend}</legend>
      <input type="hidden" name={name} value={doc.value[name] ?? ''} />
      {hint ? (
        <p id={`${id}-hint`} className={styles.note}>
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} role="alert" className={styles.daysError}>
          <Icon name="alert" size={16} />
          {error}
        </p>
      ) : null}
      <div className={styles.daysRow}>
        {WEEK.map((day) => (
          <Checkbox
            key={day}
            id={`${id}-${day}`}
            label={WEEKDAYS[day]}
            checked={chosen.includes(day)}
            onChange={(event) => {
              const on = event.currentTarget.checked
              set(name, WEEK.filter((d) => (d === day ? on : chosen.includes(d))).join(', '))
            }}
          />
        ))}
      </div>
      <StatedLine stated={stated[name]} />
    </fieldset>
  )
}

export interface RowsFieldProps<T> {
  /** The setting, one hidden field holding every row (listText). */
  name: string
  legend: string
  hint?: ReactNode
  empty?: string
  addLabel: string
  newItem: () => T
  itemLabel: (row: T, index: number) => string
  movable?: boolean
  min?: number
  max: number
  /** One row's fields; `error` gives the problem with one of them. */
  render: (row: T, index: number, update: (change: Partial<T>) => void, error: (key: keyof T & string) => string | undefined) => ReactNode
}

/** A setting that is a list of rows: holidays, couriers, PIN codes. */
export function RowsField<T extends object>({ name, legend, hint, empty, addLabel, newItem, itemLabel, movable = false, min, max, render }: RowsFieldProps<T>) {
  const { doc, errors, readOnly, set, stated } = useSettingsForm()
  // The server's problems name rows by their place, so once rows have moved they are no longer shown beside one.
  const [moved, setMoved] = useState<Record<string, string> | null>(null)
  const rows = rowsFrom<T>(doc.value[name] ?? '')
  return (
    <div className={styles.wide}>
      <input type="hidden" name={name} value={doc.value[name] ?? ''} />
      <RepeatList
        id={`setting-${name}`}
        legend={legend}
        hint={hint}
        empty={empty}
        items={rows}
        onChange={(next, order) => {
          if (order.some((from, index) => from !== index && from !== -1) || next.length < rows.length) setMoved(errors)
          set(name, listText(next))
        }}
        itemLabel={itemLabel}
        newItem={readOnly ? undefined : newItem}
        addLabel={addLabel}
        movable={movable && !readOnly}
        min={readOnly ? rows.length : min}
        max={max}
        grouped
        error={errors[name]}
        render={(row, index, update) =>
          render(
            row,
            index,
            (change) => update({ ...row, ...change }),
            (key) => (moved === errors ? undefined : errors[`${name}.${index}.${key}`]),
          )
        }
      />
      <StatedLine stated={stated[name]} />
    </div>
  )
}

export interface RowTextProps {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  error?: string
  hint?: ReactNode
  optional?: boolean
  type?: 'text' | 'date' | 'url'
  inputMode?: 'numeric'
  maxLength?: number
}

/** One field of a row; the row's list carries its value, so it has no name of its own. */
export function RowText({ id, label, value, onChange, error, hint, optional, type = 'text', inputMode, maxLength }: RowTextProps) {
  return (
    <Field id={id} label={label} error={error} hint={hint} optional={optional}>
      {(control) => (
        <TextInput {...control} type={type} inputMode={inputMode} maxLength={maxLength} autoComplete="off" value={value} onChange={(event) => onChange(event.target.value)} />
      )}
    </Field>
  )
}

/** A row's fields side by side from 768 px. */
export function RowFields({ children }: { children: ReactNode }) {
  return <div className={styles.rowFields}>{children}</div>
}
