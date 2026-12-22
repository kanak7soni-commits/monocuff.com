'use client'

import { useState } from 'react'
import { useFormStatus } from 'react-dom'
import type { AdminResult } from '@/lib/admin-result'
import type { ConfirmAction } from '@/ui/admin/ConfirmDialog'
import { useWhenHidden } from '@/ui/admin/ResetWhenHidden'
import { Button } from '@/ui/Button'
import { Icon } from '@/ui/Icon'
import { toast } from '@/ui/Toast'
import styles from './ActionButton.module.css'

export interface ActionButtonProps {
  /** Names exactly what it does: "Mark as packed", "Mark as exchanged". */
  label: string
  /** Shown and announced while it runs: "Marking as packed". */
  pendingLabel: string
  action: ConfirmAction
  /** Sent with it, unseen: { number: 'SF-0421' }. */
  hidden: Record<string, string>
  variant?: 'primary' | 'secondary'
  fullWidth?: boolean
}

function Submit({ label, pendingLabel, variant, fullWidth }: Pick<ActionButtonProps, 'label' | 'pendingLabel' | 'variant' | 'fullWidth'>) {
  const { pending } = useFormStatus()
  return (
    <Button type="submit" variant={variant} fullWidth={fullWidth} loading={pending} loadingLabel={pendingLabel}>
      {label}
    </Button>
  )
}

/**
 * A step that needs no questions and messages no customer (Mark as packed, Mark as exchanged):
 * one button in a form, so it works as soon as the page arrives. Success is confirmed with a toast
 * (the page refreshes to the next step); a refusal is announced beside the button.
 */
export function ActionButton({ label, pendingLabel, action, hidden, variant = 'primary', fullWidth }: ActionButtonProps) {
  const [error, setError] = useState<string | null>(null)
  useWhenHidden(() => setError(null))

  async function submit(form: FormData) {
    setError(null)
    let result: AdminResult
    try {
      result = await action(null, form)
    } catch {
      result = { ok: false, message: 'Your changes could not be saved. Please check your connection and try again.' }
    }
    if (result.ok) {
      if (result.message) toast({ message: result.message })
    } else {
      setError(result.message)
    }
  }

  return (
    <form action={submit} className={fullWidth ? `${styles.form} ${styles.full}` : styles.form}>
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <Submit label={label} pendingLabel={pendingLabel} variant={variant} fullWidth={fullWidth} />
      {error ? (
        <p role="alert" className={styles.alert}>
          <Icon name="alert" size={16} />
          <span>{error}</span>
        </p>
      ) : null}
    </form>
  )
}
