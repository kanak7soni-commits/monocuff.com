'use client'

import { startTransition, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import type { AdminFailure, AdminResult } from '@/lib/admin-result'
import { Icon } from '@/ui/Icon'
import { toast } from '@/ui/Toast'
import { ConflictNotice } from '@/ui/admin/DraftBar/ConflictNotice'
import { useLateRefusal } from '@/ui/admin/useLateRefusal'
import { useSendOnce } from '@/ui/admin/useSendOnce'
import { stillIn } from '@/ui/still-there'
import { useSending } from '@/ui/useSending'
import { useFinished } from '@/ui/useWhenHidden'
import styles from './AdminForm.module.css'

/** Said when a refusal's fields have all been changed since the form was sent. */
export const NOT_SAVED = 'Your changes have not been saved. Please try again.'

/**
 * Tells an office form that some of its fields were filled in for the person (a city from its PIN
 * code, a customer found by mobile), as typing would: the problems shown beside them go.
 */
export function fieldsFilled(form: HTMLFormElement | null | undefined, names: readonly string[]): void {
  for (const name of names) (form?.elements.namedItem(name) as Element | null)?.dispatchEvent(new Event('input', { bubbles: true }))
}

/** A Server Action from src/app/actions/admin/* (or a function with the same shape). */
export type AdminFormAction<Result extends AdminResult<object>> = (previous: Result | null, form: FormData) => Promise<Result>

export interface UseAdminFormOptions<Result extends AdminResult<object>> {
  /** After a success. By default its message is shown as a toast. `there`: whether whoever sent the form is still at it, so that the focus may be moved. */
  onSuccess?: (result: Extract<Result, { ok: true }>, there: boolean) => void
  /** Empty the form after a success (an adjustment, a new colour), so it is ready for the next. */
  resetOnSuccess?: boolean
  /** What makes a form that is sent again another one, not the first corrected (useSendOnce): the words of a note. */
  about?: (form: FormData) => string
}

export interface AdminForm<Result extends AdminResult<object>> {
  /** The form's onSubmit. */
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  pending: boolean
  result: Result | null
  /** The problem with each field, by its name; a field changed since the refusal no longer has one. */
  errors: Record<string, string>
  /** The refusal's message when no field shows it (announce it with FormAlert). */
  problem: string | null
}

/**
 * An office form that sends its fields to a Server Action without leaving the page: what was
 * typed stays after a refusal (a form action would clear it), each field's problem is returned
 * by name to show beside it, focus moves to the first field with a problem (or to the message),
 * a field's problem clears as soon as that field is changed (and a field changed while the form
 * was on its way gets none: what was judged is no longer there), the form cannot be sent twice while
 * it is working, and a success is confirmed in a toast. A refusal that comes after its page has been left is
 * told in one too, with the way back; and one that comes once they are at another form of the page, where they keep the focus.
 *
 *   const form = useAdminForm(updatePriceAction)
 *   <OfficeForm onSubmit={form.onSubmit} noValidate>
 *     <Field id="price" label="Price" error={form.errors.price}>…</Field>
 *     <FormAlert form={form} />
 *     <Button type="submit" loading={form.pending} loadingLabel="Saving price">Save price</Button>
 *   </OfficeForm>
 */
export function useAdminForm<Result extends AdminResult<object>>(action: AdminFormAction<Result>, options: UseAdminFormOptions<Result> = {}): AdminForm<Result> {
  // The form last sent (from its submit event), to move focus in and to empty after a success.
  const formRef = useRef<HTMLFormElement | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  // Whether a field of this form shows one of the refusal's problems (then the message is not repeated).
  const [shownByField, setShownByField] = useState(false)
  const [pending, startSending] = useSending()
  const late = useLateRefusal()
  const send = useSendOnce(action, { about: options.about })
  const finished = useFinished()
  // Each sending is numbered, and the fields changed since it are noted at once (by name): what the
  // server judged is no longer what those fields hold, so their problems are not shown. A field
  // changed while the form is on its way counts too: the refusal that comes back after it does not
  // put a problem back on a field already corrected.
  const sending = useRef<{ number: number; changed: Set<string> }>({ number: 0, changed: new Set() })
  // The refusal was told in a message, as whoever sent the form had gone on.
  const told = useRef(false)
  // The sending the result answers, and the fields rendered as changed since a sending.
  const [answered, setAnswered] = useState(0)
  const [edited, setEdited] = useState<{ sending: number; names: ReadonlySet<string> }>({ sending: 0, names: new Set() })
  const errors = useMemo(() => {
    const all = result && !result.ok ? (result.fieldErrors ?? {}) : {}
    if (edited.sending !== answered || edited.names.size === 0) return all
    return Object.fromEntries(Object.entries(all).filter(([name]) => !edited.names.has(name)))
  }, [result, answered, edited])

  // From the first sending on, every change to a named field (typed in, chosen) is noted against the
  // sending in hand. Listened for on the form itself, so no field has to report it.
  const listening = useRef<{ form: HTMLFormElement; stop: () => void } | null>(null)
  useEffect(() => () => listening.current?.stop(), [])
  function listen(form: HTMLFormElement) {
    if (listening.current?.form === form) return
    listening.current?.stop()
    const changed = (event: Event) => {
      const name = (event.target as HTMLInputElement | null)?.name
      const now = sending.current
      if (!name || now.changed.has(name)) return
      now.changed.add(name)
      const number = now.number
      // Not urgent: an urgent update from this listener renders before React's own change handler has
      // read the keystroke, and the field (controlled by the same component) would lose it. An update
      // function, so it adds to whatever the result's own note holds, in whichever order they render.
      startTransition(() =>
        setEdited((current) => {
          const names = current.sending === number ? current.names : new Set<string>()
          return names.has(name) ? current : { sending: number, names: new Set([...names, name]) }
        }),
      )
    }
    form.addEventListener('input', changed)
    form.addEventListener('change', changed)
    listening.current = {
      form,
      stop: () => {
        form.removeEventListener('input', changed)
        form.removeEventListener('change', changed)
      },
    }
  }

  // After a refusal, focus moves to the first field with a problem, in the form's order, else to the
  // message; unless every field with a problem has been changed since (the person is already at it), or they have gone on.
  useEffect(() => {
    if (!result || result.ok || told.current) return
    const form = formRef.current
    if (!form) return
    const all = Object.keys(result.fieldErrors ?? {})
    const named = all.filter((name) => !sending.current.changed.has(name))
    if (all.length > 0 && named.length === 0) return
    const field = [...form.elements].find((element): element is HTMLElement => {
      const name = (element as HTMLInputElement).name
      // A field of a list's row has no name of its own (the list is sent as one hidden field), and says so itself.
      if (!name) return element.getAttribute('aria-invalid') === 'true'
      return named.includes(name) && (element as HTMLInputElement).type !== 'hidden'
    })
    ;(field ?? form.querySelector<HTMLElement>('[data-form-alert]'))?.focus()
  }, [result])

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const form = event.currentTarget
    formRef.current = form
    listen(form)
    // A new sending: what the fields hold now is what the server judges.
    const number = sending.current.number + 1
    sending.current = { number, changed: new Set() }
    // The button pressed is sent too when it has a name ("Save draft" and "Publish" in one form send `intent`).
    const submitter = (event.nativeEvent as SubmitEvent).submitter
    const data = new FormData(form, submitter && submitter.getAttribute('name') ? submitter : undefined)
    const from = late.madeOn(form)
    startSending(async () => {
      const next = await send(result, data)
      // The fields changed while it was on its way (by name).
      const changed = new Set(sending.current.number === number ? sending.current.changed : [])
      const shown =
        !next.ok &&
        Object.keys(next.fieldErrors ?? {}).some((name) => {
          const element = formRef.current?.elements.namedItem(name)
          return !changed.has(name) && Boolean(element) && (element as HTMLInputElement).type !== 'hidden'
        })
      startTransition(() => {
        setResult(next)
        setAnswered(number)
        setEdited({ sending: number, names: changed })
        setShownByField(shown)
        if (next.ok) {
          finished()
          if (options.resetOnSuccess) formRef.current?.reset()
          if (options.onSuccess) options.onSuccess(next as Extract<Result, { ok: true }>, stillIn(form))
          else if (next.message) toast({ message: next.message })
        } else told.current = late.tell(next, from)
      })
    })
  }

  // Refused, but every field it was about has been changed since (corrected while the form was on its
  // way): nothing to point at, only that nothing was saved.
  const allChanged = Boolean(result && !result.ok && result.fieldErrors && Object.keys(result.fieldErrors).length > 0 && Object.keys(result.fieldErrors).every((name) => !(name in errors)))
  const problem =
    result && !result.ok
      ? shownByField
        ? null
        : allChanged
          ? NOT_SAVED
          : [...new Set([result.message, ...Object.values(errors)])].join(' ')
      : null

  return { onSubmit, pending, result, errors, problem }
}

