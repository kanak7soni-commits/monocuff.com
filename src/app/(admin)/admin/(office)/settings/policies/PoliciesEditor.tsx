'use client'

import { formatINR } from '@/lib/money'
import { CUTOFF_HOURS, EMI_MONTH_CHOICES, paiseFrom, policiesToForm, type FlatForm } from '@/lib/site/settings-forms'
import type { HistoryRow } from '@/lib/site/versions'
import { ChoiceField, LiveNote, MonthsField, Section, SettingField, SettingsForm, useFormValues, type StatedIn } from '../_form/SettingsForm'

export interface PoliciesEditorProps {
  fields: FlatForm
  version: number
  state: string
  history: readonly HistoryRow[]
  readOnly: string | null
  stated: Record<string, StatedIn>
  /** The cards the payment provider offers EMI on (fixed by the provider): the banks named should be these. */
  emiBanks: readonly string[]
}

/** "1 pm" for 13. */
function hourWords(hour: number): string {
  const h = hour % 12 || 12
  return `${h} ${hour < 12 ? 'am' : 'pm'}`
}

const HOURS = CUTOFF_HOURS.map((hour) => ({ value: String(hour), label: hourWords(hour) }))

/**
 * Settings, Policies: every limit and every service promise the shop states and follows, grouped as
 * customers meet them (returns, delivery, paying, gifts, client services, fittings). Amounts are in
 * rupees; months are chosen. Under each value, the pages whose words state it.
 */
export function PoliciesEditor({ emiBanks, ...props }: PoliciesEditorProps) {
  return (
    <SettingsForm group="policies" documentKey="settings.policies" toForm={policiesToForm} {...props}>
      <Section
        id="policies-returns"
        title="Returns, refunds and alterations"
        description="Product pages, the bag, checkout, order confirmations, accounts and the help pages state these. A new return window applies to orders placed after you save; orders already placed keep theirs."
      >
        <SettingField name="returnDays" label="Days to return" kind="number" unit="days" hint="From delivery. 7 to 365." />
        <SettingField name="alterationDays" label="Days for complimentary alterations" kind="number" unit="days" hint="Sleeve and hem, from delivery." />
        <SettingField name="promises.returnCheckDays" label="Days to check a return" kind="number" unit="working days" />
        <SettingField name="promises.refundWindow" label="Refund time to cards and banks" hint="Ending with working days, for example 5 to 7 working days. Refunds are dated by its last number." maxLength={40} />
        <SettingField name="promises.fastRefundWindow" label="Refund time to UPI and gift cards" hint="For example 3 working days." maxLength={40} />
        <SettingField name="promises.pickupHours" label="Pickup hours" hint="As a phrase: between 10 am and 6 pm." maxLength={60} />
        <SettingField name="promises.selfShipCap" label="Courier charge repaid" kind="rupees" hint="At most, for a return sent by the customer where doorstep pickup is not available." />
        <SettingField name="promises.damageReportHours" label="Hours to report damage" kind="number" unit="hours" hint="From delivery." />
        <SettingField name="promises.faultMonths" label="Months faults are covered" kind="number" unit="months" hint="From delivery." />
      </Section>

      <Section id="policies-delivery" title="Express delivery" description="Product pages, the PIN code check, checkout and the delivery page state these. Where express goes is in Settings, Delivery.">
        <SettingField name="expressFee" label="Express delivery fee" kind="rupees" hint="Including GST." />
        <ChoiceField name="expressCutoffHour" label="Order by" hint="Orders placed before this time (IST) go out the same day." options={HOURS} />
        <SettingField name="promises.deliveryAttempts" label="Delivery attempts" kind="number" unit="attempts" />
      </Section>

      <Section
        id="policies-paying"
        title="Paying"
        description="The bag, checkout and the payment pages offer each way to pay only within these limits, and placing an order checks the same ones."
      >
        <SettingField name="upiMaxPerTransaction" label="Largest payment by UPI" kind="rupees" />
        <SettingField name="codMaxOrder" label="Largest order paid in cash on delivery" kind="rupees" />
        <SettingField name="emiMinOrder" label="Smallest order for EMI" kind="rupees" />
        <EmiMonths />
        <SettingField name="emiAnnualInterestRate" label="Interest on longer EMI" kind="percent" hint="The yearly rate for EMI with interest, for example 15." />
        <SettingField
          name="promises.noCostEmiBanks"
          label="Banks offering no-cost EMI"
          hint={`As the terms and FAQs name them. Checkout offers EMI on cards from ${emiBanks.join(', ')}.`}
          maxLength={160}
          wide
        />
      </Section>

      <Section id="policies-gifts" title="Gift cards and gift notes" description="The home pages, the gift card page, the bag and checkout state these.">
        <SettingField name="giftCardFrom" label="Smallest gift card" kind="rupees" />
        <SettingField name="promises.giftCardValidityMonths" label="Months a gift card lasts" kind="number" unit="months" />
        <SettingField name="promises.giftNoteCharacters" label="Longest gift note" kind="number" unit="characters" hint="Checkout stops a note at this length." />
      </Section>

      <Section id="policies-service" title="Client services" description="The footer, the contact and help pages state these.">
        <SettingField name="promises.whatsappReply" label="WhatsApp reply time" hint="As a phrase: within the hour during opening times." maxLength={80} wide />
        <SettingField name="promises.emailReply" label="Email reply time" hint="As a phrase: within one working day." maxLength={60} wide />
        <SettingField name="promises.accessibilityReplyDays" label="Days to reply about accessibility" kind="number" unit="working days" />
      </Section>

      <Section id="policies-fittings" title="Fittings" description="The fittings page and the help pages state these.">
        <SettingField name="promises.alterationTurnaround" label="Alteration time" hint="As a phrase: seven working days." maxLength={40} />
        <SettingField name="promises.fittingLength" label="Length of a fitting" hint="As a phrase: about half an hour." maxLength={40} />
      </Section>

      <Section id="policies-accounts" title="Accounts and careers" description="The privacy policy and the careers page state these.">
        <SettingField name="promises.inactiveAccountYears" label="Years before an unused account is deleted" kind="number" unit="years" />
        <SettingField name="promises.careersEmail" label="Careers email address" kind="email" maxLength={120} />
      </Section>
    </SettingsForm>
  )
}

/** The EMI lengths: no-cost and with interest, never both for one length. */
function EmiMonths() {
  const values = useFormValues()
  const noCost = (values.emiNoCostMonths ?? '').split(',').filter(Boolean).map(Number)
  const interest = (values.emiInterestMonths ?? '').split(',').filter(Boolean).map(Number)
  const min = paiseFrom(values.emiMinOrder ?? '')
  const example =
    typeof min === 'number' && Number.isFinite(min) && min > 0 && noCost.length ? (
      <LiveNote>
        An order of {formatINR(min)} can be paid in {Math.max(...noCost)} no-cost instalments of about {formatINR(Math.ceil(min / Math.max(...noCost) / 100) * 100)}.
      </LiveNote>
    ) : null
  return (
    <>
      <MonthsField
        name="emiNoCostMonths"
        legend="No-cost EMI"
        choices={EMI_MONTH_CHOICES}
        unavailable={interest}
        hint="The longest is offered first: “No-cost EMI from … a month”."
        after={example}
      />
      <MonthsField name="emiInterestMonths" legend="EMI with interest" choices={EMI_MONTH_CHOICES} unavailable={noCost} hint="A length cannot be both no-cost and with interest." />
    </>
  )
}
