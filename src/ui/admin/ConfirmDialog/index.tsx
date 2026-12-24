'use client'

import { startTransition, useEffect, useId, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react'
import { refusalSummary, type AdminResult } from '@/lib/admin-result'
import { Button } from '@/ui/Button'
import { Checkbox } from '@/ui/Checkbox'
import { Drawer } from '@/ui/Drawer'
import { ConflictNotice } from '@/ui/admin/DraftBar/ConflictNotice'
import { OfficeForm } from '@/ui/admin/OfficeForm'
import { nowInFields, pageRead } from '@/ui/admin/PageRead'
import { useLateRefusal } from '@/ui/admin/useLateRefusal'
import { useSendOnce } from '@/ui/admin/useSendOnce'
import { useWhenHidden } from '@/ui/admin/ResetWhenHidden'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { Select } from '@/ui/Select'
import { TextInput } from '@/ui/TextInput'
import { Textarea } from '@/ui/Textarea'
import { toast } from '@/ui/Toast'
import { useSending } from '@/ui/useSending'
import { subjectOf } from './subject'
import { useHiddenAsOpened } from './useHiddenAsOpened'
import styles from './ConfirmDialog.module.css'

/** A Server Action from src/app/actions/admin/*: (previous result, the form's fields) → result. */
export type ConfirmAction = (previous: AdminResult | null, form: FormData) => Promise<AdminResult>

export interface ConfirmField {
  /** The form field's name; a `fieldErrors[name]` from the action appears beside it. */
  name: string
  label: string
  /** A `checkbox` sends "on" when it is ticked ("Tell the customer"); it is ticked at first when `defaultValue` is "on". */
  kind?: 'text' | 'textarea' | 'select' | 'number' | 'date' | 'datetime-local' | 'checkbox'
  /** For `select`. The first is chosen unless `defaultValue` says otherwise. */
  options?: readonly { value: string; label: string }[]
  hint?: string
  optional?: boolean
  defaultValue?: string
  /** For a date, or a date and time: it begins with the moment the dialog is opened. */
  startsNow?: boolean
  /** For a date: a `defaultValue` that has gone by the time the dialog is opened gives way to that day. */
  fromToday?: boolean
  inputMode?: 'text' | 'numeric' | 'decimal' | 'email' | 'tel'
  autoComplete?: string
  maxLength?: number
  /** Words offered as a `text` is typed. */
  suggestions?: readonly string[]
}

export interface ConfirmDialogProps {
  /** The dialog's heading, a question: "Cancel order SF-0421?" */
  title: string
  /** The confirming button names exactly what it does: "Cancel order SF-0421". */
  confirmLabel: string
  /** Shown on the button and announced while the action runs: "Cancelling order". */
  pendingLabel?: string
  /** The button that closes without doing anything. Default "Cancel"; name what stays when the step itself cancels ("Keep order"). */
  cancelLabel?: string
  /** What will happen, in a sentence or two ("2 items will be returned to stock. ₹68,500 will be refunded to the card ending 4417."). */
  children?: ReactNode
  /** Fields to fill in before confirming (a reason, an amount, a note). */
  fields?: readonly ConfirmField[]
  /** Sent with the form, unseen: { number: 'SF-0421' }. */
  hidden?: Record<string, string>
  action: ConfirmAction
  /**
   * The button that opens the dialog. Leave it out to open the dialog yourself with `open` and
   * `onClose` (from a Client Component).
   */
  trigger?: {
    label: string
    variant?: 'primary' | 'secondary' | 'text'
    fullWidth?: boolean
    disabled?: boolean
    /** Words read after the label by screen readers only, when several buttons share a label: " version 3" after "Restore". */
    hiddenText?: string
  }
  open?: boolean
  onClose?: () => void
  /** After the action succeeds and the dialog has closed. By default its `message` is shown as a toast. */
  onDone?: (result: Extract<AdminResult, { ok: true }>) => void
}

/**
 * Asks before anything that cannot be undone (cancelling an order, issuing a refund, deactivating
 * a staff member), in the shop's Drawer: a bottom sheet on phones, a panel on the right from
 * 768 px; focus kept inside, Esc and Cancel close it, focus returns to the button that opened it.
 * The confirming button names the action ("Cancel order SF-0421"), shows that it is working,
 * and cannot be pressed twice. A refusal is announced inside the dialog, each field's problem
 * beside the field, and the dialog stays open with what was typed; success closes it. When someone
 * else changed first what the dialog shows (`conflict`), it says who and when, with a button that
 * opens the latest version. Filled in and then closed by Esc or a press beside it, it opens again with
 * what was typed, unless what it is about has changed since; Cancel gives that up. Closed while its step is
 * still being saved, it opens again as it is until the answer has come: that answer would close a second form.
 *
 *   <ConfirmDialog
 *     trigger={{ label: 'Cancel order', variant: 'secondary' }}
 *     title="Cancel order SF-0421?"
 *     confirmLabel="Cancel order SF-0421"
 *     pendingLabel="Cancelling order"
 *     cancelLabel="Keep order"
 *     hidden={{ number: 'SF-0421' }}
 *     fields={[{ name: 'reason', label: 'Reason', kind: 'select', options: REASONS }]}
 *     action={cancelOrderAction}
 *   >
 *     <p>2 items will be returned to stock. A message is queued for the customer.</p>
 *   </ConfirmDialog>
 */
export function ConfirmDialog({
  title,
  confirmLabel,
  pendingLabel = 'Please wait',
  cancelLabel = 'Cancel',
  children,
  fields = [],
  hidden = {},
  action,
  trigger,
  open: openProp,
  onClose,
  onDone,
}: ConfirmDialogProps) {
  const [ownOpen, setOwnOpen] = useState(false)
  const controlled = openProp !== undefined
  const open = controlled ? openProp : ownOpen
  // A fresh form (no old answer, default values) each time the dialog opens; the old one stays
  // in place while the dialog slides away. One left with something filled in is taken up again.
  const subject = subjectOf(title, hidden, fields)
  const [wasOpen, setWasOpen] = useState(open)
  const [form, setForm] = useState(() => ({ generation: open ? 1 : 0, about: subject, read: pageRead() }))
  const [left, setLeft] = useState(false)
  const [saving, setSaving] = useState(false)
  const editedRef = useRef(false)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      if (!saving && (!left || form.about !== subject)) setForm({ generation: form.generation + 1, about: subject, read: pageRead() })
      setLeft(false)
    }
  }

  // Kept here, not in the dialog: closed after a lost connection and opened again, it is still the same form,
  // unless the page has been read again meanwhile.
  const send = useSendOnce(action, { about: () => form.about, opened: () => form.read })

  function close() {
    setLeft(false)
    if (controlled) onClose?.()
    else setOwnOpen(false)
  }

  function leave() {
    close()
    setLeft(editedRef.current)
  }

  // The router keeps a page that is left in the document, hidden: a confirmation left open there
  // is closed, so it is not waiting open on the way back.
  useWhenHidden(close)

  return (
    <>
      {trigger ? (
        <Button
          variant={trigger.variant ?? 'secondary'}
          fullWidth={trigger.fullWidth}
          disabled={trigger.disabled}
          aria-haspopup="dialog"
          onClick={() => setOwnOpen(true)}
        >
          {trigger.label}
          {trigger.hiddenText ? <span className="visually-hidden">{trigger.hiddenText}</span> : null}
        </Button>
      ) : null}
      <Drawer open={open} onClose={leave} title={title} side="bottom" width={460}>
        {form.generation > 0 ? (
          <ConfirmForm
            key={form.generation}
            confirmLabel={confirmLabel}
            pendingLabel={pendingLabel}
            cancelLabel={cancelLabel}
            fields={fields}
            hidden={hidden}
            shown={open}
            editedRef={editedRef}
            action={send}
            onSaving={setSaving}
            onCancel={close}
            onSuccess={(result) => {
              close()
              if (onDone) onDone(result)
              else if (result.message) toast({ message: result.message })
            }}
          >
            {children}
          </ConfirmForm>
        ) : null}
      </Drawer>
    </>
  )
}

