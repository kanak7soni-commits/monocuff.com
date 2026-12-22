'use client'

import { statusToForm, type FlatForm } from '@/lib/site/settings-forms'
import { STANDARD_HEADING, STANDARD_MESSAGES, type ShopMode } from '@/lib/site/shop-status'
import type { HistoryRow } from '@/lib/site/versions'
import { Button } from '@/ui/Button'
import { RadioCard, RadioCardGroup } from '@/ui/RadioCard'
import { Section, SettingField, SettingsForm, useFormValues, useSettingsForm } from '../_form/SettingsForm'
import styles from './status.module.css'

const MODES: readonly { value: ShopMode; label: string; hint: string }[] = [
  { value: 'open', label: 'Open', hint: 'Customers can browse and place orders.' },
  { value: 'paused', label: 'Not taking orders', hint: 'Customers can browse and use their bag and wishlist, but cannot check out.' },
  { value: 'closed', label: 'Closed', hint: 'Customers see your message instead of the shop. They can still sign in, track their orders and read the help and legal pages. Signed-in staff can still see the shop.' },
]

export interface StatusEditorProps {
  fields: FlatForm
  version: number
  state: string
  history: readonly HistoryRow[]
  readOnly: string | null
}

/** Settings, Shop status: one choice; when the shop is not open, from when, until when and what customers read. */
export function StatusEditor(props: StatusEditorProps) {
  return (
    <SettingsForm group="status" documentKey="settings.status" toForm={statusToForm} {...props}>
      <StatusFields />
    </SettingsForm>
  )
}

/** Whether the message is one the office offered, so choosing another status may offer its own. */
const isStandard = (message: string | undefined) => !message?.trim() || Object.values(STANDARD_MESSAGES).includes(message.trim())

function StatusFields() {
  const { doc, set } = useSettingsForm()
  const mode = (doc.value.mode ?? 'open') as ShopMode
  // "Opening soon" above a message that says the shop is temporarily closed: only the heading was changed.
  const { heading = '', message = '' } = doc.value
  const headingAlone = mode === 'closed' && heading.trim() !== '' && heading.trim() !== STANDARD_HEADING && message.trim() !== '' && isStandard(message)

  function choose(next: ShopMode) {
    set('mode', next)
    if (next !== 'open' && isStandard(doc.value.message)) set('message', STANDARD_MESSAGES[next])
    // The words are not shown while the shop is open, so ones left blank cannot stop it opening.
    if (next === 'open' && !doc.value.message?.trim()) set('message', STANDARD_MESSAGES.paused)
    if (next !== 'closed' && !doc.value.heading?.trim()) set('heading', STANDARD_HEADING)
  }

  return (
    <>
      <RadioCardGroup legend="The shop is" className={styles.modes}>
        {MODES.map((option) => (
          <RadioCard
            key={option.value}
            name="mode"
            value={option.value}
            title={option.label}
            description={option.hint}
            checked={mode === option.value}
            onChange={() => choose(option.value)}
          />
        ))}
      </RadioCardGroup>
      {mode === 'open' ? (
        <input type="hidden" name="message" value={doc.value.message ?? ''} />
      ) : (
        <>
          <Section id="status-dates" title="Dates" description="Both in Indian time.">
            <SettingField
              name="startsAt"
              label="From"
              kind="datetime"
              optional
              hint={mode === 'closed' ? 'The shop stays open until this time, then closes automatically. Leave blank to close it now.' : 'The shop takes orders until this time, then stops automatically. Leave blank to stop now.'}
            />
            <SettingField name="opensAt" label="Opens again on" kind="datetime" optional hint="The shop opens automatically at this time, and customers see the date and time. Leave blank to open it yourself." />
          </Section>
          <Section id="status-message" title="What customers see">
            {mode === 'closed' ? <SettingField name="heading" label="Heading" maxLength={60} wide hint="For example Opening soon. Up to 60 characters." /> : null}
            <SettingField name="message" label="Message" kind="lines" maxLength={300} hint={headingAlone ? 'This is the standard message. Please check that it suits your heading.' : undefined} />
            {mode === 'closed' ? <PreviewLink /> : null}
          </Section>
        </>
      )}
      {mode === 'closed' ? null : <input type="hidden" name="heading" value={doc.value.heading ?? ''} />}
    </>
  )
}

/** The closed page with what is typed here, saved or not, in a new tab. */
function PreviewLink() {
  const { heading = '', message = '', opensAt = '' } = useFormValues()
  return (
    <div>
      <Button href={`/admin/preview/closed?${new URLSearchParams({ heading, message, opensAt })}`} target="_blank" variant="secondary">
        Preview<span className="visually-hidden"> of the closed page (opens in a new tab)</span>
      </Button>
    </div>
  )
}
