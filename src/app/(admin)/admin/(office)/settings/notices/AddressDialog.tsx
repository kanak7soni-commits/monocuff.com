'use client'

import { useId } from 'react'
import { saveOfficeAddressAction } from '@/app/actions/admin/office-notices'
import { OFFICE_NOTICES, type OfficeNoticeKey } from '@/lib/office-notices'
import { FormDialog } from '@/ui/admin/FormDialog'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { TextInput } from '@/ui/TextInput'
import styles from './notices.module.css'

/** Add an address for notices, or edit one: the address, and a tick for each notice it receives (all to start). */
export function AddressDialog({ address }: { address?: { email: string } & Record<OfficeNoticeKey, boolean> }) {
  const id = useId()
  return (
    <FormDialog
      title={address ? 'Edit address' : 'Add an address'}
      confirmLabel={address ? 'Save' : 'Add address'}
      pendingLabel="Saving"
      trigger={address ? { label: 'Edit', hiddenText: ` ${address.email}`, variant: 'text' } : { label: 'Add an address' }}
      hidden={address ? { was: address.email } : undefined}
      action={saveOfficeAddressAction}
      fieldNames={['email', 'notices']}
    >
      {({ errors, pending }) => (
        <>
          <Field id={`${id}-email`} label="Email address" error={errors.email}>
            {(p) => <TextInput {...p} name="email" type="email" maxLength={254} autoComplete="off" defaultValue={address?.email} disabled={pending} data-autofocus />}
          </Field>
          <fieldset name="notices" tabIndex={-1} className={styles.choices} aria-describedby={errors.notices ? `${id}-problem` : undefined}>
            <legend className={styles.legend}>Notices</legend>
            {OFFICE_NOTICES.map((n) => (
              <Checkbox key={n.key} name={n.key} label={n.label} hint={n.hint} defaultChecked={address ? address[n.key] : true} disabled={pending} />
            ))}
            {errors.notices ? (
              <p id={`${id}-problem`} className={styles.problem} role="alert">
                <Icon name="alert" size={16} /> {errors.notices}
              </p>
            ) : null}
          </fieldset>
        </>
      )}
    </FormDialog>
  )
}
