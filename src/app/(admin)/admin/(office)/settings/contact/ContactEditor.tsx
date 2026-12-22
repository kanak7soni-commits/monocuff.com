'use client'

import { documentNumber } from '@/lib/invoice'
import { STATES } from '@/lib/states'
import { phoneNumber, tollFree } from '@/lib/site/telephone'
import { contactToForm, type FlatForm } from '@/lib/site/settings-forms'
import type { HistoryRow } from '@/lib/site/versions'
import { Notice } from '@/ui/Notice'
import { ChoiceField, LiveNote, Section, SettingField, SettingsForm, useFormValues, type StatedIn } from '../_form/SettingsForm'
import styles from '../_form/settings-form.module.css'

export interface ContactEditorProps {
  fields: FlatForm
  version: number
  state: string
  history: readonly HistoryRow[]
  readOnly: string | null
  stated: Record<string, StatedIn>
  /** The invented details the shop started with, by field, that nobody has confirmed as their own. */
  samples: Readonly<Record<string, string>>
  /** The GSTIN orders are placed with now, to say when a change applies. */
  savedGstin: string
  /** Payments go through the test gateway: nothing is paid to the UPI ID yet. */
  testMode: boolean
  /** The financial year now and the last invoice number used in it. */
  counter: { year: string; last: number }
}

/**
 * Settings, Contact and legal: customer care (the call links follow the telephone), WhatsApp (offered
 * or not, on the telephone number or its own), the company's legal details with the GSTIN (and the
 * GST state it implies) and the CIN, the UPI ID for payments, the address for parcels and returns when it
 * is not the registered office, who makes the clothing when it is another company, what the GST invoice
 * adds and how it is numbered, GST on clothing, and the Grievance Officer. Stitchford has no atelier to
 * visit (STITCHFORD.md §8): its name and addresses are no longer kept.
 */
export function ContactEditor({ savedGstin, testMode, counter, ...props }: ContactEditorProps) {
  return (
    <SettingsForm group="contact" documentKey="settings.contact" toForm={contactToForm} {...props}>
      <SamplesNote samples={props.samples} />
      <Section id="contact-services" title="Customer care" description="Shown in the footer, help pages, checkout, product pages, messages and invoices.">
        <SettingField name="clientServices.phone" label="Telephone" kind="tel" hint="With +91 and the area code, or a toll-free 1800 or 1860 number." maxLength={24} />
        <SettingField name="clientServices.email" label="Email address" kind="email" maxLength={120} />
        <SettingField name="clientServices.hours" label="Opening hours" hint="For example Monday to Saturday, 10 am to 7 pm IST. Up to 80 characters." maxLength={80} wide />
      </Section>

      <Section id="contact-whatsapp" title="WhatsApp" description="A chat with customer care, offered beside the telephone number across the shop.">
        <ChoiceField
          name="whatsapp.on"
          label="WhatsApp"
          hint="If not offered, WhatsApp does not appear anywhere in the shop, and no order updates are sent there."
          options={WHATSAPP}
        />
        <WhatsappNumber />
      </Section>

      <Section
        id="contact-legal"
        title="Company"
        description="Shown on invoices, the terms of sale, product pages and the footer. Changes apply to new orders; existing orders keep the previous details."
      >
        <SettingField name="legalName" label="Legal name" maxLength={120} wide />
        <SettingField name="registeredOffice" label="Registered office" hint="The company’s official address. Parcels and returns can use another address, entered below." maxLength={200} wide />
        <SettingField name="gstin" label="GSTIN" hint="15 characters, as on the GST registration certificate." maxLength={15} autoComplete="off" after={<GstState savedGstin={savedGstin} />} />
        <SettingField name="cin" label="CIN" hint="Corporate Identity Number, 21 characters. Shown in the footer, at checkout and on invoices." maxLength={24} optional />
        <SettingField name="upiPayee" label="UPI ID for payments" hint="Used in the payment QR code, for example yourstore@icici." maxLength={110} after={<UpiNote testMode={testMode} />} />
      </Section>

      <Section
        id="contact-parcels"
        title="Parcels and returns"
        description="Printed on address labels, and given to customers who send a return by courier. Changes apply at once, for every order. Invoices keep the registered office."
      >
        <SettingField
          name="parcels.address"
          label="Address for parcels and returns"
          hint="Where you pack orders and receive returns. Include the city, state and PIN code. Leave blank to use the registered office."
          maxLength={300}
          optional
          wide
        />
        <SettingField name="parcels.phone" label="Telephone at this address" kind="tel" hint="For couriers. Leave blank to use the customer care telephone." maxLength={24} optional />
      </Section>

      <Section
        id="contact-maker"
        title="Manufacturer"
        description="Product pages name the manufacturer, as the Legal Metrology rules require. Leave both fields blank if your company makes the clothing. A product made by another company can name its own manufacturer in Products."
      >
        <SettingField name="maker.name" label="Manufacturer or packer" maxLength={120} optional wide />
        <SettingField name="maker.address" label="Manufacturer’s address" hint="Include the city, state and PIN code." maxLength={300} optional wide />
      </Section>

      <Section id="contact-invoice" title="Invoices and packing slips" description="Each order is given its GST invoice when it is packed. The first four apply to invoices issued after you save.">
        <SettingField name="invoice.prefix" label="Invoice number prefix" hint="1 to 3 letters or digits." maxLength={3} after={<InvoiceExample counter={counter} />} />
        <SettingField name="invoice.pan" label="PAN" hint="10 characters, as in the GSTIN. Shown on invoices." maxLength={12} optional />
        <SettingField name="invoice.signatory" label="Authorised signatory" hint="The name of the person who signs for the company. It is printed below a line to sign on. Leave blank for invoices that need no signature." maxLength={80} optional />
        <SettingField name="invoice.note" label="Note on invoices" hint="One line at the foot of every invoice, up to 200 characters." maxLength={200} optional wide />
        <SettingField
          name="packingNote"
          label="Note on packing slips"
          hint="Printed on the slip in every parcel, above how to return the items. Up to 200 characters."
          maxLength={200}
          optional
          wide
        />
      </Section>

      <Section
        id="contact-gst"
        title="GST on clothing"
        description="Applies to every product taxed as clothing. The value of a piece is its price before tax. Prices in the shop include GST and do not change; orders already placed keep the rates they were charged."
      >
        <Rates name="clothingGst" />
        <h3 className={styles.partTitle}>Next change</h3>
        <LiveNote wide>When new rates are announced, enter them here with the date they begin. They apply from that day on. Leave all four fields blank if no change is due.</LiveNote>
        <Rates name="clothingGst.next" next />
      </Section>

      <Section id="contact-grievance" title="Grievance Officer" description="Shown on product pages, the grievance redressal page, invoices and the footer, as required by the Consumer Protection (E-Commerce) Rules.">
        <SettingField name="grievanceOfficer.name" label="Name" maxLength={80} />
        <SettingField name="grievanceOfficer.email" label="Email address" kind="email" maxLength={120} />
        <SettingField name="grievanceOfficer.phone" label="Telephone" kind="tel" hint="With +91 and the area code, or a toll-free number." maxLength={24} />
      </Section>
    </SettingsForm>
  )
}

