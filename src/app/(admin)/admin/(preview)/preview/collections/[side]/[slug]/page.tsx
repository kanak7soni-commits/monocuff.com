import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { CollectionView } from '@/app/(shop)/[side]/[category]/CollectionView'
import { factValues, resolveFacts } from '@/lib/site/facts'
import { requireStaff } from '@/server/admin/session'
import { readDocument } from '@/server/admin/site/documents'
import { getCollection } from '@/server/listing'
import { readStoredSettings } from '@/server/site/stored'
import { PreviewFrame } from '@/ui/admin/PreviewFrame'
import { Skeleton } from '@/ui/Skeleton'

export const metadata: Metadata = { title: 'Preview' }

type Params = Promise<{ side: string; slug: string }>
type SearchParams = Promise<Record<string, string | string[] | undefined>>

/**
 * /admin/preview/collections/women/coats-jackets: the real collection page (the shop's
 * CollectionView, with no filters chosen) with the draft of the collection words, facts filled in
 * from the settings now. `?from=shared` returns to the fittings tile and empty collections' editor.
 */
export default function CollectionPreview({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  return (
    <Suspense fallback={<Skeleton lines={14} />}>
      <Preview params={params} searchParams={searchParams} />
    </Suspense>
  )
}

async function Preview({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const { side, slug } = await params
  await requireStaff('content.view', `/admin/preview/collections/${encodeURIComponent(side)}/${encodeURIComponent(slug)}`)
  const collection = await getCollection(side, slug)
  if (!collection) notFound()
  const fromShared = (await searchParams).from === 'shared'
  const [document, stored] = await Promise.all([readDocument('collections'), readStoredSettings()])
  const words = resolveFacts(document.value, factValues(stored))
  const current = !document.info.hasDraft
  const name = `${collection.name} (${collection.side === 'men' ? 'Men' : 'Women'})`
  return (
    <PreviewFrame
      what={current ? name : `${name} with the draft of the collection words`}
      current={current}
      backHref={fromShared ? '/admin/site/collections/shared' : `/admin/site/collections/${collection.side}/${collection.slug}`}
      shopHref={collection.path}
    >
      <CollectionView collection={collection} words={words} settings={stored} searchParams={Promise.resolve({})} />
    </PreviewFrame>
  )
}
