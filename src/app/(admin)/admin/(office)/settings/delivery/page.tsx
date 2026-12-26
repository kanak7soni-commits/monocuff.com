import type { Metadata } from 'next'
import { Suspense } from 'react'
import { sellerStateCode, sellerStateName } from '@/lib/site/settings'
import { deliveryToForm } from '@/lib/site/settings-forms'
import { readStoredSettings } from '@/server/site/stored'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import { loadSettingsScreen } from '../_form/load'
import { SectionLinks } from '../_form/SectionLinks'
import { DeliveryEditor } from './DeliveryEditor'

export const metadata: Metadata = { title: 'Delivery' }

const STATED = [
  'dispatchDays',
  'courierDays',
  'prepareDays',
  'dispatchCutoffHour',
  'standardDays.metro',
  'standardDays.sameState',
  'standardDays.rest',
  'standardDays.remote',
  'expressCities',
  'couriers',
  'deliveryCode',
]

const PARTS = [
  { href: '#delivery-days', label: 'Working days' },
  { href: '#delivery-standard', label: 'Delivery times' },
  { href: '#delivery-express', label: 'Express cities' },
  { href: '#delivery-remote', label: 'Remote areas' },
  { href: '#delivery-areas', label: 'PIN codes not served' },
  { href: '#delivery-pins', label: 'PIN codes added' },
  { href: '#delivery-couriers', label: 'Couriers' },
  { href: '#delivery-code', label: 'Delivery code' },
]

const RELATED = [
  { href: '/admin/settings/policies#policies-delivery', label: 'Delivery fees' },
  { href: '/admin/settings/policies#policies-returns', label: 'Returns' },
  { href: '/admin/settings/status', label: 'Shop status' },
]

/**
 * /admin/settings/delivery: working days and holidays, standard delivery times, express cities,
 * remote areas, PIN codes not served, added or corrected, the couriers and the delivery code. Owners and
 * managers change it; everyone in the office can see it. Saved, the PIN code check, checkout, tracking,
 * messages and the pages that state them follow at once.
 */
export default function DeliveryPage() {
  return (
    <>
      <SiteScreenHeader section="settings-delivery" />
      <SectionLinks parts={PARTS} related={RELATED} />
      <Suspense fallback={<Skeleton lines={16} />}>
        <Editor />
      </Suspense>
    </>
  )
}

async function Editor() {
  const [screen, settings] = await Promise.all([loadSettingsScreen('delivery', '/admin/settings/delivery', STATED), readStoredSettings()])
  return (
    <DeliveryEditor
      fields={deliveryToForm(screen.document.value)}
      version={screen.document.info.version}
      state={screen.state}
      history={screen.history}
      readOnly={screen.readOnly}
      stated={screen.stated}
      homeState={{ name: sellerStateName(settings.contact.gstin) ?? 'the home state', code: sellerStateCode(settings.contact.gstin) }}
      now={new Date().toISOString()}
    />
  )
}
