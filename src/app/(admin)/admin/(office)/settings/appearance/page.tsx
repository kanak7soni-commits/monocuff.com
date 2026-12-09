import type { Metadata } from 'next'
import { Suspense } from 'react'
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
      <Notice tone="error" title="The starting colours could not be read.">
        The appearance cannot be shown or changed until they can. The shop keeps its starting colours meanwhile.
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
      wordmark={settings.store.wordmark}
      history={historyRows(history, document.info.version)}
      readOnly={canEdit ? null : 'You can see the appearance but not change it. Only owners can.'}
    />
  )
}
