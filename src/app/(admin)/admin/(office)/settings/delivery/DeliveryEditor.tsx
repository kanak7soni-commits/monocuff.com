'use client'

import { useState } from 'react'
import { OWN_DELIVERY, TRACKING_PLACE, triedTrackingUrl, type Courier } from '@/lib/courier'
import { formatWeekdayDate, hourLabel } from '@/lib/dates'
import { dispatchDate } from '@/lib/delivery'
import { pinCodeTyped } from '@/lib/pin-code'
import { besideCities } from '@/lib/pin-states'
import { CUTOFF_HOURS, deliveryToForm, listFrom, rowsFrom, type FlatForm } from '@/lib/site/settings-forms'
import type { HistoryRow } from '@/lib/site/versions'
import { STATES } from '@/lib/states'
import { addWorkingDays, istDay, standardTimesPhrase, workingDays, type Holiday } from '@/lib/working-days'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Select } from '@/ui/Select'
import { Switch } from '@/ui/Switch'
import { TextInput } from '@/ui/TextInput'
import { RowFields, RowsField, RowText, WeekdaysField } from '../_form/lists'
import { ChoiceField, LiveNote, Section, SettingField, SettingsForm, useFormValues, useSettingsForm, type StatedIn } from '../_form/SettingsForm'
import styles from './delivery.module.css'

export interface DeliveryEditorProps {
  fields: FlatForm
  version: number
  state: string
  history: readonly HistoryRow[]
  readOnly: string | null
  stated: Record<string, StatedIn>
  /** The state the store is registered in, and its GST code (from the GSTIN, Settings, Contact and legal). */
  homeState: { name: string; code: string }
  /** The server's clock (ISO), for the example dates. */
  now: string
}

const HOURS = CUTOFF_HOURS.map((hour) => ({ value: String(hour), label: hourLabel(hour) }))

const CODES = [
  { value: 'none', label: 'Not used' },
  { value: 'courier', label: 'Provided by the courier' },
  { value: 'shop', label: 'Provided by the shop' },
]

/**
 * Settings, Delivery: working days and holidays, standard delivery times by zone, where next-day
 * express goes, remote areas, where the shop does not deliver, PIN codes added or corrected, the
 * couriers and the delivery code. The fees, and whether express is offered at all, are in
 * Settings, Policies.
 */
