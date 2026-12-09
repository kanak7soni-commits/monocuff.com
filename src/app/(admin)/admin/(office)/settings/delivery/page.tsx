import type { Metadata } from 'next'
import { Suspense } from 'react'
import { sellerStateName } from '@/lib/site/settings'
import { deliveryToForm } from '@/lib/site/settings-forms'
import { readStoredSettings } from '@/server/site/stored'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import { loadSettingsScreen } from '../_form/load'
import { DeliveryEditor } from './DeliveryEditor'

export const metadata: Metadata = { title: 'Delivery' }

const STATED = ['expressPrefixes', 'expressCities', 'standardDays.metro', 'standardDays.sameState', 'standardDays.rest', 'standardDays.remote', 'remotePrefixes', 'carrier']

/**
 * /admin/settings/delivery: express PIN code prefixes and the cities they cover, standard delivery
 * times, remote areas and the courier. Owners change it; everyone in the office can see it. Saved,
 * the PIN code check, checkout and the pages that state the times follow at once.
 */
export default function DeliveryPage() {
  return (
    <>
      <SiteScreenHeader section="settings-delivery" />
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
      homeState={sellerStateName(settings.contact.gstin) ?? 'the home state'}
    />
  )
}
