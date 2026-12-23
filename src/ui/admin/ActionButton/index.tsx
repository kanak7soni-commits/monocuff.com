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
  variant?: 'primary' | 'secondary' | 'text'
  fullWidth?: boolean
  /** Words read after the label by screen readers only, when several buttons share a label. */
  hiddenText?: string
  /** After it succeeds; by default its message is shown as a toast. */
  onDone?: (result: Extract<AdminResult, { ok: true }>) => void
}

function Submit({ label, hiddenText, pendingLabel, variant, fullWidth }: Pick<ActionButtonProps, 'label' | 'hiddenText' | 'pendingLabel' | 'variant' | 'fullWidth'>) {
  const { pending } = useFormStatus()
  return (
    <Button type="submit" variant={variant} fullWidth={fullWidth} loading={pending} loadingLabel={pendingLabel}>
      {label}
      {hiddenText ? <span className="visually-hidden">{hiddenText}</span> : null}
    </Button>
  )
}

/**
 * A step that needs no questions and messages no customer (Mark as packed, Mark as exchanged):
 * one button in a form, so it works as soon as the page arrives. Success is confirmed with a toast
 * (the page refreshes to the next step); a refusal is announced beside the button, with a second one
 * to open the latest version when somebody else has changed what the page shows (`conflict`).
 */
export function ActionButton({ label, pendingLabel, action, hidden, variant = 'primary', fullWidth, hiddenText, onDone }: ActionButtonProps) {
  const [refusal, setRefusal] = useState<Extract<AdminResult, { ok: false }> | null>(null)
  useWhenHidden(() => setRefusal(null))

  async function submit(form: FormData) {
    setRefusal(null)
    let result: AdminResult
    try {
      result = await action(null, form)
    } catch {
      result = { ok: false, message: 'Your changes could not be saved. Please check your connection and try again.' }
    }
    if (result.ok) {
      if (onDone) onDone(result)
      else if (result.message) toast({ message: result.message })
    } else {
      setRefusal(result)
    }
  }

  return (
    <form action={submit} className={fullWidth ? `${styles.form} ${styles.full}` : styles.form}>
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <Submit label={label} hiddenText={hiddenText} pendingLabel={pendingLabel} variant={variant} fullWidth={fullWidth} />
      {refusal ? (
        <p role="alert" className={styles.alert}>
          <Icon name="alert" size={16} />
          <span>{refusal.message}</span>
        </p>
      ) : null}
      {refusal?.conflict ? (
        <Button type="button" variant="text" onClick={() => window.location.reload()}>
          Open latest version
        </Button>
      ) : null}
    </form>
  )
}
