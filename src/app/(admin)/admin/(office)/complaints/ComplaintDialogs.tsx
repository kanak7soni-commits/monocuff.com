'use client'

import { useId } from 'react'
import { answerComplaintAction, recordComplaintAction, updateComplaintAction } from '@/app/actions/admin/complaints'
import { COMPLAINT_CHANNELS } from '@/lib/complaints'
import { FormDialog } from '@/ui/admin/FormDialog'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { Select } from '@/ui/Select'
import { TextInput } from '@/ui/TextInput'
import { Textarea } from '@/ui/Textarea'

export interface ComplaintValues {
  number: string
  /** The details as the page shows them (complaintSeen), so that a colleague's change is never written over. */
  seen: string
  name: string
  mobile: string
  email: string
  order: string
  channel: string
  received: string
  words: string
}

const FIELDS = ['received', 'channel', 'words', 'name', 'mobile', 'email', 'order']

/** Record a complaint, or correct one: when and how it arrived, the customer’s words, and how to answer them. `texts`: messages are sent to mobile numbers too. */
export function ComplaintForm({ complaint, texts }: { complaint?: ComplaintValues; texts: boolean }) {
  const id = useId()
  return (
    <FormDialog
      title={complaint ? `Edit complaint ${complaint.number}` : 'Record a complaint'}
      confirmLabel={complaint ? 'Save changes' : 'Record complaint'}
      pendingLabel="Saving"
      trigger={complaint ? { label: 'Edit details' } : { label: 'Record a complaint', variant: 'primary' }}
      hidden={complaint ? { number: complaint.number, seen: complaint.seen } : undefined}
      action={complaint ? updateComplaintAction : recordComplaintAction}
      fieldNames={FIELDS}
    >
      {({ errors, pending, opened }) => (
        <>
          <Field id={`${id}-received`} label="Received" hint="Both due dates count from this time." error={errors.received}>
            {(p) => <TextInput {...p} name="received" type="datetime-local" defaultValue={complaint?.received ?? opened.dateTime} disabled={pending} data-autofocus />}
          </Field>
          <Field id={`${id}-channel`} label="How it was received" error={errors.channel}>
            {(p) => (
              <Select {...p} name="channel" defaultValue={complaint?.channel ?? ''} disabled={pending}>
                <option value="">Select</option>
                {COMPLAINT_CHANNELS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field id={`${id}-words`} label="Complaint" hint="In the customer’s own words. The acknowledgement carries a copy." error={errors.words}>
            {(p) => <Textarea {...p} name="words" rows={6} maxLength={8000} defaultValue={complaint?.words} disabled={pending} />}
          </Field>
          <Field id={`${id}-name`} label="Customer’s name" error={errors.name}>
            {(p) => <TextInput {...p} name="name" maxLength={100} autoComplete="off" defaultValue={complaint?.name} disabled={pending} />}
          </Field>
          <Field id={`${id}-mobile`} label="Mobile number" error={errors.mobile}>
            {(p) => <TextInput {...p} name="mobile" type="tel" maxLength={20} autoComplete="off" defaultValue={complaint?.mobile} disabled={pending} />}
          </Field>
          <Field
            id={`${id}-email`}
            label="Email address"
            hint={texts ? 'Enter at least one of the two. Messages go by email when there is an address.' : 'Enter at least one of the two. Messages are sent by email only.'}
            error={errors.email}
          >
            {(p) => <TextInput {...p} name="email" type="email" maxLength={254} autoComplete="off" defaultValue={complaint?.email} disabled={pending} />}
          </Field>
          <Field id={`${id}-order`} label="Order number" optional error={errors.order}>
            {(p) => <TextInput {...p} name="order" maxLength={20} autoComplete="off" spellCheck={false} defaultValue={complaint?.order} disabled={pending} />}
          </Field>
          {complaint ? null : (
            <Checkbox
              name="acknowledge"
              label="Acknowledge now"
              hint={`Sends the customer the reference number and the date by which we will answer.${texts ? '' : ' If there is no email address, please give them by phone.'}`}
              defaultChecked
              disabled={pending}
            />
          )}
        </>
      )}
    </FormDialog>
  )
}

/** The shop's answer, in writing: the action taken and the reasons. When no message reaches the customer (`reached`), it is recorded here and staff send it. */
export function AnswerComplaint({ number, reached }: { number: string; reached: boolean }) {
  const id = useId()
  return (
    <FormDialog
      title={`Answer complaint ${number}`}
      confirmLabel={reached ? 'Send answer' : 'Record answer'}
      pendingLabel={reached ? 'Sending answer' : 'Recording answer'}
      trigger={{ label: 'Answer the complaint', variant: 'primary' }}
      hidden={{ number }}
      action={answerComplaintAction}
      fieldNames={['answer']}
      intro={
        reached ? (
          <p>The answer is sent to the customer and closes the complaint. It cannot be changed afterwards.</p>
        ) : (
          <p>This complaint has no email address. Please send the answer to the customer in writing. Recording it here closes the complaint, and it cannot be changed afterwards.</p>
        )
      }
    >
      {({ errors, pending }) => (
        <Field id={`${id}-answer`} label="Answer" hint="The action taken and the reasons." error={errors.answer}>
          {(p) => <Textarea {...p} name="answer" rows={8} maxLength={6000} disabled={pending} data-autofocus />}
        </Field>
      )}
    </FormDialog>
  )
}
