'use client'

import { hourLabel } from '@/lib/dates'
import { PAY_METHOD_LABELS, PAY_METHODS } from '@/lib/pay-methods'
import { CUTOFF_HOURS, payMethodsFrom, payMethodsText, policiesToForm, type FlatForm } from '@/lib/site/settings-forms'
import type { ReturnReason } from '@/lib/return-terms'
import type { HistoryRow } from '@/lib/site/versions'
import { RepeatList } from '@/ui/admin/RepeatList'
import { Checkbox } from '@/ui/Checkbox'
import { Switch } from '@/ui/Switch'
import { Typeset } from '@/ui/Typeset'
import { ChoiceField, LiveNote, Section, SettingField, SettingsForm, StatedLine, useSettingsForm, type StatedIn } from '../_form/SettingsForm'
import { RowsField, RowText } from '../_form/lists'
import formStyles from '../_form/settings-form.module.css'

export interface PoliciesEditorProps {
  fields: FlatForm
  version: number
  state: string
  history: readonly HistoryRow[]
  readOnly: string | null
  stated: Record<string, StatedIn>
}

const HOURS = CUTOFF_HOURS.map((hour) => ({ value: String(hour), label: hourLabel(hour) }))

/** A switch's two values, as its field holds them (src/lib/site/settings-forms.ts). */
const OFFERED = [
  { value: 'off', label: 'Not offered' },
  { value: 'on', label: 'Offered' },
]
const ALLOWED = [
  { value: 'off', label: 'No' },
  { value: 'on', label: 'Yes' },
]
const SHOWN = [
  { value: 'off', label: 'Not shown' },
  { value: 'on', label: 'Shown' },
]

const RETURN_WAYS = [
  { value: 'pickup', label: 'Doorstep pickup' },
  { value: 'customer', label: 'The customer sends the parcel' },
]
const HANDOVERS = [
  { value: 'pickup', label: 'At the pickup' },
  { value: 'after', label: 'Sent afterwards' },
]
const SALE_ITEMS = [
  { value: 'policy', label: 'Like other items' },
  { value: 'exchange', label: 'Exchange only' },
  { value: 'none', label: 'Not returnable' },
]

/** Which cash on delivery orders wait on hold to be confirmed. */
const COD_CHECK = [
  { value: 'none', label: 'No' },
  { value: 'first', label: 'First orders only' },
  { value: 'all', label: 'All orders' },
]

/** Why customers send an item back: the words, whether they are offered, and whether the fault is ours. */
function ReturnReasonsField() {
  const { readOnly } = useSettingsForm()
  return (
    <RowsField<ReturnReason>
      name="returnReasons"
      legend="Reasons for a return"
      hint="Customers see the reasons in this order. Mark Our fault for a faulty, incorrect or late item: the return is then free, the delivery and cash on delivery fees can be refunded, and the item can be exchanged for the same size."
      addLabel="Add a reason"
      newItem={() => ({ words: '', on: true, fault: false })}
      itemLabel={(row, index) => row.words || `Reason ${index + 1}`}
      movable
      min={1}
      max={12}
      render={(row, index, update, error) => (
        <div className={formStyles.reasonRow}>
          <RowText id={`return-reason-${index}`} label="Reason" value={row.words} maxLength={60} onChange={(words) => update({ words })} error={error('words')} />
          <Checkbox id={`return-reason-${index}-fault`} label="Our fault" checked={row.fault} disabled={readOnly} onChange={(event) => update({ fault: event.currentTarget.checked })} />
          <Switch label="Offered" checked={row.on} disabled={readOnly} onChange={(on) => update({ on })} />
        </div>
      )}
    />
  )
}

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
 * customers meet them (returns, delivery fees, paying, orders and stock, checkout, customer care, accounts). Amounts are in
 * rupees and include GST. Under each value, the pages whose words state it. Owners and managers
 * change it (STITCHFORD.md §5).
 */
