import type { Metadata } from 'next'
import { Suspense } from 'react'
import { brandOf } from '@/lib/site/settings'
import { historyRows } from '@/lib/site/versions'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { documentHistory, readDocument } from '@/server/admin/site/documents'
import { getDyeBook } from '@/server/site/dye-book'
import { readStoredSettings } from '@/server/site/stored'
import { Notice } from '@/ui/Notice'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import { AppearanceEditor } from './AppearanceEditor'

export const metadata: Metadata = { title: 'Appearance' }

/**
 * /admin/settings/appearance: the shop's colours, house typeface and wordmark spacing
 * (`settings.appearance`). Owners change it and restore a version; managers and assistants see it.
 */
export default function AppearanceScreen() {
  return (
    <>
      <SiteScreenHeader section="settings-appearance" />
      <Suspense fallback={<Skeleton lines={20} />}>
        <Editor />
      </Suspense>
    </>
  )
}

async function Editor() {
  const staff = await requireStaff('content.view', '/admin/settings/appearance')
  const book = getDyeBook()
  if (!book) {
    return (
      <Notice tone="error" title="The default colours could not be loaded.">
        Appearance settings are unavailable until this is resolved. The shop continues to use its default colours.
      </Notice>
    )
  }
  const [document, history, settings] = await Promise.all([readDocument('settings.appearance'), documentHistory('settings.appearance'), readStoredSettings()])
  const canEdit = can(staff.role, 'settings.edit')
  return (
    <AppearanceEditor
      value={document.value}
      version={document.info.version}
      book={book}
      brand={brandOf(settings)}
      history={historyRows(history, document.info.version)}
      readOnly={canEdit ? null : 'You can view these settings. Only owners can change them.'}
    />
  )
}
