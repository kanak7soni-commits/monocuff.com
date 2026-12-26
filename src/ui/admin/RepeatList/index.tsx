'use client'

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { insertItem, moveItem, removeItem } from '@/lib/site/edit'
import { Button } from '@/ui/Button'
import { Icon } from '@/ui/Icon'
import { toast } from '@/ui/Toast'
import { MoveTo, offersPosition } from '@/ui/admin/MoveTo'
import styles from './RepeatList.module.css'

export interface RepeatListProps<T> {
  /** An id a link can lead to; none when left out. */
  id?: string
  /** The list's name, as its legend: "Women menu", "Footer columns". */
  legend: string
  /** A line under the legend (what the list does on the shop, its limits). */
  hint?: ReactNode
  items: readonly T[]
  /**
   * The new list. `order` gives, for each row now, the row it was before (-1 for a new one), so
   * the editor can keep the server's problems beside the rows they were about (errorsAfterReorder).
   */
  onChange: (items: T[], order: number[]) => void
  /** The row's fields. `update` replaces the row. */
  render: (item: T, index: number, update: (next: T) => void) => ReactNode
  /** What the row is called in buttons and announcements ("Oxford shirts", "the Oxford Shirt"); "Link 3" when empty. */
  itemLabel: (item: T, index: number) => string
  /** A fresh row for "Add". Leave it out for a list that cannot grow (three details). */
  newItem?: () => T
  /** "Add a link". */
  addLabel?: string
  /** At least this many rows (Remove is not offered below it). */
  min?: number
  /** At most this many rows (Add is not offered at it). */
  max?: number
  /** Said when the list is empty: "No popular searches yet." */
  empty?: string
  /** A problem with the list as a whole ("Keep the menu to 12 links."). */
  error?: string
  /** Rows can be moved (true by default). */
  movable?: boolean
  /** A list that can grow long also offers a position to move to in one step, once it has more than a few rows. */
  positions?: boolean
  /** Its fields are called the same in every row ("Name", "Text"): a screen reader then says which row they are of. */
  grouped?: boolean
  className?: string
}

/** A key no row has yet. */
const freshKey = (keys: readonly number[], offset = 0) => Math.max(-1, ...keys) + 1 + offset

/**
 * An editable list of rows (menu links, footer columns, questions, look rows): each row has its
 * fields and Move up, Move down and Remove; Add puts a new row at the end and moves focus into it.
 * Built for the keyboard and screen readers: every button names its row ("Move Sale up"), focus
 * stays on the row that moved, and each change is announced ("Sale moved to position 2 of 10.").
 * Removing a row offers Undo for a few seconds; nothing is saved until the form is.
 *
 *   <RepeatList legend="Women menu" items={links} onChange={setLinks} itemLabel={(l, i) => l.label || `Link ${i + 1}`}
 *     newItem={() => ({ label: '', href: '' })} addLabel="Add a link" max={12}
 *     render={(link, i, update) => <LinkField … value={link} onChange={update} />} />
 */
