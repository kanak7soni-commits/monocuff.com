'use client'

import { deliveryToForm, listFrom, type FlatForm } from '@/lib/site/settings-forms'
import type { HistoryRow } from '@/lib/site/versions'
import { LiveNote, Section, SettingField, SettingsForm, useFormValues, type StatedIn } from '../_form/SettingsForm'

export interface DeliveryEditorProps {
  fields: FlatForm
  version: number
  state: string
  history: readonly HistoryRow[]
  readOnly: string | null
  stated: Record<string, StatedIn>
  /** The state the store is registered in (from the GSTIN, Settings, Contact and legal). */
  homeState: string
}

/**
 * Settings, Delivery: where next-day express goes (PIN code prefixes and how the pages name those
 * cities), standard delivery times by zone, the remote areas and the courier. Whether express is
 * offered at all, its fee and cut-off, and the standard delivery fee are in Settings, Policies.
 */
export function DeliveryEditor({ homeState, ...props }: DeliveryEditorProps) {
  return (
    <SettingsForm group="delivery" documentKey="settings.delivery" toForm={deliveryToForm} {...props}>
      <Section
        id="delivery-express"
        title="Express delivery"
        description="Next-day delivery to the PIN codes below, on product pages and at checkout. Turn it on and set its fee and cut-off time in Settings, Policies."
      >
        <SettingField
          name="expressPrefixes"
          label="PIN codes starting with"
          kind="lines"
          hint="The first 2 to 6 digits, separated by commas. For example, 400 covers 400000 to 400999."
          after={<PrefixCount name="expressPrefixes" />}
        />
        <SettingField name="expressCities" label="Express cities" hint="Shown to customers, for example Mumbai, Delhi NCR and Bengaluru. Up to 120 characters." maxLength={120} wide />
      </Section>

      <Section id="delivery-standard" title="Standard delivery" description="Working days from dispatch. Shown on product pages, at checkout, in order confirmations and on the delivery page.">
        <SettingField name="standardDays.metro" label="To the express cities" kind="number" unit="working days" />
        <SettingField name="standardDays.sameState" label={`Within ${homeState}`} kind="number" unit="working days" hint="The state where the store is registered, from Contact and legal." />
        <SettingField name="standardDays.rest" label="To the rest of India" kind="number" unit="working days" />
        <SettingField name="standardDays.remote" label="To remote areas" kind="number" unit="working days" hint="The longest delivery time." />
        <StandardTimes homeState={homeState} />
      </Section>

      <Section id="delivery-remote" title="Remote areas" description="PIN codes with longer delivery times, such as the North East, Jammu and Kashmir, Ladakh and the islands.">
        <SettingField
          name="remotePrefixes"
          label="PIN codes starting with"
          kind="lines"
          hint="The first 2 to 6 digits, separated by commas. Express PIN codes cannot be entered here."
          optional
          after={<PrefixCount name="remotePrefixes" />}
        />
      </Section>

      <Section id="delivery-courier" title="Courier" description="Shown in order confirmations, tracking and messages, and offered first when staff dispatch an order.">
        <SettingField name="carrier" label="Courier" hint="For example Delhivery. Up to 40 characters." maxLength={40} />
      </Section>
    </SettingsForm>
  )
}

/** How many prefixes the list holds, as it is typed. */
function PrefixCount({ name }: { name: string }) {
  const count = listFrom(useFormValues()[name] ?? '').length
  return <LiveNote>{count === 0 ? 'No PIN codes added.' : count === 1 ? '1 entry added.' : `${count} entries added.`}</LiveNote>
}

/** The standard delivery times in a sentence, from what is typed. */
function StandardTimes({ homeState }: { homeState: string }) {
  const v = useFormValues()
  const days = (name: string) => (v[`standardDays.${name}`] ?? '').trim() || '…'
  const cities = (v.expressCities ?? '').trim() || 'the express cities'
  return (
    <LiveNote wide>
      Shown to customers: {days('metro')} working days to {cities}, {days('sameState')} within {homeState}, {days('rest')} to the rest of India and up to{' '}
      {days('remote')} to remote areas.
    </LiveNote>
  )
}
