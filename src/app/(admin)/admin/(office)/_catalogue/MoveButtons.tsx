'use client'

import { useEffect, useRef, useState } from 'react'
import type { AdminResult } from '@/lib/admin-result'
import { MoveTo, offersPosition } from '@/ui/admin/MoveTo'
import { pageRead } from '@/ui/admin/PageRead'
import { useWhenHidden } from '@/ui/admin/ResetWhenHidden'
import { useLateRefusal } from '@/ui/admin/useLateRefusal'
import { useSendOnce } from '@/ui/admin/useSendOnce'
import { Icon } from '@/ui/Icon'
import { stillIn } from '@/ui/still-there'
import { toast } from '@/ui/Toast'
import { useSending } from '@/ui/useSending'
import styles from './catalogue.module.css'

export interface MoveButtonsProps {
  /** What the row is called: "Move Linen shirts up". */
  name: string
  first: boolean
  last: boolean
  /** For a long list: where the row is, from 0, and how many there are. First is offered too, and a position to move to in one step. */
  place?: { index: number; count: number }
  /** A Server Action taking `direction` (first, up or down; or `to` with a `position`, from 1) with the hidden fields. */
  action: (previous: unknown, form: FormData) => Promise<AdminResult>
  hidden: Record<string, string>
}

/**
 * Up and Down for a row of a saved list (Categories, Fabrics), with First and Move to for a
 * collection's products: each press saves the new order at once, says where the row went ("Linen
 * shirts moved to position 2 of 5.") and keeps the keyboard on the button pressed, which moves with
 * its row when the page refreshes. A press while the one before is being saved does nothing.
 */
export function MoveButtons({ name, first, last, place, action, hidden }: MoveButtonsProps) {
  const [pending, startSending] = useSending()
  const late = useLateRefusal()
  const [error, setError] = useState<string | null>(null)
  const [placing, setPlacing] = useState(false)
  const placeRef = useRef<HTMLButtonElement>(null)
  const placed = useRef(false)
  const send = useSendOnce(action, () => String(pageRead()))
  useWhenHidden(() => {
    setError(null)
    setPlacing(false)
  })
  // Moved to its position: the choice is closed, and focus is on the button that opened it once that can take it again, unless another row is being moved already.
  useEffect(() => {
    if (pending || !placed.current) return
    placed.current = false
    if (stillIn()) placeRef.current?.focus()
  }, [pending])

  const move = (direction: 'first' | 'up' | 'down' | 'to', position?: number) => {
    if (pending) return
    const from = late.madeOn()
    startSending(async () => {
      setError(null)
      const form = new FormData()
      for (const [key, value] of Object.entries(hidden)) form.set(key, value)
      form.set('direction', direction)
      if (position) form.set('position', String(position))
      const result = await send(null, form)
      if (!result.ok) return late.tell(result, from) ? undefined : setError(result.message)
      toast({ message: result.message ?? 'Position saved.' })
      if (direction !== 'to') return
      placed.current = true
      setPlacing(false)
    })
  }
  const busy = pending || undefined

  return (
    <>
      <span className={styles.order}>
        {place ? (
          <button type="button" className={styles.control} disabled={first} aria-disabled={busy} onClick={() => move('first')} aria-label={`Move ${name} first`}>
            First
          </button>
        ) : null}
        <button type="button" className={styles.control} disabled={first} aria-disabled={busy} onClick={() => move('up')} aria-label={`Move ${name} up`}>
          <Icon name="chevron-down" size={16} className={styles.up} />
          <span aria-hidden="true">Up</span>
        </button>
        <button type="button" className={styles.control} disabled={last} aria-disabled={busy} onClick={() => move('down')} aria-label={`Move ${name} down`}>
          <Icon name="chevron-down" size={16} />
          <span aria-hidden="true">Down</span>
        </button>
        {place && offersPosition(place.count) ? (
          <button ref={placeRef} type="button" className={styles.control} aria-disabled={busy} aria-expanded={placing} onClick={() => (pending ? undefined : setPlacing(!placing))} aria-label={`Move ${name} to a position`}>
            Move to
          </button>
        ) : null}
      </span>
      {place && placing ? (
        <div className={styles.place}>
          <MoveTo index={place.index} count={place.count} name={name} pending={pending} focused onMove={(to) => move('to', to + 1)} />
        </div>
      ) : null}
      {error ? (
        <p role="alert" className={styles.alert}>
          <Icon name="alert" size={16} />
          <span>{error}</span>
        </p>
      ) : null}
    </>
  )
}
