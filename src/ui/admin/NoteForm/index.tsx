'use client'

import { useId } from 'react'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import type { ConfirmAction } from '@/ui/admin/ConfirmDialog'
import { OfficeForm } from '@/ui/admin/OfficeForm'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Textarea } from '@/ui/Textarea'
import styles from './NoteForm.module.css'

/**
 * An internal note on an order, a return, a customer or a complaint (never shown to the customer). It clears
 * once it is saved and appears in the list as the page refreshes; a refusal keeps what was typed. Changed after
 * a lost connection it is another note: the first one may have been added.
 */
export function NoteForm({ number, action }: { number: string; action: ConfirmAction }) {
  const id = useId()
  const form = useAdminForm(action, { resetOnSuccess: true, about: (sent) => String(sent.get('body')) })
  return (
    <OfficeForm onSubmit={form.onSubmit} className={styles.form} noValidate aria-busy={form.pending || undefined}>
      <input type="hidden" name="number" value={number} />
      <Field id={`${id}-body`} label="Add a note" hint="Visible to staff only." error={form.errors.body}>
        {(p) => <Textarea {...p} name="body" rows={3} maxLength={1000} disabled={form.pending} />}
      </Field>
      <FormAlert form={form} />
      <div>
        <Button type="submit" variant="secondary" loading={form.pending} loadingLabel="Adding note">
          Add note
        </Button>
      </div>
    </OfficeForm>
  )
}
