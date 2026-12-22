import type { Metadata } from 'next'
import { Suspense } from 'react'
import { siteUrl } from '@/lib/metadata'
import { storeToForm } from '@/lib/site/settings-forms'
import { editorContext } from '@/server/admin/site/editor'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import { loadSettingsScreen } from '../_form/load'
import { StoreEditor } from './StoreEditor'

export const metadata: Metadata = { title: 'Store details' }

/**
 * /admin/settings/store: the store's name, wordmark, logo and icon, the office's name, the home
 * page's title and description in search results, the picture for shared links, the codes for
 * Google and Meta and the season. Everyone in the office can see it; only owners change it. Saved, it is on every page of the shop at once.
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
  const [screen, { facts }] = await Promise.all([loadSettingsScreen('store', '/admin/settings/store', ['name', 'season']), editorContext()])
  return (
    <StoreEditor
      fields={storeToForm(screen.document.value)}
      version={screen.document.info.version}
      state={screen.state}
      history={screen.history}
      readOnly={screen.readOnly}
      stated={screen.stated}
      canUpload={screen.canUpload}
      facts={facts}
      address={siteUrl().replace(/^https?:\/\//, '')}
    />
  )
}