/**
 * The form's refusal when no field shows it ("Only managers and owners can do this."), announced
 * at once. When fields show the problems, nothing more is said, unless `summary` asks for a quiet
 * line by the button (long forms, where the fields with problems may be out of sight). What someone
 * else changed first, or the same form had saved before, offers the latest version.
 */
export function FormAlert<Result extends AdminResult<object>>({ form, summary = false, className }: { form: AdminForm<Result>; summary?: boolean; className?: string }) {
  const failed: AdminFailure | null = form.result && !form.result.ok ? form.result : null
  if (!failed) return null
  if (failed.conflict) {
    return (
      <div className={[styles.conflict, className].filter(Boolean).join(' ')} tabIndex={-1} data-form-alert>
        <ConflictNotice message={failed.message} />
      </div>
    )
  }
  if (!form.problem) {
    // Every field it was about has been changed since: nothing is left beside any of them.
    if (!summary || Object.keys(form.errors).length === 0) return null
    return (
      <p className={[styles.summary, className].filter(Boolean).join(' ')} tabIndex={-1} data-form-alert>
        {failed.message} Errors are shown beside each field.
      </p>
    )
  }
  return (
    <p role="alert" className={[styles.alert, className].filter(Boolean).join(' ')} tabIndex={-1} data-form-alert>
      <Icon name="alert" size={16} />
      <span>{form.problem}</span>
    </p>
  )
}
