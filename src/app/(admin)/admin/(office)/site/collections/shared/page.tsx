import type { Metadata } from 'next'
import { Suspense } from 'react'
import { draftLine, historyRows } from '@/lib/site/versions'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { loadCollectionsSharedEditor } from '@/server/admin/site/home-editors'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../../_shell/SiteScreen'
import { FirstCollectionLink } from '../FirstCollectionLink'
import { SharedEditor } from '../SharedEditor'

export const metadata: Metadata = { title: 'Filters and empty collections' }

const TITLE = 'Filters and empty collections'

/** /admin/site/collections/shared: what every collection shares: the filters it offers and what an empty one says. */
export default function SharedCollectionsScreen() {
  return (
    <>
      <SiteScreenHeader section="site-collections" title={TITLE} trail={[{ label: 'Collections', href: '/admin/site/collections' }, { label: TITLE }]} actions={<FirstCollectionLink />} />
      <Suspense fallback={<Skeleton lines={14} />}>
        <Editor />
      </Suspense>
    </>
  )
}

async function Editor() {
  const staff = await requireStaff('content.view', '/admin/site/collections/shared')
  const { document, history, context, collections, waiting } = await loadCollectionsSharedEditor()
  const canEdit = can(staff.role, 'content.edit')
  // Preview the draft in the first category shown on the shop.
  const example = collections.find((c) => !c.hidden && c.kind === 'category') ?? collections[0]
  return (
    <SharedEditor
      collections={collections}
      previewHref={`/admin/preview/collections/${example?.side ?? 'men'}/${example?.slug ?? 'new-in'}?from=shared`}
      value={document.value}
      version={document.info.version}
      state={draftLine(document.info)}
      hasDraft={document.info.hasDraft}
      scheduledAt={document.info.scheduledAt?.toISOString() ?? null}
      waiting={waiting}
      facts={context.facts}
          linkChoices={context.linkChoices}
          history={historyRows(history)}
          readOnly={canEdit ? null : 'You can view these settings. Only managers and owners can edit them.'}
          staffId={staff.id}
      canUpload={canEdit}
    />
  )
}
