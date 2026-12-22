import type { Metadata } from 'next'
import { Suspense } from 'react'
import { statusToForm } from '@/lib/site/settings-forms'
import { statusAt } from '@/lib/site/shop-status'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import { loadSettingsScreen } from '../_form/load'
import { StatusEditor } from './StatusEditor'

export const metadata: Metadata = { title: 'Shop status' }

/**
 * /admin/settings/status: whether the shop is open, not taking orders or closed, the message
 * customers read, and when it closes and opens by itself (src/lib/site/shop-status.ts). Owners and managers
 * change it; everyone in the office can see it. Saved, it takes effect at once for everyone.
 */
export default function ShopStatusPage() {
  return (
    <>
      <SiteScreenHeader section="settings-status" />
      <Suspense fallback={<Skeleton lines={10} />}>
        <Editor />
      </Suspense>
    </>
  )
}

async function Editor() {
  const { document, state, history, readOnly } = await loadSettingsScreen('status', '/admin/settings/status')
  // A shop that has opened by itself shows as open, and one that has closed by itself as closed from now; a closing
  // still to come as it is planned. A time that has passed is left out, so it is not offered for the next closing.
  const { planned, ...now } = statusAt(document.value, new Date())
  const status = planned ? { ...now, mode: planned } : { ...now, startsAt: null, opensAt: now.mode === 'open' ? null : now.opensAt }
  return <StatusEditor fields={statusToForm(status)} version={document.info.version} state={state} history={history} readOnly={readOnly} />
}
