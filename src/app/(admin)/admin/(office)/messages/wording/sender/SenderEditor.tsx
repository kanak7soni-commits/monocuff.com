'use client'

import { useMemo } from 'react'
import { MESSAGE_ENDS } from '@/content/messages'
import type { DocumentPart } from '@/lib/site/kept-words'
import { composeWords, EMAIL_SETTINGS, endOptions, MESSAGE_LIMITS, wordsFor, type MessageDetails, type MessageSettings } from '@/lib/site/messages'
import { Field } from '@/ui/Field'
import { TextInput } from '@/ui/TextInput'
import { DetailField, OfficeLink, OriginalWords, Part, WordingEditor, type WordingForm } from '../form'
import type { WordingScreen } from '../load'
import { EmailPreview } from '../Preview'
import styles from '../wording.module.css'

type Shared = Omit<MessageSettings, 'kinds'>

const SHARED: DocumentPart<MessageSettings, Shared> = {
  of: (settings) => Object.fromEntries(EMAIL_SETTINGS.filter((name) => settings[name] !== undefined).map((name) => [name, settings[name]])),
  into: ({ kinds }, part) => ({ kinds, ...part }),
}

/** What every email shares, with Order confirmed as the example beside it. */
export function SenderEditor({ screen, sample }: { screen: WordingScreen; sample: MessageDetails }) {
  return (
    <WordingEditor<Shared>
      screen={screen}
      part="emails"
      words={SHARED}
      fields={(form) => <Fields form={form} screen={screen} sample={sample} />}
      preview={(value) => {
        const { subject, email } = composeWords('order-confirmed', wordsFor(value, 'order-confirmed'), value, sample)
        return (
          <>
            <p className={styles.note}>Order confirmed, with an example order and today’s settings.</p>
            <EmailPreview subject={subject} text={email} value={value} details={sample.email} look={screen.look} shop={screen.shop} />
          </>
        )
      }}
    />
  )
}

function Fields({ form: { value, edit, errors }, screen, sample }: { form: WordingForm; screen: WordingScreen; sample: MessageDetails }) {
  const { shop } = screen
  const readOnly = Boolean(screen.readOnly)
  const options = useMemo(() => endOptions(sample.email), [sample])
  const changed = value.signOff !== undefined || value.footer !== undefined
  const set = (name: keyof Shared, text: string, original?: string) => edit((current) => ({ ...current, [name]: text === original ? undefined : text }))
  return (
    <>
      <Part id="email-sender" title="Sender">
        <Field id="sender-name" label="Sender’s name" hint={`Shown in the customer’s inbox. If left blank, the store name is used: ${shop.name}.`} error={errors.senderName} optional>
          {(control) => <TextInput {...control} name="senderName" value={value.senderName ?? ''} maxLength={MESSAGE_LIMITS.senderName} onChange={(event) => set('senderName', event.target.value)} />}
        </Field>
        <Field id="sender-reply" label="Reply address" hint={`Where customers’ replies arrive. If left blank, the customer care address is used: ${shop.careEmail}.`} error={errors.replyTo} optional>
          {(control) => <TextInput {...control} name="replyTo" type="email" autoComplete="off" value={value.replyTo ?? ''} maxLength={254} onChange={(event) => set('replyTo', event.target.value)} />}
        </Field>
        <p className={styles.note}>
          Emails are sent from {shop.from}. This address is set up with the email provider. <OfficeLink href="/admin/messages/providers">View providers</OfficeLink>
        </p>
      </Part>
      <Part id="email-ends" title="End of every email" hint="If you leave a field blank, the original words are used.">
        {changed ? (
          <OriginalWords readOnly={readOnly} use={() => edit((current) => ({ ...current, signOff: undefined, footer: undefined }))} undo={() => edit((current) => ({ ...current, signOff: value.signOff, footer: value.footer }))}>
            These words have been changed.
          </OriginalWords>
        ) : null}
        <DetailField
          id="email-sign-off"
          name="signOff"
          label="Closing words"
          value={value.signOff ?? MESSAGE_ENDS.signOff}
          onChange={(text) => set('signOff', text, MESSAGE_ENDS.signOff)}
          error={errors.signOff}
          max={MESSAGE_LIMITS.signOff}
          options={options}
          rows={5}
          readOnly={readOnly}
        />
        <DetailField
          id="email-footer"
          name="footer"
          label="Line at the foot"
          hint="Shown in small text under the message."
          value={value.footer ?? MESSAGE_ENDS.footer}
          onChange={(text) => set('footer', text, MESSAGE_ENDS.footer)}
          error={errors.footer}
          max={MESSAGE_LIMITS.footer}
          options={options}
          readOnly={readOnly}
        />
      </Part>
    </>
  )
}
