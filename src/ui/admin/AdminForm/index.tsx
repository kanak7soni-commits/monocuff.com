'use client'

import { startTransition as notUrgent, useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition, type FormEvent } from 'react'
import type { AdminResult } from '@/lib/admin-result'
import { Icon } from '@/ui/Icon'
import { toast } from '@/ui/Toast'
import styles from './AdminForm.module.css'

/** A Server Action from src/app/actions/admin/* (or a function with the same shape). */
export type AdminFormAction<Result extends AdminResult<object>> = (previous: Result | null, form: FormData) => Promise<Result>

export interface UseAdminFormOptions<Result extends AdminResult<object>> {
  /** After a success. By default its message is shown as a toast. */
  onSuccess?: (result: Extract<Result, { ok: true }>) => void
  /** Empty the form after a success (an adjustment, a new colour), so it is ready for the next. */
  resetOnSuccess?: boolean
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
 * a field's problem clears as soon as that field is changed, the form cannot be sent twice while
 * it is working, and a success is confirmed in a toast.
 *
 *   const form = useAdminForm(updatePriceAction)
 *   <form onSubmit={form.onSubmit} noValidate>
 *     <Field id="price" label="Price" error={form.errors.price}>…</Field>
 *     <FormAlert form={form} />
 *     <Button type="submit" loading={form.pending} loadingLabel="Saving the price">Save price</Button>
 *   </form>
 */
export function useAdminForm<Result extends AdminResult<object>>(action: AdminFormAction<Result>, options: UseAdminFormOptions<Result> = {}): AdminForm<Result> {
  // The form last sent (from its submit event), to move focus in and to empty after a success.
  const formRef = useRef<HTMLFormElement | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  // Whether a field of this form shows one of the refusal's problems (then the message is not repeated).
  const [shownByField, setShownByField] = useState(false)
  const [pending, startTransition] = useTransition()
  // The fields changed since the last refusal (by name): their problem is no longer shown.
  const [edited, setEdited] = useState<{ from: Result | null; names: ReadonlySet<string> }>({ from: null, names: new Set() })
  const errors = useMemo(() => {
    const all = result && !result.ok ? (result.fieldErrors ?? {}) : {}
    if (edited.from !== result || edited.names.size === 0) return all
    return Object.fromEntries(Object.entries(all).filter(([name]) => !edited.names.has(name)))
  }, [result, edited])

  // After a refusal, a field with a problem that is changed (typed in, chosen) drops its problem at once.
  // Listened for before the refusal is painted: a keystroke that comes as soon as the problem shows
  // (before a passive effect would run) still clears it.
  useLayoutEffect(() => {
    if (!result || result.ok || !result.fieldErrors) return
    const form = formRef.current
    if (!form) return
    const named = new Set(Object.keys(result.fieldErrors))
    const changed = (event: Event) => {
      const name = (event.target as HTMLInputElement | null)?.name
      if (!name || !named.has(name)) return
      // Not urgent: an urgent update from this listener renders before React's own change handler has
      // read the keystroke, and the field (controlled by the same component) would lose it.
      notUrgent(() =>
        setEdited((current) => {
          const names = current.from === result ? current.names : new Set<string>()
          return names.has(name) ? current : { from: result, names: new Set([...names, name]) }
        }),
      )
    }
    form.addEventListener('input', changed)
    form.addEventListener('change', changed)
    return () => {
      form.removeEventListener('input', changed)
      form.removeEventListener('change', changed)
    }
  }, [result])

  // After a refusal, focus moves to the first field with a problem, in the form's order, else to the message.
  useEffect(() => {
    if (!result || result.ok) return
    const form = formRef.current
    if (!form) return
    const named = Object.keys(result.fieldErrors ?? {})
    const field = [...form.elements].find((element): element is HTMLElement => {
      const name = (element as HTMLInputElement).name
      return Boolean(name) && named.includes(name) && (element as HTMLInputElement).type !== 'hidden'
    })
    ;(field ?? form.querySelector<HTMLElement>('[data-form-alert]'))?.focus()
  }, [result])

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    formRef.current = event.currentTarget
    // The button pressed is sent too when it has a name ("Save draft" and "Publish" in one form send `intent`).
    const submitter = (event.nativeEvent as SubmitEvent).submitter
    const data = new FormData(event.currentTarget, submitter && submitter.getAttribute('name') ? submitter : undefined)
    startTransition(async () => {
      let next: Result
      try {
        next = await action(result, data)
      } catch {
        next = { ok: false, message: 'That did not go through. Please check your connection and try again.' } as Result
      }
      const form = formRef.current
      const shown =
        !next.ok &&
        Object.keys(next.fieldErrors ?? {}).some((name) => {
          const element = form?.elements.namedItem(name)
          return Boolean(element) && (element as HTMLInputElement).type !== 'hidden'
        })
      startTransition(() => {
        setResult(next)
        setShownByField(shown)
        if (next.ok) {
          if (options.resetOnSuccess) formRef.current?.reset()
          if (options.onSuccess) options.onSuccess(next as Extract<Result, { ok: true }>)
          else if (next.message) toast({ message: next.message })
        }
      })
    })
  }

  const problem = result && !result.ok ? (shownByField ? null : [result.message, ...Object.values(errors).filter((m) => m !== result.message)].join(' ')) : null

  return { onSubmit, pending, result, errors, problem }
}

/**
 * The form's refusal when no field shows it ("Only managers and owners can do this."), announced
 * at once. When fields show the problems, nothing more is said, unless `summary` asks for a quiet
 * line by the button (long forms, where the fields with problems may be out of sight).
 */
export function FormAlert<Result extends AdminResult<object>>({ form, summary = false, className }: { form: AdminForm<Result>; summary?: boolean; className?: string }) {
  const failed = form.result && !form.result.ok ? form.result : null
  if (!failed) return null
  if (!form.problem) {
    if (!summary) return null
    return (
      <p className={[styles.summary, className].filter(Boolean).join(' ')} tabIndex={-1} data-form-alert>
        {failed.message} The problems are shown beside the fields.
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
