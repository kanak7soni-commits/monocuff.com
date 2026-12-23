import type { Metadata } from 'next'
import { Suspense } from 'react'
import { contactToForm } from '@/lib/site/settings-forms'
import { sampleContactValues } from '@/server/admin/before-opening'
import { isTestPayments } from '@/server/env'
import { invoiceCounter } from '@/server/invoices'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import { loadSettingsScreen } from '../_form/load'
import { ContactEditor } from './ContactEditor'
import { InvoiceNumbers } from './InvoiceNumbers'

export const metadata: Metadata = { title: 'Contact and legal' }

/** Every value whose words the site states (through facts), for "Pages that use this value". */
const STATED = [
  'clientServices.phone',
  'clientServices.email',
  'clientServices.hours',
  'whatsapp.phone',
  'legalName',
  'registeredOffice',
  'parcels.address',
  'parcels.phone',
  'gstin',
  'cin',
  'maker.name',
  'clothingGst.limit',
  'clothingGst.lowRate',
  'clothingGst.highRate',
  'clothingGst.from',
  'grievanceOfficer.name',
  'grievanceOfficer.email',
  'grievanceOfficer.phone',
]

/**
 * /admin/settings/contact: customer care's telephone, email and hours, WhatsApp (offered or not, and its
 * number), the company's legal name, registered office, CIN and GSTIN (the GST state follows it, for new orders), the UPI ID
 * payments go to, the address for parcels and returns, the manufacturer when it is another company, the GST invoice (its prefix and next number,
 * its PAN, signatory and note), GST on clothing, and the Grievance Officer. A detail the shop was set up with is marked Sample. Owners change it;
 * everyone in the office can see it.
 */
export default function ContactPage() {
  return (
    <>
      <SiteScreenHeader section="settings-contact" />
      <Suspense fallback={<Skeleton lines={18} />}>
        <Editor />
      </Suspense>
    </>
  )
}

async function Editor() {
  const screen = await loadSettingsScreen('contact', '/admin/settings/contact', STATED)
  const [counter, samples] = await Promise.all([invoiceCounter(), sampleContactValues()])
  return (
    <>
      <ContactEditor
        fields={contactToForm(screen.document.value)}
        version={screen.document.info.version}
        state={screen.state}
        history={screen.history}
        readOnly={screen.readOnly}
        stated={screen.stated}
        samples={samples}
        testMode={isTestPayments}
        savedGstin={screen.document.published.gstin}
        counter={counter}
      />
      <InvoiceNumbers prefix={screen.document.published.invoice.prefix} counter={counter} canEdit={!screen.readOnly} />
    </>
  )
}