/** What Sample means beside a field, while one still holds what the shop started with. */
function SamplesNote({ samples }: { samples: Readonly<Record<string, string>> }) {
  const values = useFormValues()
  if (!Object.entries(samples).some(([name, value]) => values[name] === value)) return null
  return (
    <Notice tone="info" title="Some of these details are samples.">
      The fields marked Sample hold what the shop was set up with. Replace them with your own before you take orders.
    </Notice>
  )
}

/** The four fields of GST on clothing, now or from the next change: its first day, the limit, and the rate on each side of it. */
function Rates({ name, next }: { name: string; next?: boolean }) {
  const label = (now: string, then: string) => (next ? then : now)
  return (
    <>
      <SettingField name={`${name}.from`} label={label('In force from', 'New rates begin on')} kind="date" optional={next} />
      <SettingField name={`${name}.limit`} label={label('Price limit', 'New price limit')} kind="rupees" hint="The value of one piece before tax." optional={next} />
      <SettingField name={`${name}.lowRate`} label={label('GST up to the limit', 'New GST up to the limit')} kind="number" unit="%" optional={next} />
      <SettingField name={`${name}.highRate`} label={label('GST above the limit', 'New GST above the limit')} kind="number" unit="%" optional={next} />
    </>
  )
}

/** The next invoice's number with the prefix as it is typed. */
function InvoiceExample({ counter }: { counter: { year: string; last: number } }) {
  const prefix = (useFormValues()['invoice.prefix'] ?? '').trim().toUpperCase()
  if (!/^[A-Z0-9]{1,3}$/.test(prefix)) return null
  return <LiveNote>The next invoice will be {documentNumber(prefix, counter.year, counter.last + 1)}. The next number can be changed below.</LiveNote>
}

/** The WhatsApp switch's two values, as its field holds them (src/lib/site/settings-forms.ts). */
const WHATSAPP = [
  { value: 'on', label: 'Offered' },
  { value: 'off', label: 'Not offered' },
]

/** WhatsApp's own number, asked for only while WhatsApp is offered, and the number the chats go to as it is typed. */
function WhatsappNumber() {
  const values = useFormValues()
  if (values['whatsapp.on'] !== 'on') return <input type="hidden" name="whatsapp.phone" value={values['whatsapp.phone'] ?? ''} />
  const own = (values['whatsapp.phone'] ?? '').trim()
  const telephone = phoneNumber(values['clientServices.phone'] ?? '') ?? ''
  const number = own ? phoneNumber(own) : telephone
  return (
    <SettingField
      name="whatsapp.phone"
      label="WhatsApp number"
      kind="tel"
      hint="Leave blank to use the telephone number."
      optional
      maxLength={24}
      after={
        !own && tollFree(telephone) ? (
          <LiveNote tone="warning">The telephone number is toll-free. Please enter the number you use for WhatsApp.</LiveNote>
        ) : number ? (
          <LiveNote>Chats open with {number}. Please check that it receives WhatsApp messages.</LiveNote>
        ) : null
      }
    />
  )
}

/** The state the GSTIN names, and when a change applies. */
function GstState({ savedGstin }: { savedGstin: string }) {
  const gstin = (useFormValues().gstin ?? '').trim().toUpperCase()
  const code = gstin.slice(0, 2)
  const state = STATES.find((s) => s.code === code)
  if (!/^\d{2}/.test(gstin)) return <LiveNote>The first two digits are the code of the state where the store is registered.</LiveNote>
  if (!state) return <LiveNote tone="warning">{code} is not a valid state code. Please check the first two digits.</LiveNote>
  const changed = gstin !== savedGstin.toUpperCase()
  return (
    <LiveNote>
      Registered in {state.name} (code {code}). Orders delivered in {state.name} are charged CGST and SGST; all other orders are charged IGST.
      {changed ? ' A new GSTIN applies to orders placed after you save; existing orders keep the GSTIN and tax they were invoiced with.' : null}
    </LiveNote>
  )
}

function UpiNote({ testMode }: { testMode: boolean }) {
  return (
    <LiveNote>
      {testMode
        ? 'Payments are in test mode, so the QR code does not use this ID yet. No money is taken.'
        : 'QR code payments go to this ID as soon as you save. Please test it with a small payment.'}
    </LiveNote>
  )
}
