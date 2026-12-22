'use client'

import { PAY_METHOD_LABELS, PAY_METHODS } from '@/lib/pay-methods'
import { CUTOFF_HOURS, payMethodsFrom, payMethodsText, policiesToForm, type FlatForm } from '@/lib/site/settings-forms'
import type { HistoryRow } from '@/lib/site/versions'
import { RepeatList } from '@/ui/admin/RepeatList'
import { Switch } from '@/ui/Switch'
import { ChoiceField, LiveNote, Section, SettingField, SettingsForm, StatedLine, useSettingsForm, type StatedIn } from '../_form/SettingsForm'
import formStyles from '../_form/settings-form.module.css'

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

/** The payment methods, each on or off, in the order customers see them; one field in the form (payMethodsText). */
function PayMethodsField() {
  const { doc, errors, readOnly, set, stated } = useSettingsForm()
  const ways = payMethodsFrom(doc.value.payMethods ?? '')
  const codOff = ways.some((way) => way.method === 'cod' && !way.on)
  return (
    <div className={formStyles.wide}>
      <input type="hidden" name="payMethods" value={doc.value.payMethods ?? ''} />
      <RepeatList
        legend="Payment methods"
        hint="In the order customers see them at checkout. The first one available is chosen for them."
        items={ways}
        onChange={(next) => set('payMethods', payMethodsText(next))}
        itemLabel={(way) => PAY_METHOD_LABELS[way.method]}
        min={PAY_METHODS.length}
        movable={!readOnly}
        error={errors.payMethods}
        render={(way, _index, update) => (
          <Switch label={PAY_METHOD_LABELS[way.method]} checked={way.on} disabled={readOnly} onChange={(on) => update({ ...way, on })} />
        )}
      />
      {codOff ? <LiveNote>If the description in Settings, Store details mentions cash on delivery, please update it as well.</LiveNote> : null}
      <StatedLine stated={stated.payMethods} />
    </div>
  )
}

/**
 * Settings, Policies: every limit, fee and service promise the shop states and follows, grouped as
 * customers meet them (returns, delivery, paying, customer care, accounts). Amounts are in
 * rupees and include GST. Under each value, the pages whose words state it. Owners and managers
 * change it (STITCHFORD.md §5).
 */
export function PoliciesEditor(props: PoliciesEditorProps) {
  return (
    <SettingsForm group="policies" documentKey="settings.policies" toForm={policiesToForm} {...props}>
      <Section
        id="policies-returns"
        title="Returns and refunds"
        description="Shown on product pages, in the bag, at checkout, in order confirmations, in accounts and on the help pages. A new return period applies to orders placed after you save; existing orders keep theirs."
      >
        <SettingField name="returnDays" label="Days to return" kind="number" unit="days" hint="Counted from delivery, 7 to 365. If you change this, update the description in Settings, Store details as well." />
        <SettingField name="promises.returnCheckDays" label="Days to check a return" kind="number" unit="working days" />
        <SettingField name="promises.refundWindow" label="Refund time to cards and banks" hint="End with working days, for example 5 to 7 working days. Refund dates use the last number." maxLength={40} />
        <SettingField name="promises.fastRefundWindow" label="Refund time to UPI" hint="For example 3 working days." maxLength={40} />
        <SettingField name="promises.pickupHours" label="Pickup hours" hint="For example between 10 am and 6 pm." maxLength={60} />
        <SettingField name="promises.selfShipCap" label="Courier charge reimbursed" kind="rupees" hint="Maximum, for a return sent by the customer where doorstep pickup is not available. Paid by UPI or bank transfer, separately from the refund, which never exceeds the amount paid for the order." />
        <SettingField name="promises.damageReportHours" label="Hours to report damage" kind="number" unit="hours" hint="Counted from delivery." />
        <SettingField name="promises.faultMonths" label="Months defects are covered" kind="number" unit="months" hint="Counted from delivery." />
      </Section>

      <Section
        id="policies-delivery"
        title="Delivery"
        description="Shown in the bag, at checkout, on product pages, in the PIN code check and on the delivery page. Changes apply to new orders; existing orders keep their fees. Express PIN codes are in Settings, Delivery."
      >
        <SettingField
          name="freeDeliveryFrom"
          label="Free standard delivery from"
          kind="rupees"
          hint="The value of the items, after any discount. Enter ₹0 here or as the fee for free standard delivery on every order, shown as “Free delivery across India”. If you change this, update the description in Settings, Store details as well."
        />
        <SettingField name="standardFee" label="Standard delivery fee" kind="rupees" hint="Charged below that amount. Includes GST at the items’ rate. Up to ₹1,000." />
        <ChoiceField
          name="expressOn"
          label="Express delivery"
          hint="Next-day delivery to the express PIN codes. If not offered, it does not appear anywhere in the shop."
          options={EXPRESS}
        />
        <SettingField name="expressFee" label="Express delivery fee" kind="rupees" hint="Includes GST. Charged only while express delivery is offered." />
        <ChoiceField
          name="expressCutoffHour"
          label="Express cut-off time"
          hint="Express orders placed before this time (IST) are dispatched the same day. Standard orders are dispatched on the next working day."
          options={HOURS}
        />
        <SettingField name="promises.deliveryAttempts" label="Delivery attempts" kind="number" unit="attempts" />
      </Section>

      <Section
        id="policies-paying"
        title="Payment"
        description="Changes apply in the bag, at checkout, on the payment pages, in the footer and wherever a page lists the payment methods."
      >
        <PayMethodsField />
        <SettingField name="upiMaxPerTransaction" label="Maximum UPI payment" kind="rupees" />
        <SettingField name="holdMinutes" label="Time to pay online" kind="number" unit="minutes" hint="Items are reserved for this long, then returned to stock if the order is not paid for. 10 to 60." />
      </Section>

      <Section id="policies-cod" title="Cash on delivery" description="These limits apply while cash on delivery is on. The items and delivery are compared, excluding the cash on delivery fee.">
        <SettingField name="codMinOrder" label="Minimum cash on delivery order" kind="rupees" hint="Enter ₹0 for no minimum." />
        <SettingField name="codMaxOrder" label="Maximum cash on delivery order" kind="rupees" />
        <SettingField name="codFee" label="Cash on delivery fee" kind="rupees" hint="Added to the order. Includes GST at the items’ rate. Up to ₹1,000." />
        <SettingField
          name="codExcludedPins"
          label="PIN codes without cash on delivery"
          kind="lines"
          optional
          hint="Full PIN codes or their first digits, separated by commas. For example, 79 covers every PIN code that begins with 79."
        />
      </Section>

      <Section id="policies-service" title="Customer care" description="Shown in the footer and on the contact and help pages.">
        <SettingField name="promises.whatsappReply" label="WhatsApp reply time" hint="For example within one hour during opening hours." maxLength={80} wide />
        <SettingField name="promises.emailReply" label="Email reply time" hint="For example within one working day." maxLength={60} wide />
        <SettingField name="promises.accessibilityReplyDays" label="Days to reply about accessibility" kind="number" unit="working days" />
      </Section>

      <Section id="policies-accounts" title="Accounts" description="Shown in the privacy policy.">
        <SettingField name="promises.inactiveAccountYears" label="Years before an inactive account is deleted" kind="number" unit="years" />
      </Section>
    </SettingsForm>
  )
}
