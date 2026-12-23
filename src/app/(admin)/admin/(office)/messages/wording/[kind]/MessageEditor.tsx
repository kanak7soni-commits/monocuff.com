'use client'

import { useMemo, useState } from 'react'
import type { DocumentPart } from '@/lib/site/kept-words'
import { composeWords, detailOptions, fieldsOf, isMessageOn, isReworded, MESSAGE_FIELDS, MESSAGE_LIMITS, messageKind, namesIn, startingWords, withMessage, type ChangedMessage, type DetailName, type Details, type MessageDetails, type MessageField, type MessageKindKey, type MessageSettings } from '@/lib/site/messages'
import { Checkbox } from '@/ui/Checkbox'
import { Switch } from '@/ui/Switch'
import { DetailField, OfficeLink, OriginalWords, Part, WordingEditor, type WordingForm } from '../form'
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
  const words = useMemo<DocumentPart<MessageSettings, ChangedMessage>>(
    () => ({
      of: (settings) => settings.kinds[key] ?? {},
      into: (settings, { off, subject, email, mobile }) => withMessage(settings, key, { off, subject, email, mobile }),
    }),
    [key],
  )
  return (
    <WordingEditor<ChangedMessage>
      screen={screen}
      part={key}
      words={words}
      fields={(form) => <Fields kindKey={key} form={form} screen={screen} sample={sample} />}
      preview={(value) => <Preview kindKey={key} value={value} screen={screen} sample={sample} />}
    />
  )
}

/** The message with every detail of the example, or as it reads without those that do not always apply. */
function Preview({ kindKey: key, value, screen, sample }: { kindKey: MessageKindKey; value: MessageSettings; screen: WordingScreen; sample: MessageDetails }) {
  const [least, setLeast] = useState(false)
  const words = wordsOf(value, key)
  const { sometimes } = messageKind(key)
  const shorter = MESSAGE_FIELDS.some((field) => namesIn(words[field] ?? '').some((name) => (sometimes as readonly string[]).includes(name)))
  const details = least && shorter ? { email: without(sample.email, sometimes), mobile: without(sample.mobile, sometimes) } : sample
  const { subject, email, mobile } = composeWords(key, words, value, details)
  return (
    <>
      <p className={styles.note}>With example details and today’s settings.</p>
      {shorter ? <Checkbox checked={least} onChange={(event) => setLeast(event.target.checked)} label="Leave out the details that do not always apply" /> : null}
      <EmailPreview subject={subject} text={email} value={value} details={details.email} look={screen.look} shop={screen.shop} />
      {mobile === null ? null : (
        <>
          <h3 className={styles.previewTitle}>{mobileTitle(key, screen.whatsapp)}</h3>
          <TextPreview text={mobile} />
        </>
      )}
    </>
  )
}

const without = (details: Details, names: readonly DetailName[]): Details => ({ ...details, ...Object.fromEntries(names.map((name) => [name, ''])) })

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
  const before = value.kinds[key]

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
        hint={`Details in double curly brackets are filled in for each customer.${kind.sometimes.length ? ' If a detail does not apply, its sentence is left out. If the detail is in round brackets, only the words in those brackets are left out.' : ''}`}
      >
        {isReworded(value, key) ? (
          <OriginalWords
            readOnly={readOnly}
            use={() => edit((current) => withMessage(current, key, { subject: undefined, email: undefined, mobile: undefined }))}
            undo={() => edit((current) => withMessage(current, key, { subject: before?.subject, email: before?.email, mobile: before?.mobile }))}
          >
            The wording of this message has been changed.
          </OriginalWords>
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
