'use client'

import { useId, useState } from 'react'
import { addOldAddressAction, removeOldAddressAction } from '@/app/actions/admin/site/addresses'
import type { LinkChoice } from '@/lib/site/links'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { LinkedFrom } from '@/ui/admin/LinkedFrom'
import { LinkField } from '@/ui/admin/LinkField'
import { OfficeForm } from '@/ui/admin/OfficeForm'
import { useWhenHidden } from '@/ui/admin/ResetWhenHidden'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import styles from './addresses.module.css'

/** Add an address: the old one, and the page of the shop that it opens. */
export function AddOldAddress({ from: given, linkChoices }: { from: string; linkChoices: readonly LinkChoice[] }) {
  const id = useId()
  const [from, setFrom] = useState(given)
  const [to, setTo] = useState('')
  const form = useAdminForm(addOldAddressAction, {
    onSuccess: (result) => {
      // Ready for the next address, unless it has been typed already.
      setFrom((now) => (now === from ? '' : now))
      setTo((now) => (now === to ? '' : now))
      if (result.message) toast({ message: result.message })
    },
  })
  useWhenHidden(() => {
    setFrom(given)
    setTo('')
  })
  return (
    <OfficeForm onSubmit={form.onSubmit} noValidate className={styles.form}>
      <input type="hidden" name="to" value={to} />
      <Field id={`${id}from`} label="Old address" hint="For example /festive. You can paste the full address." error={form.errors.from}>
        {(p) => <TextInput {...p} name="from" value={from} maxLength={300} autoComplete="off" autoCapitalize="none" spellCheck={false} onChange={(e) => setFrom(e.target.value)} />}
      </Field>
      <LinkField legend="Page that it opens" addressOnly pagesOnly value={{ label: '', href: to }} onChange={(next) => setTo(next.href)} linkChoices={linkChoices} errors={{ href: form.errors['to.href'] }} name="to" />
      <FormAlert form={form} summary />
      <Button type="submit" loading={form.pending} loadingLabel="Adding address">
        Add address
      </Button>
    </OfficeForm>
  )
}

/** Remove, asked first: the address shows Page not found again, to visitors and to what still links to it (`places`). */
export function RemoveOldAddress({ path, moved, places }: { path: string; moved: boolean; places: readonly { label: string; officeHref: string }[] }) {
  return (
    <ConfirmDialog
      title={`Remove ${path}?`}
      confirmLabel="Remove address"
      pendingLabel="Removing address"
      trigger={{ label: 'Remove', hiddenText: ` ${path}`, variant: 'text' }}
      hidden={{ path }}
      action={removeOldAddressAction}
    >
      <p>
        Visitors who open {path} will see Page not found.{moved ? ' Search results and saved links may still use it.' : ''}
      </p>
      <LinkedFrom places={places}>Menu links and buttons that use this address will be hidden. Where a text links to it, the words stay without the link.</LinkedFrom>
    </ConfirmDialog>
  )
}
