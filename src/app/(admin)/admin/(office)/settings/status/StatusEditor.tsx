'use client'

import { statusToForm, type FlatForm } from '@/lib/site/settings-forms'
import { STANDARD_MESSAGES, type ShopMode } from '@/lib/site/shop-status'
import type { HistoryRow } from '@/lib/site/versions'
import { RadioCard, RadioCardGroup } from '@/ui/RadioCard'
import { Section, SettingField, SettingsForm, useSettingsForm } from '../_form/SettingsForm'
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

/** Settings, Shop status: one choice; when the shop is not open, the message and when it opens again. */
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

  function choose(next: ShopMode) {
    set('mode', next)
    if (next !== 'open' && isStandard(doc.value.message)) set('message', STANDARD_MESSAGES[next])
    // The message is not shown while the shop is open, so one left blank cannot stop it opening.
    if (next === 'open' && !doc.value.message?.trim()) set('message', STANDARD_MESSAGES.paused)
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
        <Section id="status-message" title="What customers see">
          <SettingField name="message" label="Message" kind="lines" maxLength={300} />
          <SettingField name="opensAt" label="Opens again on" kind="datetime" optional hint="Indian time. The shop opens automatically at this time, and customers see the date and time. Leave blank to open it yourself." />
        </Section>
      )}
    </>
  )
}
