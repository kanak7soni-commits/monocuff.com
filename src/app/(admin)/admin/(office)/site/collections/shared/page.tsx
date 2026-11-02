import type { Metadata } from 'next'
import { Suspense } from 'react'
import { showsFittingsTile } from '@/content/collections'
import { draftLine, historyRows } from '@/lib/site/versions'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { loadCollectionsSharedEditor } from '@/server/admin/site/home-editors'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../../_shell/SiteScreen'
import { SharedEditor } from '../SharedEditor'

export const metadata: Metadata = { title: 'The fittings tile and empty collections' }

const TITLE = 'The fittings tile and empty collections'

/** /admin/site/collections/shared: the words every collection shares (the fittings tile, the empty-collection words). */
export default function SharedCollectionsScreen() {
  return (
    <>
      <SiteScreenHeader section="site-collections" title={TITLE} trail={[{ label: 'Collections', href: '/admin/site/collections' }, { label: TITLE }]} />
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
  // Preview the draft in the first collection that shows the tile.
  const example = collections.find((c) => !c.hidden && c.kind === 'category' && showsFittingsTile(c.kind, c.slug, c.side, document.value)) ?? collections[0]
  return (
    <SharedEditor
      collections={collections}
      previewHref={`/admin/preview/collections/${example?.side ?? 'women'}/${example?.slug ?? 'new-in'}?from=shared`}
      value={document.value}
      version={document.info.version}
      state={draftLine(document.info)}
      hasDraft={document.info.hasDraft}
      waiting={waiting}
      facts={context.facts}
      paths={context.paths}
      history={historyRows(history, document.info.version)}
      readOnly={canEdit ? null : 'You can see the collection words but not change them. Managers and owners can.'}
      canUpload={canEdit}
    />
  )
}
