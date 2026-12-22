'use client'

import { STATES } from '@/lib/states'
import { phoneNumber, tollFree } from '@/lib/site/telephone'
import { contactToForm, type FlatForm } from '@/lib/site/settings-forms'
import type { HistoryRow } from '@/lib/site/versions'
import { ChoiceField, LiveNote, Section, SettingField, SettingsForm, useFormValues, type StatedIn } from '../_form/SettingsForm'

export interface ContactEditorProps {
  fields: FlatForm
  version: number
  state: string
  history: readonly HistoryRow[]
  readOnly: string | null
  stated: Record<string, StatedIn>
  /** The GSTIN orders are placed with now, to say when a change applies. */
  savedGstin: string
  /** Payments go through the test gateway: nothing is paid to the UPI ID yet. */
  testMode: boolean
}

/**
 * Settings, Contact and legal: customer care (the call links follow the telephone), WhatsApp (offered
 * or not, on the telephone number or its own), the company's legal details with the GSTIN (and the
 * GST state it implies) and the CIN, the UPI ID for payments,
 * and the Grievance Officer. Stitchford has no atelier to visit (STITCHFORD.md §8): its name and
 * addresses are no longer kept.
 */
export function ContactEditor({ savedGstin, testMode, ...props }: ContactEditorProps) {
  return (
    <SettingsForm group="contact" documentKey="settings.contact" toForm={contactToForm} {...props}>
      <Section id="contact-services" title="Customer care" description="Shown in the footer, help pages, checkout, product pages, messages and invoices.">
        <SettingField name="clientServices.phone" label="Telephone" kind="tel" hint="With +91 and the area code, or a toll-free 1800 or 1860 number." maxLength={24} />
        <SettingField name="clientServices.email" label="Email address" kind="email" maxLength={120} />
        <SettingField name="clientServices.hours" label="Opening hours" hint="For example Monday to Saturday, 10 am to 7 pm IST. Up to 80 characters." maxLength={80} wide />
      </Section>

      <Section id="contact-whatsapp" title="WhatsApp" description="A chat with customer care, offered beside the telephone number across the shop.">
        <ChoiceField
          name="whatsapp.on"
          label="WhatsApp"
          hint="If not offered, WhatsApp does not appear anywhere in the shop, and order updates go by SMS and email."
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
        <SettingField name="registeredOffice" label="Registered office" hint="Also the return address where doorstep pickup is not available." maxLength={200} wide />
        <SettingField name="gstin" label="GSTIN" hint="15 characters, as on the GST registration certificate." maxLength={15} autoComplete="off" after={<GstState savedGstin={savedGstin} />} />
        <SettingField name="cin" label="CIN" hint="Corporate Identity Number, 21 characters. Shown in the footer, at checkout and on invoices." maxLength={24} optional />
        <SettingField name="upiPayee" label="UPI ID for payments" hint="Used in the payment QR code, for example yourstore@icici." maxLength={110} after={<UpiNote testMode={testMode} />} />
      </Section>

      <Section id="contact-grievance" title="Grievance Officer" description="Shown on product pages, the grievance redressal page, invoices and the footer, as required by the Consumer Protection (E-Commerce) Rules.">
        <SettingField name="grievanceOfficer.name" label="Name" maxLength={80} />
        <SettingField name="grievanceOfficer.email" label="Email address" kind="email" maxLength={120} />
        <SettingField name="grievanceOfficer.phone" label="Telephone" kind="tel" hint="With +91 and the area code, or a toll-free number." maxLength={24} />
      </Section>
    </SettingsForm>
  )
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