export function RepeatList<T>({ id: listId, legend, hint, items, onChange, render, itemLabel, newItem, addLabel = 'Add', min = 0, max = Infinity, empty, error, movable = true, positions = false, grouped, className }: RepeatListProps<T>) {
  const id = useId()
  const listRef = useRef<HTMLOListElement>(null)
  const addRef = useRef<HTMLButtonElement>(null)
  // Stable keys for the rows, moved with them, so React keeps each row's fields as they are.
  const [keys, setKeys] = useState<number[]>(() => items.map((_, i) => i))
  const [said, setSaid] = useState('')
  /** The row, by its key, whose position is being chosen. */
  const [placing, setPlacing] = useState<number | null>(null)
  const focusNext = useRef<{ key: number; act: string } | 'add' | null>(null)
  // The list changed from outside (a restore, a reload): keys for the rows that are new.
  if (keys.length !== items.length) setKeys(items.map((_, i) => keys[i] ?? freshKey(keys, i)))
  const rowKeys = keys.length === items.length ? keys : items.map((_, i) => keys[i] ?? -1 - i)
  // The rows as they are now, for an Undo pressed after later changes.
  const latest = useRef({ items, keys: rowKeys, onChange })
  // The highest key given on this visit: a removed row's is never given again, so its Undo finds it gone.
  const highest = useRef(-1)

  useEffect(() => {
    latest.current = { items, keys: rowKeys, onChange }
    highest.current = Math.max(highest.current, ...rowKeys)
  })

  useEffect(() => {
    const target = focusNext.current
    if (!target) return
    focusNext.current = null
    if (target === 'add') {
      addRef.current?.focus()
      return
    }
    const row = listRef.current?.querySelector<HTMLElement>(`[data-row="${target.key}"]`)
    if (!row) return
    const wanted = row.querySelector<HTMLElement>(`[data-act="${target.act}"]:not(:disabled)`)
    const other = row.querySelector<HTMLElement>('[data-act]:not(:disabled)')
    // To what is filled in: on "Remove", the first space typed would press it.
    const first = row.querySelector<HTMLElement>('input:not([type="hidden"]), textarea, select') ?? row.querySelector<HTMLElement>('button:not(:disabled)')
    ;(target.act === 'first' ? first : (wanted ?? other ?? first))?.focus()
  })

  const label = (item: T, index: number) => itemLabel(item, index).trim() || `Row ${index + 1}`
  /** The same at the start of a sentence. */
  const labelFirst = (item: T, index: number) => label(item, index).replace(/^\p{Ll}/u, (letter) => letter.toUpperCase())

  function move(index: number, to: number, act: 'up' | 'down' | 'place') {
    if (to < 0 || to >= items.length || to === index) return
    const order = moveItem(items.map((_, i) => i), index, to)
    setKeys(moveItem(rowKeys, index, to))
    setPlacing(null)
    focusNext.current = { key: rowKeys[index]!, act }
    setSaid(`${labelFirst(items[index]!, index)} moved to position ${to + 1} of ${items.length}.`)
    onChange(moveItem(items, index, to), order)
  }

  function remove(index: number) {
    const removed = items[index]!
    const key = rowKeys[index]!
    const name = labelFirst(removed, index)
    const order = removeItem(items.map((_, i) => i), index)
    const keysAfter = removeItem(rowKeys, index)
    setKeys(keysAfter)
    const neighbour = keysAfter[Math.min(index, keysAfter.length - 1)]
    focusNext.current = neighbour === undefined ? 'add' : { key: neighbour, act: 'remove' }
    onChange(removeItem(items, index), order)
    toast({
      message: `${name} removed. Save to update the shop.`,
      action: {
        label: 'Undo',
        onClick: () => {
          // Put back where it was, into the rows as they are now (changes made since are kept).
          const now = latest.current
          if (now.keys.includes(key)) return
          const at = Math.min(index, now.items.length)
          setKeys(insertItem(now.keys, key, at))
          setSaid(`${name} restored.`)
          now.onChange(insertItem(now.items, removed, at), insertItem(now.items.map((_, i) => i), -1, at))
        },
      },
    })
  }

  function add() {
    if (!newItem) return
    const key = highest.current + 1
    setKeys([...rowKeys, key])
    focusNext.current = { key, act: 'first' }
    setSaid(`Row ${items.length + 1} added.`)
    onChange(insertItem(items, newItem()), [...items.map((_, i) => i), -1])
  }

  const canRemove = items.length > min
  const canAdd = Boolean(newItem) && items.length < max

  return (
    <fieldset id={listId} className={[styles.list, className].filter(Boolean).join(' ')} aria-describedby={[hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined}>
      <legend className={styles.legend}>{legend}</legend>
      {hint ? (
        <p id={`${id}-hint`} className={styles.hint}>
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className={styles.error} role="alert">
          <Icon name="alert" size={16} />
          <span>{error}</span>
        </p>
      ) : null}
      {items.length === 0 ? <p className={styles.empty}>{empty ?? 'None added yet.'}</p> : null}
      <ol ref={listRef} className={styles.rows}>
        {items.map((item, index) => {
          const key = rowKeys[index]!
          const name = label(item, index)
          return (
            <li key={key} data-row={key} className={styles.row}>
              <div className={styles.rowHead}>
                <span className={styles.position}>
                  <span className="num">{index + 1}</span>
                  <span className="visually-hidden"> of {items.length}</span>
                </span>
                <span className={styles.controls}>
                  {movable ? (
                    <>
                      <button type="button" className={styles.control} data-act="up" disabled={index === 0} onClick={() => move(index, index - 1, 'up')} aria-label={`Move ${name} up`}>
                        <Icon name="chevron-down" size={16} className={styles.up} />
                        <span aria-hidden="true">Up</span>
                      </button>
                      <button type="button" className={styles.control} data-act="down" disabled={index === items.length - 1} onClick={() => move(index, index + 1, 'down')} aria-label={`Move ${name} down`}>
                        <Icon name="chevron-down" size={16} />
                        <span aria-hidden="true">Down</span>
                      </button>
                      {positions && offersPosition(items.length) ? (
                        <button type="button" className={styles.control} data-act="place" aria-expanded={placing === key} onClick={() => setPlacing(placing === key ? null : key)} aria-label={`Move to a position: ${name}`}>
                          Move to
                        </button>
                      ) : null}
                    </>
                  ) : null}
                  {canRemove ? (
                    <button type="button" className={styles.control} data-act="remove" onClick={() => remove(index)} aria-label={`Remove ${name}`}>
                      <Icon name="close" size={16} />
                      <span aria-hidden="true">Remove</span>
                    </button>
                  ) : null}
                </span>
              </div>
              {placing === key && offersPosition(items.length) ? (
                <div className={styles.place}>
                  <MoveTo index={index} count={items.length} name={name} focused onMove={(to) => move(index, to, 'place')} />
                </div>
              ) : null}
              <div role={grouped ? 'group' : undefined} aria-label={grouped ? name : undefined} className={styles.fields}>{render(item, index, (next) => onChange(items.map((it, i) => (i === index ? next : it)), items.map((_, i) => i)))}</div>
            </li>
          )
        })}
      </ol>
      {newItem ? (
        canAdd ? (
          <Button ref={addRef} type="button" variant="secondary" onClick={add} icon={<Icon name="plus" size={16} />}>
            {addLabel}
          </Button>
        ) : (
          <p className={styles.full}>
            {max === Infinity ? null : `You can add up to ${max}. Remove one to add another.`}
          </p>
        )
      ) : null}
      <p className="visually-hidden" aria-live="polite">
        {said}
      </p>
    </fieldset>
  )
}
