'use client'

import { CUTOFF_HOURS, policiesToForm, type FlatForm } from '@/lib/site/settings-forms'
import type { HistoryRow } from '@/lib/site/versions'
import { ChoiceField, Section, SettingField, SettingsForm, type StatedIn } from '../_form/SettingsForm'

export interface PoliciesEditorProps {
  fields: FlatForm
  version: number
  state: string
  history: readonly HistoryRow[]
  readOnly: string | null
  stated: Record<string, StatedIn>
}

/** "1 pm" for 13. */
function hourWords(hour: number): string {
  const h = hour % 12 || 12
  return `${h} ${hour < 12 ? 'am' : 'pm'}`
}

const HOURS = CUTOFF_HOURS.map((hour) => ({ value: String(hour), label: hourWords(hour) }))

/** The express switch's two values, as its field holds them (src/lib/site/settings-forms.ts). */
const EXPRESS = [
  { value: 'off', label: 'Not offered' },
  { value: 'on', label: 'Offered' },
]

/**
 * Settings, Policies: every limit, fee and service promise the shop states and follows, grouped as
 * customers meet them (returns, delivery, paying, client services, fittings). Amounts are in
 * rupees and include GST. Under each value, the pages whose words state it. Owners and managers
 * change it (MONOCUFF.md §5).
 */
export function PoliciesEditor(props: PoliciesEditorProps) {
  return (
    <SettingsForm group="policies" documentKey="settings.policies" toForm={policiesToForm} {...props}>
      <Section
        id="policies-returns"
        title="Returns, refunds and alterations"
        description="Product pages, the bag, checkout, order confirmations, accounts and the help pages state these. A new return window applies to orders placed after you save; orders already placed keep theirs."
      >
        <SettingField name="returnDays" label="Days to return" kind="number" unit="days" hint="From delivery. 7 to 365. The store’s description (Settings, Store details) gives the days in its own words." />
        <SettingField name="alterationDays" label="Days for complimentary alterations" kind="number" unit="days" hint="Sleeve and hem, from delivery." />
        <SettingField name="promises.returnCheckDays" label="Days to check a return" kind="number" unit="working days" />
        <SettingField name="promises.refundWindow" label="Refund time to cards and banks" hint="Ending with working days, for example 5 to 7 working days. Refunds are dated by its last number." maxLength={40} />
        <SettingField name="promises.fastRefundWindow" label="Refund time to UPI" hint="For example 3 working days." maxLength={40} />
        <SettingField name="promises.pickupHours" label="Pickup hours" hint="As a phrase: between 10 am and 6 pm." maxLength={60} />
        <SettingField name="promises.selfShipCap" label="Courier charge repaid" kind="rupees" hint="At most, for a return sent by the customer where doorstep pickup is not available. Paid back by UPI or bank transfer, apart from the refund: a refund on an order is never more than was paid for it." />
        <SettingField name="promises.damageReportHours" label="Hours to report damage" kind="number" unit="hours" hint="From delivery." />
        <SettingField name="promises.faultMonths" label="Months faults are covered" kind="number" unit="months" hint="From delivery." />
      </Section>

      <Section
        id="policies-delivery"
        title="Delivery"
        description="The bag, checkout, product pages, the PIN code check and the delivery page state these, and every new order is charged by them; orders already placed keep their fees. Where express goes is in Settings, Delivery."
      >
        <SettingField
          name="freeDeliveryFrom"
          label="Free standard delivery from"
          kind="rupees"
          hint="The shirts in an order, after any discount. ₹0 here or as the fee makes standard delivery free on every order; the starting words then say “Free delivery across India”. Words that give the amounts themselves are listed below, and the store’s description (Settings, Store details) gives the amount in its own words."
        />
        <SettingField name="standardFee" label="Standard delivery fee" kind="rupees" hint="Below that amount. Including GST, at the shirts’ rate. Up to ₹1,000." />
        <ChoiceField
          name="expressOn"
          label="Express delivery"
          hint="Next-day delivery to the express PIN codes. While it is not offered, nothing on the shop offers or promises it."
          options={EXPRESS}
        />
        <SettingField name="expressFee" label="Express delivery fee" kind="rupees" hint="Including GST. Charged only while express is offered." />
        <ChoiceField
          name="expressCutoffHour"
          label="Express orders by"
          hint="Express orders placed before this time (IST) go out the same day. Standard orders go out the next working day."
          options={HOURS}
        />
        <SettingField name="promises.deliveryAttempts" label="Delivery attempts" kind="number" unit="attempts" />
      </Section>

      <Section
        id="policies-paying"
        title="Paying"
        description="The bag, checkout and the payment pages offer each way to pay only within these limits, and placing an order checks the same ones."
      >
        <SettingField name="upiMaxPerTransaction" label="Largest payment by UPI" kind="rupees" />
        <SettingField name="codMaxOrder" label="Largest order paid in cash on delivery" kind="rupees" hint="The shirts and delivery, without the cash on delivery fee." />
        <SettingField name="codFee" label="Cash on delivery fee" kind="rupees" hint="Added to an order paid in cash. Including GST, at the shirts’ rate. Up to ₹1,000." />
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
