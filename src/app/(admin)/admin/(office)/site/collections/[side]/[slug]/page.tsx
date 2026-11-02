import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { draftLine, historyRows } from '@/lib/site/versions'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { loadCollectionEditor, officeCollections } from '@/server/admin/site/home-editors'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../../../_shell/SiteScreen'
import { CollectionEditor } from '../../CollectionEditor'
import { collectionLabel } from '../../labels'

export const metadata: Metadata = { title: 'Collection' }

type Params = Promise<{ side: string; slug: string }>

/**
 * /admin/site/collections/women/coats-jackets: one collection's words (its introduction, its
 * shop-the-look row and whether the fittings tile shows), read at request time inside Suspense.
 * Everyone in the office can read them; managers and owners change them.
 */
export default function CollectionScreen({ params }: { params: Params }) {
  return (
    <Suspense fallback={<Skeleton lines={14} />}>
      <Screen params={params} />
    </Suspense>
  )
}

async function Screen({ params }: { params: Params }) {
  const { side, slug } = await params
  const staff = await requireStaff('content.view', `/admin/site/collections/${encodeURIComponent(side)}/${encodeURIComponent(slug)}`)
  const [data, collections] = await Promise.all([loadCollectionEditor(side, slug), officeCollections()])
  if (!data) notFound()
  const canEdit = can(staff.role, 'content.edit')
  const label = collectionLabel(data.collection)
  return (
    <>
      <SiteScreenHeader section="site-collections" title={label} trail={[{ label: 'Collections', href: '/admin/site/collections' }, { label }]} shopHref={data.collection.hidden ? null : data.collection.path} />
      <CollectionEditor
        collection={data.collection}
        collections={collections}
        value={data.document.value}
        version={data.document.info.version}
        state={draftLine(data.document.info)}
        hasDraft={data.document.info.hasDraft}
        waiting={data.waiting}
        facts={data.context.facts}
        paths={data.context.paths}
        products={data.products}
        shownProducts={data.shownProducts}
        history={historyRows(data.history, data.document.info.version)}
        readOnly={canEdit ? null : 'You can see the collection words but not change them. Managers and owners can.'}
        canUpload={canEdit}
      />
    </>
  )
}
