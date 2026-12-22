import Form from 'next/form'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { Icon } from '@/ui/Icon'
import { FilterChoice, FilterInput } from './controls'
import styles from './FiltersBar.module.css'

export interface FiltersBarProps {
  /** The list's address ("/admin/orders"): the form sends its fields there as ?status=…&q=… */
  action: string
  /** The search landmark's name: "Filter orders". */
  label: string
  /** Parameters to keep that are not fields here, such as the sort ({ sort: 'total', dir: 'desc' }). */
  keep?: Record<string, string | undefined>
  /** How many filters are applied; "Clear filters" appears when there are any. */
  active?: number
  /** FilterSearch, FilterSelect, FilterDate. */
  children: ReactNode
  /** Fields needed less often, under "More filters", which is open while any of them is applied. */
  more?: ReactNode
  /** How many of `more` are applied. */
  moreActive?: number
  submitLabel?: string
  className?: string
}

/**
 * The filters above an office list, as a plain GET form: the address is the state, so a view can
 * be reloaded, bookmarked or sent to a colleague, and it works without JavaScript (next/form moves
 * to the results without reloading the page once it is interactive). Applying filters goes back
 * to the first page. Read the values back with the helpers in src/lib/admin-query.ts.
 *
 *   <FiltersBar action="/admin/orders" label="Filter orders" keep={{ sort, dir }} active={count}>
 *     <FilterSearch name="q" label="Search" hint="Order number, name, mobile or email" defaultValue={q} />
 *     <FilterSelect name="status" label="Status" options={statusOptions('order')} defaultValue={status} />
 *     <FilterDate name="from" label="Placed from" defaultValue={from} />
 *   </FiltersBar>
 */
export function FiltersBar({ action, label, keep, active = 0, children, more, moreActive = 0, submitLabel = 'Apply filters', className }: FiltersBarProps) {
  const clearHref = (() => {
    const kept = new URLSearchParams()
    for (const [name, value] of Object.entries(keep ?? {})) if (value) kept.set(name, value)
    const query = kept.toString()
    return query ? `${action}?${query}` : action
  })()
  return (
    <Form action={action} role="search" aria-label={label} className={className ? `${styles.bar} ${className}` : styles.bar}>
      {Object.entries(keep ?? {}).map(([name, value]) => (value ? <input key={name} type="hidden" name={name} value={value} /> : null))}
      <div className={styles.all}>
        <div className={styles.fields}>{children}</div>
        {more ? (
          // A new key once they are applied or cleared, so it opens and closes with the address.
          <details key={moreActive > 0 ? 'open' : 'closed'} open={moreActive > 0} className={styles.more}>
            <summary className={styles.moreSummary}>
              <Icon name="chevron-down" size={16} className={styles.moreMark} />
              More filters
            </summary>
            <div className={styles.moreFields}>{more}</div>
          </details>
        ) : null}
      </div>
      <div className={styles.actions}>
        <button type="submit" className={styles.apply}>
          {submitLabel}
        </button>
        {active > 0 ? (
          <Link href={clearHref} className={styles.clear}>
            Clear filters<span className="visually-hidden"> ({active} applied)</span>
          </Link>
        ) : null}
      </div>
    </Form>
  )
}

interface FilterBaseProps {
  /** The parameter's name in the address ("q", "status"). */
  name: string
  /** The field's label. */
  label: string
  /** The current value, read from the address. */
  defaultValue?: string
  /** A short line under the field ("Order number, name, mobile or email"). */
  hint?: string
  /** Wider than the others (the search). */
  wide?: boolean
}

function FilterField({ id, label, hint, wide, choice, children }: { id: string; label: string; hint?: string; wide?: boolean; choice?: boolean; children: ReactNode }) {
  return (
    <div className={[styles.field, wide ? styles.wide : null, choice ? styles.choice : null].filter(Boolean).join(' ')}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      {children}
      {hint ? (
        <p id={`${id}-hint`} className={styles.hint}>
          {hint}
        </p>
      ) : null}
    </div>
  )
}

const fieldId = (name: string) => `filter-${name}`

/** The text search: order number, name, mobile number or email address. */
export function FilterSearch({ name, label, defaultValue, hint, wide = true }: FilterBaseProps) {
  const id = fieldId(name)
  return (
    <FilterField id={id} label={label} hint={hint} wide={wide}>
      <span className={styles.searchWrap}>
        <Icon name="search" size={16} strokeWidth={1.4} className={styles.searchIcon} />
        <FilterInput
          id={id}
          name={name}
          type="search"
          defaultValue={defaultValue}
          className={`${styles.control} ${styles.search}`}
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="search"
          maxLength={200}
          aria-describedby={hint ? `${id}-hint` : undefined}
        />
      </span>
    </FilterField>
  )
}

export interface FilterSelectProps extends FilterBaseProps {
  options: readonly { value: string; label: string }[]
  /** The first choice, meaning no filter. Default "All". */
  allLabel?: string
}

/** One of a few values (a status, a payment state, a side). The first choice clears it. */
export function FilterSelect({ name, label, defaultValue, hint, wide, options, allLabel = 'All' }: FilterSelectProps) {
  const id = fieldId(name)
  return (
    <FilterField id={id} label={label} hint={hint} wide={wide} choice>
      <span className={styles.selectWrap}>
        <FilterChoice id={id} name={name} defaultValue={defaultValue} className={`${styles.control} ${styles.select}`} aria-describedby={hint ? `${id}-hint` : undefined}>
          <option value="">{allLabel}</option>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </FilterChoice>
        <Icon name="chevron-down" size={16} className={styles.chevron} />
      </span>
    </FilterField>
  )
}

/** A day (YYYY-MM-DD), for a date range: "Placed from", "Placed to". */
export function FilterDate({ name, label, defaultValue, hint, wide, min, max }: FilterBaseProps & { min?: string; max?: string }) {
  const id = fieldId(name)
  return (
    <FilterField id={id} label={label} hint={hint} wide={wide}>
      <FilterInput
        id={id}
        name={name}
        type="date"
        defaultValue={defaultValue}
        min={min}
        max={max}
        className={styles.control}
        aria-describedby={hint ? `${id}-hint` : undefined}
      />
    </FilterField>
  )
}
