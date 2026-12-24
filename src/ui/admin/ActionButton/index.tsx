'use client'

import { useState } from 'react'
import type { AdminResult } from '@/lib/admin-result'
import type { ConfirmAction } from '@/ui/admin/ConfirmDialog'
import { subjectOf } from '@/ui/admin/ConfirmDialog/subject'
import { pageRead } from '@/ui/admin/PageRead'
import { useWhenHidden } from '@/ui/admin/ResetWhenHidden'
import { useLateRefusal } from '@/ui/admin/useLateRefusal'
import { useSendOnce } from '@/ui/admin/useSendOnce'
import { Button } from '@/ui/Button'
import { Icon } from '@/ui/Icon'
import { toast } from '@/ui/Toast'
import { useSending } from '@/ui/useSending'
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

/**
 * A step that needs no questions and messages no customer (Mark as packed, Mark as exchanged):
 * one button in a form, so it works as soon as the page arrives. Success is confirmed with a toast
 * (the page refreshes to the next step); a refusal is announced beside the button, with a second one
 * to open the latest version when somebody else has changed what the page shows (`conflict`). One that comes after
 * the page has been left is told in a message.
 */
export function ActionButton({ label, pendingLabel, action, hidden, variant = 'primary', fullWidth, hiddenText, onDone }: ActionButtonProps) {
  const [refusal, setRefusal] = useState<Extract<AdminResult, { ok: false }> | null>(null)
  useWhenHidden(() => setRefusal(null))
  const send = useSendOnce(action, { about: () => subjectOf(label, hidden), opened: pageRead })
  const [pending, startSending] = useSending()
  const late = useLateRefusal()
  // The former refusal goes while the step is sent again, so that the next one is announced even in the same words.
  const refused = pending ? null : refusal

  /** Nothing is returned: React would hold every link until a promise has settled (src/ui/leaving.ts). */
  function submit(form: FormData) {
    if (pending) return
    const from = late.madeOn()
    startSending(async () => {
      setRefusal(null)
      const result = await send(null, form)
      if (!result.ok) {
        if (!late.tell(result, from)) setRefusal(result)
      } else if (onDone) onDone(result)
      else if (result.message) toast({ message: result.message })
    })
  }

  return (
    <form action={submit} className={fullWidth ? `${styles.form} ${styles.full}` : styles.form}>
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <Button type="submit" variant={variant} fullWidth={fullWidth} loading={pending} loadingLabel={pendingLabel}>
        {label}
        {hiddenText ? <span className="visually-hidden">{hiddenText}</span> : null}
      </Button>
      {refused ? (
        <p role="alert" className={styles.alert}>
          <Icon name="alert" size={16} />
          <span>{refused.message}</span>
        </p>
      ) : null}
      {refused?.conflict ? (
        <Button type="button" variant="text" onClick={() => window.location.reload()}>
          Open latest version
        </Button>
      ) : null}
    </form>
  )
}
