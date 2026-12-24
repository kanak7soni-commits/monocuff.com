'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Select } from '@/ui/Select'
import styles from './MoveTo.module.css'

export interface MoveToProps {
  /** Where the row is now, counted from 0, and how many rows there are. */
  index: number
  count: number
  /** What the row is called: "The Oxford Shirt". */
  name: string
  onMove: (to: number) => void
  /** Held while a move is saved. */
  pending?: boolean
  /** Opened by a button of its row: focus moves to the choice. */
  focused?: boolean
}

/** A list this long is slow to step through with Up and Down, so its rows offer a position too. */
export const offersPosition = (count: number) => count > 4

/** Moves a row straight to a place in its list (a section of a page, a product of a collection), for a list too long to step through. */
export function MoveTo({ index, count, name, onMove, pending = false, focused = false }: MoveToProps) {
  const id = useId()
  const selectRef = useRef<HTMLSelectElement>(null)
  const [to, setTo] = useState(index)
  const [from, setFrom] = useState(index)
  if (from !== index) {
    // Moved, or others moved around it: the choice starts from where it is now.
    setFrom(index)
    setTo(index)
  }
  const had = useRef(false)
  useEffect(() => {
    // Not again as Back shows its page once more.
    if (focused && !had.current) selectRef.current?.focus()
    had.current = focused
  }, [focused])
  return (
    <div className={styles.moveTo}>
      <Field id={id} label="Move to position">
        {(p) => (
          <Select {...p} ref={selectRef} data-act="move" value={String(Math.min(to, count - 1))} onChange={(e) => setTo(Number(e.target.value))} disabled={pending}>
            {Array.from({ length: count }, (_, i) => (
              <option key={i} value={i}>
                {i === index ? `${i + 1} (now)` : i === 0 ? '1 (first)' : i === count - 1 ? `${i + 1} (last)` : i + 1}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Button type="button" variant="secondary" disabled={to === index} loading={pending} loadingLabel="Moving" onClick={() => onMove(to)}>
        Move<span className="visually-hidden"> {name}</span>
      </Button>
    </div>
  )
}