interface ConfirmFormProps {
  confirmLabel: string
  pendingLabel: string
  cancelLabel: string
  fields: readonly ConfirmField[]
  hidden: Record<string, string>
  /** Whether the dialog is open. */
  shown: boolean
  /** Something has been filled in. */
  editedRef: RefObject<boolean>
  action: ConfirmAction
  /** As it is sent, and again with the answer. */
  onSaving: (saving: boolean) => void
  onCancel: () => void
  onSuccess: (result: Extract<AdminResult, { ok: true }>) => void
  children?: ReactNode
}

function ConfirmForm({ confirmLabel, pendingLabel, cancelLabel, fields, hidden, shown, editedRef, action, onSaving, onCancel, onSuccess, children }: ConfirmFormProps) {
  const id = useId()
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

  // After a refusal, focus moves to the first field with a problem, else to the message.
  useEffect(() => {
    if (!result || result.ok) return
    const first = fields.find((f) => errors[f.name])
    const target = first ? formRef.current?.querySelector<HTMLElement>(`[name="${CSS.escape(first.name)}"]`) : (messageRef.current ?? conflictRef.current)
    target?.focus()
    // Only when a new result arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result])

  function submit(event: FormEvent<HTMLFormElement>) {
    // Sent from here rather than as a form action, so what was typed stays after a refusal.
    event.preventDefault()
    if (pending) return
    const data = new FormData(event.currentTarget)
    const from = late.madeOn()
    onSaving(true)
    startSending(async () => {
      const next = await action(result, data)
      // Updates after an await need their own transition, so they land with the end of `pending`
      // (the fields are enabled again by the time focus moves to the first one with a problem).
      startTransition(() => {
        onSaving(false)
        setResult(next)
        if (next.ok) onSuccess(next)
        else late.tell(next, from)
      })
    })
  }

  // Problems with the fields here are announced beside them; the summary is then read, not announced again.
  const fieldNames = fields.map((f) => f.name)
  const announcedByFields = fieldNames.some((name) => errors[name])
  const conflict = result && !result.ok && result.conflict ? result.message : null
  const summary = result && !result.ok && !conflict ? refusalSummary(result, fieldNames) : null

  return (
    <OfficeForm ref={formRef} className={styles.form} onSubmit={submit} onInput={() => (editedRef.current = true)} noValidate aria-busy={pending || undefined}>
      {sent.map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {children ? <div className={styles.body}>{children}</div> : null}

      {fields.length ? (
        <div className={styles.fields}>
          {fields.map((field, index) => (
            <ConfirmFieldControl
              key={field.name}
              id={`${id}-${field.name}`}
              field={field.startsNow || (field.fromToday && (field.defaultValue ?? '') < opened.date) ? { ...field, defaultValue: field.kind === 'date' ? opened.date : opened.dateTime } : field}
              error={errors[field.name]}
              disabled={pending}
              autoFocus={index === 0}
            />
          ))}
        </div>
      ) : null}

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

interface ConfirmFieldControlProps {
  id: string
  field: ConfirmField
  error?: string
  disabled: boolean
  /** The first field takes focus when the dialog opens (the Drawer looks for data-autofocus). */
  autoFocus: boolean
}

function ConfirmFieldControl({ id, field, error, disabled, autoFocus }: ConfirmFieldControlProps) {
  const kind = field.kind ?? 'text'
  if (kind === 'checkbox') {
    return <Checkbox id={id} name={field.name} label={field.label} hint={field.hint} defaultChecked={field.defaultValue === 'on'} disabled={disabled} data-autofocus={autoFocus || undefined} />
  }
  return (
    <Field id={id} label={field.label} hint={field.hint} error={error} optional={field.optional}>
      {(fieldProps) => {
        const control = autoFocus ? { ...fieldProps, 'data-autofocus': true } : fieldProps
        return kind === 'select' ? (
          <Select {...control} name={field.name} defaultValue={field.defaultValue ?? field.options?.[0]?.value} disabled={disabled}>
            {(field.options ?? []).map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        ) : kind === 'textarea' ? (
          <Textarea {...control} name={field.name} defaultValue={field.defaultValue} maxLength={field.maxLength} disabled={disabled} rows={3} />
        ) : (
          <>
            <TextInput
              {...control}
              name={field.name}
              type={kind}
              defaultValue={field.defaultValue}
              inputMode={field.inputMode}
              autoComplete={field.autoComplete ?? 'off'}
              maxLength={field.maxLength}
              list={field.suggestions ? `${id}-suggestions` : undefined}
              disabled={disabled}
            />
            {field.suggestions ? (
              <datalist id={`${id}-suggestions`}>
                {field.suggestions.map((suggestion) => (
                  <option key={suggestion} value={suggestion} />
                ))}
              </datalist>
            ) : null}
          </>
        )
      }}
    </Field>
  )
}
