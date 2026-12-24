'use client'

import { useState, type ReactNode } from 'react'
import { confirmOpeningAction, reopenOpeningAction } from '@/app/actions/admin/before-opening'
import { NO_ANSWER, type AdminResult } from '@/lib/admin-result'
import type { OpeningKey } from '@/lib/before-opening'
import { ActionButton } from '@/ui/admin/ActionButton'
import { Icon } from '@/ui/Icon'
import { toast } from '@/ui/Toast'
import styles from './BeforeYouOpen.module.css'

/** A group of the list. It opens as it started, and stays as its reader leaves it while its lines are done one by one. */
export function Group({ label, state, startsOpen, children }: { label: string; state: string; startsOpen: boolean; children: ReactNode }) {
  const [open] = useState(startsOpen)
  return (
    <details className={styles.group} open={open}>
      <summary className={styles.summary}>
        <Icon name="chevron-down" size={16} className={styles.mark} />
        <h3 className={styles.groupTitle}>{label}</h3>
        <span className={styles.count}>{state}</span>
      </summary>
      {children}
    </details>
  )
}

/** Takes a confirmation back from the message about it, which the line's own button may no longer be there for. */
async function undo(line: OpeningKey) {
  const form = new FormData()
  form.set('line', line)
  const { ok, message = '' } = await reopenOpeningAction(null, form).catch((): AdminResult => ({ ok: false, message: NO_ANSWER }))
  toast({ message, tone: ok ? 'success' : 'info', action: ok ? undefined : { label: 'Try again', onClick: () => void undo(line) } })
}

/** Settles a line by hand, and takes that back: one button, so the keyboard keeps its place. */
export function ConfirmLine({ line, title, label, confirmed }: { line: OpeningKey; title: string; label: string; confirmed: boolean }) {
  return (
    <ActionButton
      variant="text"
      label={confirmed ? 'Undo' : label}
      hiddenText={` (${title})`}
      pendingLabel="Saving"
      hidden={{ line }}
      action={confirmed ? reopenOpeningAction : confirmOpeningAction}
      // The last line takes the whole list with it, and its Undo.
      onDone={({ message = '' }) => toast({ message, action: confirmed ? undefined : { label: 'Undo', onClick: () => void undo(line) } })}
    />
  )
}
