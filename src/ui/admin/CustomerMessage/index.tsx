'use client'

import { useId, useState } from 'react'
import { writeToCustomerAction } from '@/app/actions/admin/messages'
import { whatsappChat } from '@/lib/whatsapp'
import { FormDialog } from '@/ui/admin/FormDialog'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { TextInput } from '@/ui/TextInput'
import { Textarea } from '@/ui/Textarea'
import { toast } from '@/ui/Toast'
import styles from './CustomerMessage.module.css'

/** Opens a new window, so the office stays where it was. */
function WhatsappLink({ mobile, text, name }: { mobile: string; text: string; name?: string }) {
  return (
    <a href={whatsappChat(mobile, text)} target="_blank" rel="noopener noreferrer" className={styles.link}>
      <Icon name="whatsapp" size={16} />
      <span>
        Open in WhatsApp
        {name ? <span className="visually-hidden">: {name}</span> : null}
      </span>
    </a>
  )
}

/**
 * Beside a message in the office: copy its text, or open it in WhatsApp to the customer's number, to
 * send it by hand. `mobile` is null when there is no number, or the shop does not use WhatsApp. Never
 * drawn for a message staff may not read (a sign-in code).
 */
export function MessageTools({ text, name, mobile }: { text: string; name: string; mobile: string | null }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      toast({ message: 'Message copied.' })
    } catch {
      toast({ message: 'The message could not be copied. Please select the text and copy it.' })
    }
  }
  return (
    <span className={styles.tools}>
      <Button variant="text" onClick={copy}>
        Copy<span className="visually-hidden">: {name}</span>
      </Button>
      {mobile ? <WhatsappLink mobile={mobile} text={text} name={name} /> : null}
    </span>
  )
}

export interface WriteToCustomerProps {
  about: 'order' | 'return' | 'customer' | 'complaint'
  /** The order, return or complaint number, or the customer's id. */
  reference: string
  email: string | null
  /** Null when there is no number, or the shop does not use WhatsApp. */
  mobile: string | null
  subject: string
}

/** "Write to the customer": an email in the member of staff's words, or the same words in WhatsApp. */
export function WriteToCustomer({ about, reference, email, mobile, subject }: WriteToCustomerProps) {
  const id = useId()
  const [body, setBody] = useState('')
  if (!email) return mobile ? <WhatsappLink mobile={mobile} text="" /> : null
  return (
    <FormDialog
      title="Write to the customer"
      confirmLabel="Send email"
      pendingLabel="Sending email"
      trigger={{ label: 'Write to the customer', variant: 'secondary' }}
      hidden={{ about, ref: reference }}
      action={writeToCustomerAction}
      fieldNames={['subject', 'body']}
      onOpen={() => setBody('')}
      intro={<p>The email goes to {email}, signed by customer care.</p>}
    >
      {({ errors, pending }) => (
        <>
          <Field id={`${id}-subject`} label="Subject" error={errors.subject}>
            {(p) => <TextInput {...p} name="subject" defaultValue={subject} maxLength={120} disabled={pending} />}
          </Field>
          <Field id={`${id}-body`} label="Message" error={errors.body}>
            {(p) => <Textarea {...p} name="body" rows={7} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} disabled={pending} data-autofocus />}
          </Field>
          {mobile && body.trim() ? <WhatsappLink mobile={mobile} text={body.trim()} /> : null}
        </>
      )}
    </FormDialog>
  )
}
