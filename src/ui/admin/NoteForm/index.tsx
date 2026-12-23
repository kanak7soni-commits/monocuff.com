'use client'

import { useId, useRef, useState, useTransition, type FormEvent } from 'react'
import type { AdminResult } from '@/lib/admin-result'
import type { ConfirmAction } from '@/ui/admin/ConfirmDialog'
import { OfficeForm } from '@/ui/admin/OfficeForm'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Textarea } from '@/ui/Textarea'
import { toast } from '@/ui/Toast'
import styles from './NoteForm.module.css'

/**
 * An internal note on an order (never shown to the customer). The note clears once it is saved
 * and appears in the list as the page refreshes; a refusal keeps what was typed and puts the
 * problem beside the field. Sent from here rather than as a form action, so a refused note is not
 * cleared, and the form waits until the page is ready (OfficeForm).
 */
export function NoteForm({ number, action }: { number: string; action: ConfirmAction }) {
  const id = useId()
  const fieldRef = useRef<HTMLTextAreaElement>(null)
  const [error, setError] = useState<string | undefined>()
  const [generation, setGeneration] = useState(0)
  const [pending, startTransition] = useTransition()

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const data = new FormData(event.currentTarget)
    startTransition(async () => {
      let result: AdminResult
      try {
        result = await action(null, data)
      } catch {
        result = { ok: false, message: 'Your changes could not be saved. Please check your connection and try again.' }
      }
      startTransition(() => {
        if (result.ok) {
          setError(undefined)
          setGeneration((n) => n + 1)
          toast({ message: result.message ?? 'Note added.' })
        } else {
          setError(result.fieldErrors?.body ?? result.message)
          fieldRef.current?.focus()
        }
      })
    })
  }

  return (
    <OfficeForm onSubmit={submit} className={styles.form} noValidate aria-busy={pending || undefined}>
      <input type="hidden" name="number" value={number} />
      <Field id={`${id}-body`} label="Add a note" hint="Visible to staff only." error={error}>
        {(p) => <Textarea key={generation} ref={fieldRef} {...p} name="body" rows={3} maxLength={1000} disabled={pending} />}
      </Field>
      <div>
        <Button type="submit" variant="secondary" loading={pending} loadingLabel="Adding note">
          Add note
        </Button>
      </div>
    </OfficeForm>
  )
}