export function DeliveryEditor({ homeState, now, ...props }: DeliveryEditorProps) {
  return (
    <SettingsForm group="delivery" documentKey="settings.delivery" toForm={deliveryToForm} {...props}>
      <Section
        id="delivery-days"
        title="Working days"
        description="Dispatch, delivery and return pickup dates are counted in working days. Orders already placed keep their delivery dates."
      >
        <WeekdaysField name="dispatchDays" legend="Orders are dispatched on" />
        <WeekdaysField name="courierDays" legend="The courier delivers and collects on" />
        <SettingField name="prepareDays" label="Days to prepare an order" kind="number" unit="working days" hint="0 to 10. Enter 0 to dispatch on the same day. Express orders follow their own cut-off time in Settings, Policies." />
        <SameDayCutoff />
        <ExampleDates now={now} />
        <RowsField<Holiday>
          name="holidays"
          legend="Holidays"
          hint="Nothing is dispatched, delivered or collected on these days. Holidays that have passed can be removed."
          empty="No holidays added."
          addLabel="Add a holiday"
          newItem={() => ({ name: '', from: '', to: '' })}
          itemLabel={(holiday, index) => holiday.name || `Holiday ${index + 1}`}
          max={60}
          render={(holiday, index, update, error) => (
            <RowFields>
              <RowText id={`holiday-${index}-name`} label="Name" hint="For example Republic Day." value={holiday.name} error={error('name')} maxLength={60} onChange={(name) => update({ name })} />
              <RowText id={`holiday-${index}-from`} label="First day" type="date" value={holiday.from} error={error('from')} onChange={(from) => update({ from })} />
              <RowText id={`holiday-${index}-to`} label="Last day" optional hint="Leave blank for one day." type="date" value={holiday.to} error={error('to')} onChange={(to) => update({ to })} />
            </RowFields>
          )}
        />
      </Section>

      <Section id="delivery-standard" title="Standard delivery times" description="Working days from dispatch. Shown on product pages, at checkout, in order confirmations and on the delivery page.">
        <SettingField name="standardDays.metro" label="To the express cities" kind="number" unit="working days" />
        <SettingField name="standardDays.sameState" label={`Within ${homeState.name}`} kind="number" unit="working days" hint="The state where your company is registered for GST, from Contact and legal." />
        <SettingField name="standardDays.rest" label="To the rest of India" kind="number" unit="working days" />
        <SettingField name="standardDays.remote" label="To remote areas" kind="number" unit="working days" hint="The longest delivery time." />
        <StandardTimes homeState={homeState} />
      </Section>

      <Section
        id="delivery-express"
        title="Express cities"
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

      <Section
        id="delivery-remote"
        title="Remote areas"
        description="PIN codes with longer delivery times, such as the North East, Jammu and Kashmir, Ladakh and the islands. A separate delivery fee for them can be set in Settings, Policies."
      >
        <SettingField
          name="remotePrefixes"
          label="PIN codes starting with"
          kind="lines"
          hint="The first 2 to 6 digits, separated by commas. Express PIN codes cannot be entered here."
          optional
          after={<PrefixCount name="remotePrefixes" />}
        />
      </Section>

      <Section id="delivery-areas" title="Where the shop does not deliver" description="Orders to these PIN codes are not accepted. Customers see the message below when they check delivery, at checkout and when they save an address.">
        <SettingField
          name="notServed"
          label="PIN codes not served"
          kind="lines"
          optional
          hint="Full PIN codes or their first digits, separated by commas. For example, 79 covers every PIN code that begins with 79."
          after={<PrefixCount name="notServed" />}
        />
        <SettingField name="notServedMessage" label="Message for these PIN codes" hint="Up to 160 characters." maxLength={160} wide />
      </Section>

      <Section id="delivery-pins" title="PIN codes added or corrected" description="PIN codes across India are already included. Add one that is missing, or enter an existing one to correct its town or state.">
        <RowsField<{ pin: string; town: string; state: string }>
          name="pinCodes"
          legend="PIN codes"
          empty="No PIN codes added."
          addLabel="Add a PIN code"
          newItem={() => ({ pin: '', town: '', state: '' })}
          itemLabel={(row, index) => row.pin || `PIN code ${index + 1}`}
          max={200}
          render={(row, index, update, error) => (
            <RowFields>
              <RowText id={`pin-${index}-pin`} label="PIN code" inputMode="numeric" value={row.pin} error={error('pin')} onChange={(pin) => update({ pin: pinCodeTyped(pin) })} />
              <RowText id={`pin-${index}-town`} label="Town or city" maxLength={60} value={row.town} error={error('town')} onChange={(town) => update({ town })} />
              <Field id={`pin-${index}-state`} label="State" error={error('state')}>
                {(control) => (
                  <Select {...control} value={row.state} onChange={(event) => update({ state: event.target.value })}>
                    <option value="">Choose a state</option>
                    {STATES.map((state) => (
                      <option key={state.code} value={state.code}>
                        {state.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </RowFields>
          )}
        />
      </Section>

      <Section
        id="delivery-couriers"
        title="Couriers"
        description={`Staff choose one of these when they mark an order as dispatched, or ${OWN_DELIVERY} for orders the shop delivers itself. The first courier offered is named in order confirmations and on the help pages.`}
      >
        <RowsField<Courier>
          name="couriers"
          legend="Couriers"
          hint={`With a tracking address, customers can follow their parcel on the courier’s website. Copy the address of a tracking page and replace the tracking number with ${TRACKING_PLACE}.`}
          addLabel="Add a courier"
          newItem={() => ({ name: '', trackingUrl: '', on: true })}
          itemLabel={(courier, index) => courier.name || `Courier ${index + 1}`}
          movable
          min={1}
          max={20}
          render={(courier, index, update, error) => <CourierRow courier={courier} index={index} update={update} error={error} />}
        />
      </Section>

      <Section
        id="delivery-code"
        title="Delivery code"
        description="A short code the customer gives the courier to receive the parcel. If it is not used, it is not mentioned anywhere in the shop or in messages."
      >
        <ChoiceField
          name="deliveryCode"
          label="Delivery code"
          options={CODES}
          hint="If the courier provides the code, staff can enter it when they mark the order as dispatched. If the shop provides it, a 4-digit code is sent to the customer when the order is dispatched."
        />
      </Section>
    </SettingsForm>
  )
}

function CourierRow({
  courier,
  index,
  update,
  error,
}: {
  courier: Courier
  index: number
  update: (change: Partial<Courier>) => void
  error: (key: keyof Courier & string) => string | undefined
}) {
  const { readOnly } = useSettingsForm()
  return (
    <>
      <RowFields>
        <RowText id={`courier-${index}-name`} label="Name" maxLength={40} value={courier.name} error={error('name')} onChange={(name) => update({ name })} />
        <RowText
          id={`courier-${index}-url`}
          label="Tracking address"
          optional
          type="url"
          maxLength={300}
          hint={`For example https://www.example.in/track/${TRACKING_PLACE}`}
          value={courier.trackingUrl}
          error={error('trackingUrl')}
          onChange={(trackingUrl) => update({ trackingUrl })}
        />
      </RowFields>
      {courier.trackingUrl.includes(TRACKING_PLACE) && !readOnly ? <TryTracking id={`courier-${index}-try`} courier={courier} /> : null}
      <Switch label={`Offer ${courier.name || 'this courier'} to staff`} checked={courier.on} disabled={readOnly} onChange={(on) => update({ on })} />
    </>
  )
}

/** Opens the courier's page in a new tab with a tracking number typed here, as a customer's link would; the number is not kept. */
function TryTracking({ id, courier }: { id: string; courier: Courier }) {
  const [number, setNumber] = useState('')
  const [error, setError] = useState<string>()

  function tryIt() {
    const url = triedTrackingUrl(courier.trackingUrl, number)
    setError(url ? undefined : number.trim() ? 'The tracking address must start with https://.' : 'Enter the tracking number of a parcel sent with this courier.')
    if (url) window.open(url, '_blank', 'noopener,noreferrer')
    else document.getElementById(id)?.focus()
  }

  return (
    <Field id={id} label="Test with a tracking number" error={error} hint="Opens the courier’s page for this parcel in a new tab, to check the address above.">
      {(control) => (
        <div className={styles.try}>
          <TextInput
            {...control}
            maxLength={60}
            autoComplete="off"
            spellCheck={false}
            value={number}
            onChange={(event) => {
              setNumber(event.target.value)
              setError(undefined)
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return
              // Enter tries the number rather than saving the settings.
              event.preventDefault()
              tryIt()
            }}
          />
          <Button variant="secondary" onClick={tryIt} aria-label={`Test address: open the ${courier.name || 'courier’s'} tracking page in a new tab`}>
            Test address
          </Button>
        </div>
      )}
    </Field>
  )
}

/** The cut-off for same-day dispatch, asked for only while an order takes no days to prepare. */
function SameDayCutoff() {
  const values = useFormValues()
  if (Number(values.prepareDays) !== 0 || !values.prepareDays?.trim()) return <input type="hidden" name="dispatchCutoffHour" value={values.dispatchCutoffHour ?? ''} />
  return <ChoiceField name="dispatchCutoffHour" label="Same-day cut-off time" hint="Standard orders placed before this time (IST) on a working day are dispatched the same day." options={HOURS} />
}

/** What the working days mean for an order placed now, from what is typed. */
function ExampleDates({ now }: { now: string }) {
  const v = useFormValues()
  const days = Number(v['standardDays.rest'])
  const rules = {
    dispatchDays: listFrom(v.dispatchDays ?? '').map(Number),
    courierDays: listFrom(v.courierDays ?? '').map(Number),
    holidays: rowsFrom<Holiday>(v.holidays ?? '').filter((h) => h.from).map((h) => ({ ...h, to: h.to || h.from })),
    prepareDays: Number(v.prepareDays),
    dispatchCutoffHour: Number(v.dispatchCutoffHour),
    expressCutoffHour: 0,
  }
  if (!rules.dispatchDays.length || !rules.courierDays.length || !Number.isInteger(rules.prepareDays) || !Number.isInteger(days)) return null
  const at = new Date(now)
  const dispatched = dispatchDate(at, rules)
  const arrives = addWorkingDays(dispatched, days, 'courier', rules)
  return (
    <LiveNote wide>
      A standard order placed now is dispatched {istDay(dispatched) === istDay(at) ? 'today' : `on ${formatWeekdayDate(dispatched)}`} and arrives in the rest of India on{' '}
      {formatWeekdayDate(arrives)}.
    </LiveNote>
  )
}

/** How many PIN codes or first digits the list holds, as it is typed. */
function PrefixCount({ name }: { name: string }) {
  const count = listFrom(useFormValues()[name] ?? '').length
  return <LiveNote>{count === 0 ? 'No PIN codes added.' : count === 1 ? '1 entry added.' : `${count} entries added.`}</LiveNote>
}

/** The standard delivery times in a sentence, worded as customers read them, from what is typed. */
function StandardTimes({ homeState }: Pick<DeliveryEditorProps, 'homeState'>) {
  const v = useFormValues()
  const days = (name: string) => (v[`standardDays.${name}`] ?? '').trim() || '…'
  const cities = (v.expressCities ?? '').trim() || 'the express cities'
  const area = besideCities(homeState, listFrom(v.expressPrefixes ?? ''), listFrom(v.remotePrefixes ?? ''))
  return (
    <LiveNote wide>
      Shown to customers: {standardTimesPhrase({ metro: days('metro'), sameState: days('sameState'), rest: days('rest') }, cities, area)}, and up to {workingDays(days('remote'))} to
      remote areas.{area === null ? ` The time within ${homeState.name} is not used, as all its PIN codes belong to the express cities or to remote areas.` : null}
    </LiveNote>
  )
}
