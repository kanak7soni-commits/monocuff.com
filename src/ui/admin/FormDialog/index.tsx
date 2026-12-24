'use client'

import { startTransition, useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react'
import { refusalSummary, type AdminResult } from '@/lib/admin-result'
import { Button } from '@/ui/Button'
import { Drawer } from '@/ui/Drawer'
import { ConflictNotice } from '@/ui/admin/DraftBar/ConflictNotice'
import { useWhenHidden } from '@/ui/admin/ResetWhenHidden'
import { Icon } from '@/ui/Icon'
import { toast } from '@/ui/Toast'
import type { ConfirmAction } from '@/ui/admin/ConfirmDialog'
import { subjectOf } from '@/ui/admin/ConfirmDialog/subject'
import { useHiddenAsOpened } from '@/ui/admin/ConfirmDialog/useHiddenAsOpened'
import { OfficeForm } from '@/ui/admin/OfficeForm'
import { nowInFields, pageRead } from '@/ui/admin/PageRead'
import { useLateRefusal } from '@/ui/admin/useLateRefusal'
import { useSendOnce } from '@/ui/admin/useSendOnce'
import { useSending } from '@/ui/useSending'
import styles from './FormDialog.module.css'

export interface FormDialogFieldsProps {
  /** Each field's problem from the last answer, by the field's `name`. */
  errors: Record<string, string>
  /** True while the action runs: fields should be disabled. */
  pending: boolean
  /** The moment the dialog was opened, as a date and a date and time field hold it: what such a field begins with. */
  opened: { date: string; dateTime: string }
}

export interface FormDialogProps {
  /** The dialog's heading: "Refund return RT-0120". */
  title: string
  /** The confirming button names what it does: "Refund ₹14,500". */
  confirmLabel: string
  /** Shown and announced while the action runs: "Refunding". */
  pendingLabel?: string
  cancelLabel?: string
  /** The button that opens the dialog. */
  trigger: { label: string; variant?: 'primary' | 'secondary' | 'text'; fullWidth?: boolean; /** Read after the label by screen readers only, when several buttons share a label. */ hiddenText?: string }
  /** Sent with the form, unseen ({ number: 'RT-0120' }). */
  hidden?: Record<string, string>
  action: ConfirmAction
  /** What will happen, above the fields. */
  intro?: ReactNode
  /** The fields, given their errors; the first control should carry `data-autofocus`. */
  children: (props: FormDialogFieldsProps) => ReactNode
  /** The names of the fields, in order, so focus can go to the first one with a problem. */
  fieldNames: readonly string[]
  /** As the dialog is opened with a fresh form, when the caller keeps something of the last time. */
  onOpen?: () => void
  /** After the action succeeds and the dialog has closed. By default its `message` is shown as a toast. */
  onDone?: (result: Extract<AdminResult, { ok: true }>) => void
}

/**
 * ConfirmDialog for forms whose fields depend on each other (a refund's destination, a return's
 * items): the same Drawer, focus handling, refusal beside each field, words kept after Esc and toast on
 * success, with the fields drawn by the caller. Used for anything that cannot be undone.
 */
export function FormDialog({
  title,
  confirmLabel,
  pendingLabel = 'Please wait',
  cancelLabel = 'Cancel',
  trigger,
  hidden = {},
  action,
  intro,
  children,
  fieldNames,
  onOpen,
  onDone,
}: FormDialogProps) {
  const subject = subjectOf(title, hidden)
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState({ generation: 0, about: subject, read: 0 })
  // A form left with something filled in, by Esc or a press beside it, is taken up again at the next opening,
  // unless what it is about has changed since; one still being saved, in any case, until the answer has come.
  const [left, setLeft] = useState(false)
  const [saving, setSaving] = useState(false)
  const editedRef = useRef(false)
  // Kept here, not in the dialog: closed after a lost connection and opened again, it is still the same form,
  // unless the page has been read again meanwhile.
  const send = useSendOnce(action, { about: () => form.about, opened: () => form.read })

  function close() {
    setLeft(false)
    setOpen(false)
  }
  useWhenHidden(close)

  return (
    <>
      <Button
        variant={trigger.variant ?? 'secondary'}
        fullWidth={trigger.fullWidth}
        aria-haspopup="dialog"
        onClick={() => {
          if (!saving && (!left || form.about !== subject)) {
            onOpen?.()
            setForm({ generation: form.generation + 1, about: subject, read: pageRead() })
          }
          setLeft(false)
          setOpen(true)
        }}
      >
        {trigger.label}
        {trigger.hiddenText ? <span className="visually-hidden">{trigger.hiddenText}</span> : null}
      </Button>
      <Drawer
        open={open}
        onClose={() => {
          close()
          setLeft(editedRef.current)
        }}
        title={title}
        side="bottom"
        width={520}
      >
        {form.generation > 0 ? (
          <DialogForm
            key={form.generation}
            confirmLabel={confirmLabel}
            pendingLabel={pendingLabel}
            cancelLabel={cancelLabel}
            hidden={hidden}
            shown={open}
            editedRef={editedRef}
            action={send}
            onSaving={setSaving}
            intro={intro}
            fieldNames={fieldNames}
            onCancel={close}
            onSuccess={(result) => {
              close()
              if (onDone) onDone(result)
              else if (result.message) toast({ message: result.message })
            }}
          >
            {children}
          </DialogForm>
        ) : null}
      </Drawer>
    </>
  )
}

interface DialogFormProps {
  confirmLabel: string
  pendingLabel: string
  cancelLabel: string
  hidden: Record<string, string>
  /** Whether the dialog is open. */
  shown: boolean
  /** Something has been filled in. */
  editedRef: RefObject<boolean>
  action: ConfirmAction
  /** As it is sent, and again with the answer. */
  onSaving: (saving: boolean) => void
  intro?: ReactNode
  fieldNames: readonly string[]
  onCancel: () => void
  onSuccess: (result: Extract<AdminResult, { ok: true }>) => void
  children: (props: FormDialogFieldsProps) => ReactNode
}

function DialogForm({ confirmLabel, pendingLabel, cancelLabel, hidden, shown, editedRef, action, onSaving, intro, fieldNames, onCancel, onSuccess, children }: DialogFormProps) {
  const formRef = useRef<HTMLFormElement>(null)
  const messageRef = useRef<HTMLParagraphElement>(null)
  const conflictRef = useRef<HTMLDivElement>(null)
  const sent = useHiddenAsOpened(hidden)
  const [opened] = useState(nowInFields)
  const late = useLateRefusal(shown)
  const [result, setResult] = useState<AdminResult | null>(null)
  const [pending, startSending] = useSending()
  const errors = result && !result.ok ? (result.fieldErrors ?? {}) : {}

  useEffect(() => {
    editedRef.current = false
  }, [editedRef])

  useEffect(() => {
    if (!result || result.ok) return
    const first = fieldNames.find((name) => errors[name])
    const target = first ? formRef.current?.querySelector<HTMLElement>(`[name="${CSS.escape(first)}"]`) : (messageRef.current ?? conflictRef.current)
    target?.focus()
    // Only when a new answer arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const data = new FormData(event.currentTarget)
    const from = late.madeOn()
    onSaving(true)
    startSending(async () => {
      const next = await action(result, data)
      startTransition(() => {
        onSaving(false)
        setResult(next)
        if (next.ok) onSuccess(next)
        else late.tell(next, from)
      })
    })
  }

  const announcedByFields = fieldNames.some((name) => errors[name])
  const conflict = result && !result.ok && result.conflict ? result.message : null
  const summary = result && !result.ok && !conflict ? refusalSummary(result, fieldNames) : null

  return (
    <OfficeForm ref={formRef} className={styles.form} onSubmit={submit} onInput={() => (editedRef.current = true)} noValidate aria-busy={pending || undefined}>
      {sent.map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {intro ? <div className={styles.intro}>{intro}</div> : null}
      <div className={styles.fields}>{children({ errors, pending, opened })}</div>
      {conflict ? (
        <div ref={conflictRef} tabIndex={-1} className={styles.conflict}>
          <ConflictNotice message={conflict} />
        </div>
      ) : null}
      {summary ? (
        <p ref={messageRef} tabIndex={-1} role={announcedByFields ? undefined : 'alert'} className={styles.alert}>
          <Icon name="alert" size={16} />
          <span>{summary}</span>
        </p>
      ) : null}
      <div className={styles.buttons}>
        <Button type="submit" fullWidth loading={pending} loadingLabel={pendingLabel}>
          {confirmLabel}
        </Button>
        <Button variant="text" onClick={onCancel} className={styles.cancel}>
          {cancelLabel}
        </Button>
      </div>
    </OfficeForm>
  )
}
