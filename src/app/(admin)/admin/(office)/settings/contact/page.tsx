import type { Metadata } from 'next'
import { Suspense } from 'react'
import { contactToForm } from '@/lib/site/settings-forms'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import { loadSettingsScreen } from '../_form/load'
import { ContactEditor } from './ContactEditor'

export const metadata: Metadata = { title: 'Contact and legal' }

/** Every value whose words the site states (through facts), for "Pages that state this". */
const STATED = [
  'clientServices.phone',
  'clientServices.email',
  'clientServices.hours',
  'atelier.name',
  'atelier.city',
  'atelier.address',
  'atelier.shortAddress',
  'atelier.area',
  'legalName',
  'registeredOffice',
  'gstin',
  'grievanceOfficer.name',
  'grievanceOfficer.email',
  'grievanceOfficer.phone',
]

/**
 * /admin/settings/contact: client services' telephone, email and hours, the atelier, the company's
 * legal name, registered office and GSTIN (the GST state follows it, for new orders), the UPI ID
 * payments go to, and the Grievance Officer. Owners change it; everyone in the office can see it.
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
  return (
    <ContactEditor
      fields={contactToForm(screen.document.value)}
      version={screen.document.info.version}
      state={screen.state}
      history={screen.history}
      readOnly={screen.readOnly}
      stated={screen.stated}
      savedGstin={screen.document.published.gstin}
    />
  )
}
