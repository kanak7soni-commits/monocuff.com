'use client'

import { startTransition, useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react'
import { refused, type AdminResult } from '@/lib/admin-result'
import { givenName } from '@/lib/given-name'
import { OfficeForm } from '@/ui/admin/OfficeForm'
import { useLateRefusal } from '@/ui/admin/useLateRefusal'
import { useSendOnce } from '@/ui/admin/useSendOnce'
import { Button } from '@/ui/Button'
import { Drawer } from '@/ui/Drawer'
import { useWhenHidden } from '@/ui/admin/ResetWhenHidden'
import { Icon } from '@/ui/Icon'
import { toast } from '@/ui/Toast'
import { useSending } from '@/ui/useSending'
import styles from './PasswordDialog.module.css'

/** Told after what has been done, when the dialog was closed before the answer came. */
const NOT_SHOWN = 'The temporary password could not be shown, as the dialog had been closed. Please reset the password to see a new one.'

/** What an action that makes a temporary password returns on success: the password, once, and whose it is. */
export type PasswordResult = AdminResult<{ password?: string; name?: string }>
export type PasswordAction = (previous: PasswordResult | null, form: FormData) => Promise<PasswordResult>

export interface PasswordDialogFieldsProps {
  /** Each field's problem from the last answer, by the field's `name`. */
  errors: Record<string, string>
  /** True while the action runs: fields should be disabled. */
  pending: boolean
}

export interface PasswordDialogProps {
  /** The dialog's heading: "Add staff member", "Reset Neha Kulkarni’s password?" */
  title: string
  /** The confirming button names what it does: "Add staff member", "Reset password". */
  confirmLabel: string
  /** Shown and announced while the action runs: "Adding staff member". */
  pendingLabel?: string
  cancelLabel?: string
  /**
   * The button that opens the dialog. `hidden` takes the button away but keeps the dialog in
   * place, so a password it is showing stays on screen when the page refreshes and the step no
   * longer applies (Reactivate, once the person is active again).
   */
  trigger: { label: string; variant?: 'primary' | 'secondary' | 'text'; fullWidth?: boolean; hidden?: boolean }
  /** The dialog's heading once the password is shown (the question in `title` has been answered). */
  doneTitle?: string
  /** Sent with the form, unseen ({ id }). */
  hidden?: Record<string, string>
  action: PasswordAction
  /** What will happen, above the fields. */
  intro?: ReactNode
  /** The fields, given their errors; the first control should carry `data-autofocus`. */
  children?: (props: PasswordDialogFieldsProps) => ReactNode
  /** The names of the fields, in order, so focus can go to the first one with a problem. */
  fieldNames?: readonly string[]
}

/**
 * A step that gives a staff member a temporary password (adding them, resetting their password,
 * reactivating them), in the shop's Drawer like ConfirmDialog. Once the step is done the dialog
 * shows the password, once, with a Copy button and how to pass it on; closing the dialog, or
 * leaving the page, forgets it. What was typed before that stays, as in FormDialog, when the dialog is closed by
 * Esc or a press beside it. Refusals are announced beside each field, as in ConfirmDialog. An
 * answer that comes after the dialog was closed is told in a message.
 */
export function PasswordDialog({
  title,
  doneTitle = 'Temporary password',
  confirmLabel,
  pendingLabel = 'Please wait',
  cancelLabel = 'Cancel',
  trigger,
  hidden = {},
  action,
  intro,
  children,
  fieldNames = [],
}: PasswordDialogProps) {
  const [open, setOpen] = useState(false)
  // Without a form the next opening begins a new one, and a password shown is dropped at once.
  const [begun, setBegun] = useState(false)
  const [revealed, setRevealed] = useState(false)
  const editedRef = useRef(false)
  const send = useSendOnce(action)
  const end = () => {
    setOpen(false)
    setBegun(false)
    setRevealed(false)
    editedRef.current = false
  }
  useWhenHidden(end)

  return (
    <>
      {trigger.hidden ? null : (
        <Button
          variant={trigger.variant ?? 'secondary'}
          fullWidth={trigger.fullWidth}
          aria-haspopup="dialog"
          onClick={() => {
            setBegun(true)
            setOpen(true)
          }}
        >
          {trigger.label}
        </Button>
      )}
      <Drawer open={open} onClose={() => (editedRef.current && !revealed ? setOpen(false) : end())} title={revealed ? doneTitle : title} side="bottom" width={520}>
        {begun ? (
          <DialogBody
            shown={open}
            confirmLabel={confirmLabel}
            pendingLabel={pendingLabel}
            cancelLabel={cancelLabel}
            hidden={hidden}
            action={send}
            intro={intro}
            fieldNames={fieldNames}
            editedRef={editedRef}
            onClose={end}
            onReveal={() => setRevealed(true)}
          >
            {children}
          </DialogBody>
        ) : null}
      </Drawer>
    </>
  )
}

interface DialogBodyProps {
  /** Whether the dialog is open. */
  shown: boolean
  confirmLabel: string
  pendingLabel: string
  cancelLabel: string
  hidden: Record<string, string>
  action: PasswordAction
  intro?: ReactNode
  fieldNames: readonly string[]
  /** Something has been filled in. */
  editedRef: RefObject<boolean>
  onClose: () => void
  /** The password is about to be shown. */
  onReveal: () => void
  children?: (props: PasswordDialogFieldsProps) => ReactNode
}

function DialogBody({ shown, confirmLabel, pendingLabel, cancelLabel, hidden, action, intro, fieldNames, editedRef, onClose, onReveal, children }: DialogBodyProps) {
  const formRef = useRef<HTMLFormElement>(null)
  const messageRef = useRef<HTMLParagraphElement>(null)
  const [result, setResult] = useState<PasswordResult | null>(null)
  const [pending, startSending] = useSending()
  const late = useLateRefusal(shown)
  const errors = result && !result.ok ? (result.fieldErrors ?? {}) : {}

  useEffect(() => {
    if (!result || result.ok) return
    const first = fieldNames.find((name) => errors[name])
    const target = first ? formRef.current?.querySelector<HTMLElement>(`[name="${CSS.escape(first)}"]`) : messageRef.current
    target?.focus()
    // Only when a new answer arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result])

  if (result?.ok && result.password) {
    return <Reveal password={result.password} name={result.name ?? 'The staff member'} message={result.message} onDone={onClose} />
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const data = new FormData(event.currentTarget)
    const from = late.madeOn()
    startSending(async () => {
      const next = await action(result, data)
      if (late.tell(next.ok ? refused(`${next.message ?? 'Done.'} ${NOT_SHOWN}`) : next, from)) {
        if (next.ok) onClose()
        return
      }
      startTransition(() => {
        setResult(next)
        if (next.ok && next.password) onReveal()
        // A success without a password to show (it should not happen) just closes, as ConfirmDialog does.
        if (next.ok && !next.password) {
          onClose()
          if (next.message) toast({ message: next.message })
        }
      })
    })
  }

  const known = new Set(fieldNames)
  const announcedByFields = Object.keys(errors).some((name) => known.has(name))
  const otherErrors = Object.entries(errors)
    .filter(([name]) => !known.has(name))
    .map(([, message]) => message)

  return (
    <OfficeForm ref={formRef} className={styles.form} onSubmit={submit} onInput={() => void (editedRef.current = true)} noValidate aria-busy={pending || undefined}>
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {intro ? <div className={styles.intro}>{intro}</div> : null}
      {children ? <div className={styles.fields}>{children({ errors, pending })}</div> : null}
      {result && !result.ok ? (
        <p ref={messageRef} tabIndex={-1} role={announcedByFields ? undefined : 'alert'} className={styles.alert}>
          <Icon name="alert" size={16} />
          <span>{[result.message, ...otherErrors.filter((m) => m !== result.message)].join(' ')}</span>
        </p>
      ) : null}
      <div className={styles.buttons}>
        <Button type="submit" fullWidth loading={pending} loadingLabel={pendingLabel} data-autofocus={children ? undefined : true}>
          {confirmLabel}
        </Button>
        <Button variant="text" onClick={onClose} className={styles.cancel}>
          {cancelLabel}
        </Button>
      </div>
    </OfficeForm>
  )
}

/** The temporary password, shown once: copy it, pass it on, done. */
function Reveal({ password, name, message, onDone }: { password: string; name: string; message?: string; onDone: () => void }) {
  const headingRef = useRef<HTMLHeadingElement>(null)
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null)

  // Focus moves to the news, so it is read out.
  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  async function copy() {
    try {
      await navigator.clipboard.writeText(password)
      setCopied('yes')
    } catch {
      setCopied('no')
    }
  }

  const first = givenName(name) ?? name
  return (
    <div className={styles.reveal}>
      <h3 ref={headingRef} tabIndex={-1} className={styles.revealTitle}>
        <Icon name="check-circle" size={20} />
        <span>{message ?? 'Done.'}</span>
      </h3>
      <div className={styles.secret}>
        <p className={styles.secretLabel}>
          Temporary password for {name}
        </p>
        <p className={styles.password} translate="no">
          {password}
        </p>
      </div>
      <ul className={styles.notes}>
        <li>Share it with {first} in person or by phone, not by email or chat.</li>
        <li>This password will not be shown again. {first} must set a new one when they sign in.</li>
      </ul>
      <p className={styles.copied} role="status">
        {copied === 'yes' ? 'Password copied.' : copied === 'no' ? 'The password could not be copied. Please copy it manually.' : ''}
      </p>
      <div className={styles.buttons}>
        <Button variant="secondary" fullWidth onClick={copy}>
          {copied === 'yes' ? 'Copied' : 'Copy password'}
        </Button>
        <Button fullWidth onClick={onDone}>
          Done
        </Button>
      </div>
    </div>
  )
}
