import type { Metadata } from 'next'
import { Suspense } from 'react'
import { storeToForm } from '@/lib/site/settings-forms'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import { loadSettingsScreen } from '../_form/load'
import { StoreEditor } from './StoreEditor'

export const metadata: Metadata = { title: 'Store details' }

/**
 * /admin/settings/store: the store's name, wordmark, logo and icon, the office's name, the
 * description search engines show, the browser tab's words, the picture for shared links and the season. Everyone in the office can see it; only
 * owners change it. Saved, it is on every page of the shop at once.
 */
export default function StoreDetailsPage() {
  return (
    <>
      <SiteScreenHeader section="settings-store" />
      <Suspense fallback={<Skeleton lines={14} />}>
        <Editor />
      </Suspense>
    </>
  )
}

async function Editor() {
  const screen = await loadSettingsScreen('store', '/admin/settings/store', ['name', 'season'])
  return (
    <StoreEditor
      fields={storeToForm(screen.document.value)}
      version={screen.document.info.version}
      state={screen.state}
      history={screen.history}
      readOnly={screen.readOnly}
      stated={screen.stated}
      canUpload={screen.canUpload}
    />
  )
}
