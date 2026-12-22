'use client'

import { useId } from 'react'
import { addSubscriberAction, recordLeaversAction } from '@/app/actions/admin/newsletter'
import { CONSENT_WAYS } from '@/lib/admin-newsletter'
import { FormDialog } from '@/ui/admin/FormDialog'
import { Field } from '@/ui/Field'
import { Select } from '@/ui/Select'
import { TextInput } from '@/ui/TextInput'
import { Textarea } from '@/ui/Textarea'

/** Add a subscriber, with how the person agreed: consent is theirs to give, and must be shown if asked for. */
export function AddSubscriber() {
  const id = useId()
  return (
    <FormDialog
      title="Add a subscriber"
      confirmLabel="Add subscriber"
      pendingLabel="Adding subscriber"
      trigger={{ label: 'Add a subscriber' }}
      action={addSubscriberAction}
      fieldNames={['email', 'agreed']}
      intro={<p>Add only a person who has asked to receive the newsletter.</p>}
    >
      {({ errors, pending }) => (
        <>
          <Field id={`${id}-email`} label="Email address" error={errors.email}>
            {(p) => <TextInput {...p} name="email" type="email" maxLength={254} autoComplete="off" disabled={pending} data-autofocus />}
          </Field>
          <Field id={`${id}-agreed`} label="How the person agreed" hint="Kept with the date, as the record of their consent." error={errors.agreed}>
            {(p) => (
              <Select {...p} name="agreed" defaultValue="" disabled={pending}>
                <option value="">Select</option>
                {CONSENT_WAYS.map((way) => (
                  <option key={way.value} value={way.value}>
                    {way.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </>
      )}
    </FormDialog>
  )
}

/** The people who left through the mailing service, pasted from its list. */
export function RecordLeavers() {
  const id = useId()
  return (
    <FormDialog
      title="Mark addresses as unsubscribed"
      confirmLabel="Mark as unsubscribed"
      pendingLabel="Saving"
      trigger={{ label: 'Mark addresses as unsubscribed' }}
      action={recordLeaversAction}
      fieldNames={['emails']}
      intro={<p>Paste the addresses that unsubscribed through your mailing service. Today is recorded as the date for each.</p>}
    >
      {({ errors, pending }) => (
        <Field id={`${id}-emails`} label="Email addresses" hint="One on each line, or separated by commas." error={errors.emails}>
          {(p) => <Textarea {...p} name="emails" rows={8} disabled={pending} data-autofocus />}
        </Field>
      )}
    </FormDialog>
  )
}