export function PoliciesEditor(props: PoliciesEditorProps) {
  return (
    <SettingsForm group="policies" documentKey="settings.policies" toForm={policiesToForm} {...props}>
      <Section
        id="policies-returns"
        title="Returns and refunds"
        description="Shown on product pages, at checkout, in order confirmations and on the help pages. Changes to the return window, the return fee, how items are returned and returns of Sale items apply to new orders only."
      >
        <SettingField name="returnDays" label="Days to return" kind="number" unit="days" hint="Counted from delivery. Enter 7 to 365 days." />
        <ChoiceField
          name="returnsBy"
          label="How items are returned"
          hint="If the customer sends the parcel, doorstep pickup is not mentioned in the shop. Staff can still choose either way for a single return."
          options={RETURN_WAYS}
        />
        <SettingField name="firstPickupDay" label="First pickup day" kind="number" unit="working days" hint="1 to 7 working days after the request. Customers choose from three days, starting with this one. Staff can choose an earlier day." />
        <SettingField name="promises.pickupHours" label="Pickup hours" hint="For example between 10 am and 6 pm." maxLength={60} />
        <SettingField
          name="promises.selfShipCap"
          label="Courier charge reimbursed"
          kind="rupees"
          optional
          hint="The maximum you reimburse when a customer sends a return by courier, paid separately from the refund. Leave blank if the customer pays the courier charge. The full charge is always reimbursed for a faulty, incorrect or late item."
        />
        <SettingField
          name="returnFee"
          label="Return fee"
          kind="rupees"
          hint="Deducted from the refund, up to ₹1,000. Enter ₹0 for no fee. The fee never applies to exchanges, or to returns of faulty, incorrect or late items."
        />
        <SettingField
          name="packing"
          label="Packing instructions"
          kind="lines"
          maxLength={300}
          optional
          hint="Shown when a customer requests a return, in the message that confirms it and on the Returns & exchanges page. Up to 300 characters. Leave blank for none."
        />
        <ChoiceField name="exchangesOn" label="Exchanges" hint="For another size of the same item." options={OFFERED} />
        <ChoiceField
          name="exchangeHandover"
          label="Delivery of the new size"
          hint="Delivered by the courier who collects the old item, or sent separately afterwards. If the customer sends the parcel, the new size is always sent afterwards."
          options={HANDOVERS}
        />
        <ChoiceField
          name="saleReturns"
          label="Returns of Sale items"
          hint="For items ordered after you save. A single product can be made exchange only or not returnable in its details. A faulty, incorrect or late item can always be returned."
          options={SALE_ITEMS}
        />
        <ReturnReasonsField />
        <SettingField name="promises.returnCheckDays" label="Days to check a return" kind="number" unit="working days" hint="Counted from the day the item is received, and included in the refund times below." />
        <SettingField name="promises.refundWindow" label="Refund time to cards and banks" hint="Enter a time in working days, for example 5 to 7 working days. The refund date given to customers is based on the longer time." maxLength={40} />
        <SettingField name="promises.fastRefundWindow" label="Refund time to UPI" hint="For example 3 working days." maxLength={40} />
        <SettingField name="promises.damageReportHours" label="Hours to report damage" kind="number" unit="hours" hint="Counted from delivery." />
        <SettingField name="promises.faultMonths" label="Months defects are covered" kind="number" unit="months" hint="Counted from delivery." />
      </Section>

      <Section id="policies-sale" title="Sale prices" description="The “was” price is the item’s lowest price in the 30 days before the reduction, as the terms of sale explain.">
        <ChoiceField
          name="percentOffShown"
          label="Percentage off beside sale prices"
          hint={<Typeset text="For example ₹899, was ₹1,049, 14% off. In whole percentages, rounded down, wherever a “was” price is shown." />}
          options={SHOWN}
        />
      </Section>

      <Section
        id="policies-delivery"
        title="Delivery fees"
        description="Changes apply to new orders; existing orders keep their fees. Express and remote PIN codes are in Settings, Delivery."
      >
        <SettingField
          name="freeDeliveryFrom"
          label="Free standard delivery from"
          kind="rupees"
          hint="The value of the items, after any discount. Enter ₹0 for free delivery on every order."
        />
        <SettingField name="standardFee" label="Standard delivery fee" kind="rupees" hint="Charged below that amount. Includes GST at the same rate as the items. Up to ₹1,000." />
        <SettingField
          name="remoteFee"
          label="Fee for remote areas"
          kind="rupees"
          optional
          hint="Charged instead of the standard fee for delivery to the remote PIN codes in Settings, Delivery. Leave blank to charge the same fee everywhere."
        />
        <ChoiceField
          name="expressOn"
          label="Express delivery"
          hint="Next-day delivery to the express PIN codes. If not offered, it does not appear anywhere in the shop."
          options={OFFERED}
        />
        <SettingField name="expressFee" label="Express delivery fee" kind="rupees" hint="Includes GST. Charged only while express delivery is offered." />
        <SettingField name="expressFreeFrom" label="Free express delivery from" kind="rupees" optional hint="The value of the items, after any discount. Leave blank to charge the fee on every express order." />
        <ChoiceField
          name="expressCutoffHour"
          label="Express cut-off time"
          hint="Express orders placed before this time (IST) on a working day are dispatched the same day. Working days are in Settings, Delivery."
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
        <SettingField name="holdMinutes" label="Time to pay online" kind="number" unit="minutes" hint="How long items are reserved while a customer pays, 10 to 60 minutes. An order not paid for in this time is cancelled and its items return to stock. A customer who starts another payment near the end has up to 10 minutes to complete it." />
      </Section>

      <Section id="policies-cod" title="Cash on delivery" description="The minimum and maximum apply to the order total, including delivery but not the cash on delivery fee.">
        <SettingField name="codMinOrder" label="Minimum cash on delivery order" kind="rupees" hint="Enter ₹0 for no minimum." />
        <SettingField name="codMaxOrder" label="Maximum cash on delivery order" kind="rupees" />
        <SettingField name="codFee" label="Cash on delivery fee" kind="rupees" hint="Added to the order. Includes GST at the same rate as the items. Up to ₹1,000." />
        <SettingField
          name="codExcludedPins"
          label="PIN codes without cash on delivery"
          kind="lines"
          optional
          hint="Full PIN codes or their first digits, separated by commas. For example, 79 covers every PIN code that begins with 79."
        />
        <ChoiceField
          name="codCheck"
          label="Confirm before packing"
          hint="The orders you choose stay on hold until you confirm them with the customer and release them. Customers are told that they may receive a call. A first order is the first from a mobile number or account."
          options={COD_CHECK}
        />
      </Section>

      <Section id="policies-orders" title="Orders and stock" description="The limits are shown in the bag and checked again when the order is placed.">
        <SettingField name="maxPerItem" label="Maximum quantity of one item" kind="number" unit="items" hint="In one size and colour, 1 to 20." />
        <SettingField name="maxItems" label="Maximum items in an order" kind="number" unit="items" optional hint="Leave blank for no limit." />
        <SettingField name="minOrder" label="Minimum order value" kind="rupees" hint="The value of the items, before any discount. Enter ₹0 for no minimum." />
        <ChoiceField
          name="lowStockShown"
          label="Low stock for customers"
          hint="“Only 2 left” on sizes and product cards, and the Low stock badge."
          options={SHOWN}
        />
        <SettingField name="lowStockSize" label="Low stock in a size" kind="number" unit="left" hint="Shown to customers at this number or fewer." />
        <SettingField name="lowStockProduct" label="Low stock in a product" kind="number" unit="left" hint="All sizes together, on product cards." />
        <SettingField name="officeLowStock" label="Low stock for staff" kind="number" unit="left" hint="For the lists on Overview, Stock and Products. Customers do not see it." />
        <ChoiceField name="notifyOn" label="Notify me" hint="Customers can ask to be notified when a sold-out size is back in stock. If not offered, customers who have already asked are still notified." options={OFFERED} />
      </Section>

      <Section id="policies-cancelling" title="Cancelling an order" description="The FAQs and the terms of sale are updated to match.">
        <ChoiceField
          name="customerCancelOn"
          label="Customers can cancel online"
          hint="Until the order is packed, in the account and in Track an order. All items return to stock, and a refund for a paid order appears in Refunds due for you to pay."
          options={ALLOWED}
        />
      </Section>

      <Section id="policies-checkout" title="Checkout" description="The optional parts of checkout.">
        <ChoiceField name="guestOn" label="Ordering without an account" hint="If not offered, customers sign in before checkout." options={OFFERED} />
        <ChoiceField name="deliveryNotesOn" label="Delivery instructions" hint="A field for the courier, up to 200 characters. Shown on the order in the office." options={OFFERED} />
        <ChoiceField name="gstinOn" label="GSTIN for business invoices" hint="The FAQs and the terms of sale are updated to match." options={OFFERED} />
        <ChoiceField name="newsletterTickOn" label="Newsletter" hint="A tick box, never ticked in advance." options={OFFERED} />
      </Section>

      <Section id="policies-reviews" title="Customer reviews" description="Reviews are checked and published in Catalogue, Reviews.">
        <ChoiceField
          name="reviewsOn"
          label="Ratings and reviews"
          hint="Ratings appear on product pages, on product cards and in search results, and delivered orders show Write a review. If not shown, reviews are still kept in the office, and the section about them is left out of the terms of sale."
          options={SHOWN}
        />
      </Section>

      <Section id="policies-service" title="Customer care" description="Shown in the footer and on the contact and help pages.">
        <SettingField name="promises.whatsappReply" label="WhatsApp reply time" hint="For example within one hour during opening hours." maxLength={80} wide />
        <SettingField name="promises.emailReply" label="Email reply time" hint="For example within one working day." maxLength={60} wide />
        <SettingField name="promises.accessibilityReplyDays" label="Days to reply about accessibility" kind="number" unit="working days" />
      </Section>

      <Section id="policies-accounts" title="Accounts" description="Shown in the privacy policy.">
        <SettingField name="promises.inactiveAccountYears" label="Years before an inactive account is deleted" hint="Applies to accounts with no sign-in or order in that time. The customer is notified first, and the account is closed 48 hours after that message is sent. Records of orders, payments, invoices, returns and complaints are kept." kind="number" unit="years" />
      </Section>
    </SettingsForm>
  )
}
