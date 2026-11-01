'use client'

import { STATES } from '@/lib/states'
import { contactToForm, type FlatForm } from '@/lib/site/settings-forms'
import type { HistoryRow } from '@/lib/site/versions'
import { LiveNote, Section, SettingField, SettingsForm, useFormValues, type StatedIn } from '../_form/SettingsForm'

export interface ContactEditorProps {
  fields: FlatForm
  version: number
  state: string
  history: readonly HistoryRow[]
  readOnly: string | null
  stated: Record<string, StatedIn>
  /** The GSTIN orders are placed with now, to say when a change applies. */
  savedGstin: string
}

/**
 * Settings, Contact and legal: client services (the call and WhatsApp links follow the number), the
 * atelier, the company's legal details with the GSTIN (and the GST state it implies), the UPI ID
 * payments go to, and the Grievance Officer.
 */
export function ContactEditor({ savedGstin, ...props }: ContactEditorProps) {
  return (
    <SettingsForm group="contact" documentKey="settings.contact" toForm={contactToForm} {...props}>
      <Section id="contact-services" title="Client services" description="On every page’s footer, the help pages, checkout, product pages, messages and invoices.">
        <SettingField name="clientServices.phone" label="Telephone" kind="tel" hint="With +91 and the area code, as customers dial it." maxLength={20} after={<PhoneLinks />} />
        <SettingField name="clientServices.email" label="Email address" kind="email" maxLength={120} />
        <SettingField name="clientServices.hours" label="Opening hours" hint="For example Monday to Saturday, 10 am to 7 pm IST. Up to 80 characters." maxLength={80} wide />
      </Section>

      <Section id="contact-atelier" title="The atelier" description="Where fittings take place: the footer, the contact and fittings pages, and tracking.">
        <SettingField name="atelier.name" label="Name" maxLength={60} />
        <SettingField name="atelier.city" label="City" hint="For “our Mumbai atelier”." maxLength={40} />
        <SettingField name="atelier.address" label="Address" hint="In full, with the PIN code." maxLength={160} wide />
        <SettingField name="atelier.shortAddress" label="Short address" hint="Without the PIN code, as the footer shows it." maxLength={120} wide />
        <SettingField name="atelier.area" label="Area" hint="For “at our atelier in Kala Ghoda, Mumbai”." maxLength={60} />
      </Section>

      <Section
        id="contact-legal"
        title="Company"
        description="On invoices, the terms of sale, product pages and the footer’s legal line. A change applies to orders placed after you save: orders already placed keep the legal name, registered office and GSTIN they were invoiced with."
      >
        <SettingField name="legalName" label="Legal name" maxLength={120} wide />
        <SettingField name="registeredOffice" label="Registered office" maxLength={200} wide />
        <SettingField name="gstin" label="GSTIN" hint="15 characters, as on the GST registration certificate. The first two digits are the state’s code." maxLength={15} autoComplete="off" after={<GstState savedGstin={savedGstin} />} />
        <SettingField name="upiPayee" label="UPI ID payments go to" hint="Shown in the UPI QR code at payment, for example yourstore@icici." maxLength={110} after={<UpiNote />} />
      </Section>

      <Section id="contact-grievance" title="Grievance Officer" description="Named on product pages, the grievance redressal page, invoices and the footer, as the Consumer Protection (E-Commerce) Rules require.">
        <SettingField name="grievanceOfficer.name" label="Name" maxLength={80} />
        <SettingField name="grievanceOfficer.email" label="Email address" kind="email" maxLength={120} />
        <SettingField name="grievanceOfficer.phone" label="Telephone" kind="tel" hint="With +91." maxLength={20} />
      </Section>
    </SettingsForm>
  )
}

/** The call and WhatsApp links that follow the number, as it is typed. */
function PhoneLinks() {
  const phone = useFormValues()['clientServices.phone'] ?? ''
  const digits = phone.replace(/\D/g, '')
  if (digits.length !== 12 || !digits.startsWith('91')) return <LiveNote>The call and WhatsApp links follow this number.</LiveNote>
  return <LiveNote>“Call us” rings this number and “Chat on WhatsApp” opens a chat with it, so check that it takes WhatsApp messages.</LiveNote>
}

/** The state the GSTIN names, and when a change applies. */
function GstState({ savedGstin }: { savedGstin: string }) {
  const gstin = (useFormValues().gstin ?? '').trim().toUpperCase()
  const code = gstin.slice(0, 2)
  const state = STATES.find((s) => s.code === code)
  if (!/^\d{2}/.test(gstin)) return <LiveNote>The first two digits name the state the store is registered in.</LiveNote>
  if (!state) return <LiveNote tone="warning">{code} is not a state’s GST code. Please check the first two digits.</LiveNote>
  const changed = gstin !== savedGstin.toUpperCase()
  return (
    <LiveNote>
      Registered in {state.name} (code {code}): orders delivered in {state.name} are charged CGST and SGST, orders elsewhere IGST.
      {changed ? ' A new GSTIN applies to orders placed after you save; orders already placed keep the GSTIN and tax they were invoiced with.' : null}
    </LiveNote>
  )
}

function UpiNote() {
  return <LiveNote>Payments by QR code go to this ID from the next payment. Check it with a small payment before customers use it.</LiveNote>
}
