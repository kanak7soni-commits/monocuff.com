'use client'

import { useState, useTransition } from 'react'
import type { AdminResult } from '@/lib/admin-result'
import { useWhenHidden } from '@/ui/admin/ResetWhenHidden'
import { Icon } from '@/ui/Icon'
import { toast } from '@/ui/Toast'
import styles from './catalogue.module.css'

export interface MoveButtonsProps {
  /** What the row is called: "Move Linen shirts up". */
  name: string
  first: boolean
  last: boolean
  /** Offers First too, for a long list. */
  toFirst?: boolean
  /** A Server Action taking `direction` (first, up or down) with the hidden fields. */
  action: (previous: unknown, form: FormData) => Promise<AdminResult>
  hidden: Record<string, string>
}

/**
 * Up and Down for a row of a saved list (Categories, Fabrics), and First for a collection's products: each press saves the new order at
 * once, says where the row went ("Linen shirts moved to position 2 of 5.") and keeps the keyboard on
 * the button pressed, which moves with its row when the page refreshes.
 */
export function MoveButtons({ name, first, last, toFirst = false, action, hidden }: MoveButtonsProps) {
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  useWhenHidden(() => setError(null))

  const move = (direction: 'first' | 'up' | 'down') =>
    start(async () => {
      setError(null)
      const form = new FormData()
      for (const [key, value] of Object.entries(hidden)) form.set(key, value)
      form.set('direction', direction)
      let result: AdminResult
      try {
        result = await action(null, form)
      } catch {
        result = { ok: false, message: 'Your changes could not be saved. Please check your connection and try again.' }
      }
      if (result.ok) toast({ message: result.message ?? 'Position saved.' })
      else setError(result.message)
    })

  return (
    <>
      <span className={styles.order}>
        {toFirst ? (
          <button type="button" className={styles.control} disabled={first || pending} onClick={() => move('first')} aria-label={`Move ${name} first`}>
            First
          </button>
        ) : null}
        <button type="button" className={styles.control} disabled={first || pending} onClick={() => move('up')} aria-label={`Move ${name} up`}>
          <Icon name="chevron-down" size={16} className={styles.up} />
          <span aria-hidden="true">Up</span>
        </button>
        <button type="button" className={styles.control} disabled={last || pending} onClick={() => move('down')} aria-label={`Move ${name} down`}>
          <Icon name="chevron-down" size={16} />
          <span aria-hidden="true">Down</span>
        </button>
      </span>
      {error ? (
        <p role="alert" className={styles.alert}>
          <Icon name="alert" size={16} />
          <span>{error}</span>
        </p>
      ) : null}
    </>
  )
}
