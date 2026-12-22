'use client'

import { useMemo } from 'react'
import { composeWords, detailOptions, fieldsOf, isMessageOn, isReworded, MESSAGE_FIELDS, MESSAGE_LIMITS, messageKind, startingWords, withMessage, type ChangedMessage, type MessageDetails, type MessageField, type MessageKindKey, type MessageSettings } from '@/lib/site/messages'
import { Button } from '@/ui/Button'
import { Switch } from '@/ui/Switch'
import { toast } from '@/ui/Toast'
import { DetailField, OfficeLink, Part, WordingEditor, type WordingForm } from '../form'
import type { WordingScreen } from '../load'
import { EmailPreview, TextPreview } from '../Preview'
import styles from '../wording.module.css'

/** The words on screen: what the owner has typed, else the original ones. */
const wordsOf = (settings: MessageSettings, key: MessageKindKey) => ({ ...startingWords(key), ...settings.kinds[key] })

/** The lines a text takes in a narrow column, so it is seen whole without a scroll bar in most messages. */
const rowsFor = (text: string, least: number) => Math.min(16, Math.max(least, text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / 58)), 0) + 1))

/**
 * One message: whether it is sent, the subject and text of its email and its text for the mobile number,
 * each with its details to insert, and a preview of a sample order as the words are typed.
 */
export function MessageEditor({ kindKey: key, screen, sample }: { kindKey: MessageKindKey; screen: WordingScreen; sample: MessageDetails }) {
  return (
    <WordingEditor<ChangedMessage>
      screen={screen}
      part={key}
      read={(settings) => settings.kinds[key] ?? {}}
      write={(settings, part) => withMessage(settings, key, { off: part.off, subject: part.subject, email: part.email, mobile: part.mobile })}
      fields={(form) => <Fields kindKey={key} form={form} screen={screen} sample={sample} />}
      preview={(value) => {
        const { subject, email, mobile } = composeWords(wordsOf(value, key), value, sample)
        return (
          <>
            <p className={styles.note}>With example details and today’s settings.</p>
            <EmailPreview subject={subject} text={email} value={value} details={sample.email} look={screen.look} shop={screen.shop} />
            {mobile === null ? null : (
              <>
                <h3 className={styles.previewTitle}>{mobileTitle(key, screen.whatsapp)}</h3>
                <TextPreview text={mobile} />
              </>
            )}
          </>
        )
      }}
    />
  )
}

const mobileTitle = (key: MessageKindKey, whatsapp: boolean) => (whatsapp && messageKind(key).channels.includes('whatsapp') ? 'SMS and WhatsApp' : 'SMS')

function Fields({ kindKey: key, form: { value, edit, errors }, screen, sample }: { kindKey: MessageKindKey; form: WordingForm; screen: WordingScreen; sample: MessageDetails }) {
  const kind = messageKind(key)
  const readOnly = Boolean(screen.readOnly)
  const words = wordsOf(value, key)
  // The heights as the screen opened, so a field never moves while someone types.
  const rows = useMemo(() => ({ email: rowsFor(startingWords(key).email, 6), mobile: rowsFor(startingWords(key).mobile ?? '', 4) }), [key])
  const options = useMemo(() => Object.fromEntries(MESSAGE_FIELDS.map((field) => [field, detailOptions(key, field, field === 'mobile' ? sample.mobile : sample.email)])) as Record<MessageField, ReturnType<typeof detailOptions>>, [key, sample])
  const field = (name: MessageField) => ({
    id: `${key}-${name}`,
    name: `kinds.${key}.${name}`,
    value: words[name] ?? '',
    onChange: (text: string) => edit((current) => withMessage(current, key, { [name]: text === startingWords(key)[name] ? undefined : text })),
    error: errors[`kinds.${key}.${name}`],
    max: MESSAGE_LIMITS[name],
    options: options[name],
    readOnly,
  })
  const original = () => {
    const before = value.kinds[key]
    edit((current) => withMessage(current, key, { subject: undefined, email: undefined, mobile: undefined }))
    toast({
      message: 'The original words are back. Save the draft or publish to use them.',
      action: { label: 'Undo', onClick: () => edit((current) => withMessage(current, key, { subject: before?.subject, email: before?.email, mobile: before?.mobile })) },
    })
  }

  return (
    <>
      <Part id={`${key}-part-sent`} title="Sending">
        {kind.always === null ? (
          <Switch
            checked={isMessageOn(value, key)}
            onChange={(on) => edit((current) => withMessage(current, key, { off: !on }))}
            label="Send this message"
            description={`When this is off: ${kind.without!.charAt(0).toLowerCase()}${kind.without!.slice(1)}`}
            disabled={readOnly}
          />
        ) : (
          <p className={styles.always}>This message cannot be switched off. {kind.always}</p>
        )}
      </Part>

      <Part
        id={`${key}-part-email`}
        title="Email"
        hint="Names in double curly brackets are details, filled in for each customer. A sentence is left out when a detail in it does not apply, and so are words in brackets."
      >
        {isReworded(value, key) ? (
          <p className={styles.changed}>
            The wording of this message has been changed.
            {readOnly ? null : (
              <Button type="button" variant="text" onClick={original}>
                Use the original words
              </Button>
            )}
          </p>
        ) : null}
        <DetailField {...field('subject')} label="Subject" />
        <DetailField {...field('email')} label="Email text" rows={rows.email} />
        <p className={styles.note}>
          The closing words of every email follow this text. Edit them in <OfficeLink href="/admin/messages/wording/sender">Sender and closing words</OfficeLink>.
        </p>
      </Part>

      {fieldsOf(key).includes('mobile') ? (
        <Part id={`${key}-part-mobile`} title={mobileTitle(key, screen.whatsapp)}>
          <DetailField {...field('mobile')} label="Message text" rows={rows.mobile} />
          <p className={styles.note}>
            Mobile operators in India deliver an SMS only when its wording is registered with them, word for word (DLT registration). Register new wording with your SMS provider before you publish it.
            {screen.sendsToMobile ? null : (
              <>
                {' '}
                No SMS provider is connected yet, so this text is not being sent. <OfficeLink href="/admin/messages/providers">View providers</OfficeLink>
              </>
            )}
          </p>
        </Part>
      ) : null}
    </>
  )
}
