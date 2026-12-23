'use client'

import { useId } from 'react'
import { editCustomerAction } from '@/app/actions/admin/customers'
import { FormDialog } from '@/ui/admin/FormDialog'
import { Field } from '@/ui/Field'
import { TextInput } from '@/ui/TextInput'

/**
 * Edit customer: the details of an account, with the reason for the change. `seen` is what the page shows of them, so
 * that an old page never puts an old number back. `told`: how the customer learns of a new number or address.
 */
export function EditCustomer({ id, seen, name, mobile, email, emailSignsIn, told }: { id: string; seen: string; name: string; mobile: string; email: string; emailSignsIn: boolean; told: string }) {
  const field = useId()
  return (
    <FormDialog
      title="Edit customer"
      confirmLabel="Save changes"
      pendingLabel="Saving"
      trigger={{ label: 'Edit customer', variant: 'secondary' }}
      hidden={{ customer: id, seen }}
      action={editCustomerAction}
      fieldNames={['name', 'mobile', 'email', 'reason']}
      intro={
        <p>
          {told} When a number or address they sign in with changes, they are signed out on all devices. Orders already placed keep the details they were placed with.
        </p>
      }
    >
      {({ errors, pending }) => (
        <>
          <Field id={`${field}-name`} label="Name" optional error={errors.name}>
            {(p) => <TextInput {...p} name="name" defaultValue={name} maxLength={80} autoComplete="off" disabled={pending} data-autofocus />}
          </Field>
          <Field id={`${field}-mobile`} label="Mobile number" optional={!mobile} hint="The customer signs in with a code sent to this number." error={errors.mobile}>
            {(p) => <TextInput {...p} name="mobile" type="tel" inputMode="tel" defaultValue={mobile} maxLength={20} autoComplete="off" disabled={pending} />}
          </Field>
          <Field id={`${field}-email`} label="Email address" optional={!emailSignsIn} hint={emailSignsIn ? 'The customer signs in with a code sent to this address.' : 'For order updates. The customer does not sign in with this address.'} error={errors.email}>
            {(p) => <TextInput {...p} name="email" type="email" defaultValue={email} maxLength={254} autoComplete="off" disabled={pending} />}
          </Field>
          <Field id={`${field}-reason`} label="Reason" hint="Kept in History, for example: requested by phone, order number confirmed." error={errors.reason}>
            {(p) => <TextInput {...p} name="reason" maxLength={300} autoComplete="off" disabled={pending} />}
          </Field>
        </>
      )}
    </FormDialog>
  )
}
