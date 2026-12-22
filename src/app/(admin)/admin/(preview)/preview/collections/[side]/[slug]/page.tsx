import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { CollectionView } from '@/app/(shop)/[side]/[category]/CollectionView'
import { drawableCollections } from '@/lib/site/drafts'
import { wordsOnShop } from '@/lib/site/facts'
import { scopeOf, withHidden } from '@/lib/sides'
import { requireStaff } from '@/server/admin/session'
import { readDocument } from '@/server/admin/site/documents'
import { viewedVersion } from '@/server/admin/site/viewed'
import type { CollectionsDocument } from '@/lib/site/content'
import { getCategory } from '@/server/catalog'
import { getCollection } from '@/server/listing'
import { readStoredSettings } from '@/server/site/stored'
import { PreviewFrame } from '@/ui/admin/PreviewFrame'
import { Skeleton } from '@/ui/Skeleton'

export const metadata: Metadata = { title: 'Preview' }

type Params = Promise<{ side: string; slug: string }>
type SearchParams = Promise<Record<string, string | string[] | undefined>>

/**
 * /admin/preview/collections/men/oxford-shirts: the real collection page (the shop's
 * CollectionView, with no filters chosen) with the draft of the collection words, facts filled in
 * from the settings now. A category hidden from the shop is drawn as customers will see it once it
 * is shown, its published products included (STITCHFORD.md §4.6). `?from=shared` returns to the
 * empty collections' editor, `?from=category` to the category in Catalogue, Categories;
 * `?version=` draws a kept version instead.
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
  const [document, stored] = await Promise.all([readDocument('collections'), readStoredSettings()])
  const scope = withHidden(scopeOf(stored.sides))
  const collection = await getCollection(side, slug, scope)
  if (!collection) notFound()
  const { from, version } = await searchParams
  const category = from === 'category' && collection.kind === 'category' ? await getCategory(collection.side, collection.slug, scope) : null
  const viewed = await viewedVersion<CollectionsDocument>('document', 'collections', version)
  const words = wordsOnShop(drawableCollections(viewed?.value ?? document.value), stored)
  const current = !document.info.hasDraft
  const name = collection.name
  return (
    <PreviewFrame
      what={current || viewed ? name : `the draft of ${name}`}
      current={current}
      version={viewed?.version}
      hidden={collection.hidden}
      backHref={
        from === 'shared' ? '/admin/site/collections/shared' : category ? `/admin/categories/${category.id}` : `/admin/site/collections/${collection.side}/${collection.slug}`
      }
      shopHref={collection.hidden ? null : collection.path}
    >
      <CollectionView collection={collection} words={words} settings={stored} searchParams={Promise.resolve({})} scope={scope} />
    </PreviewFrame>
  )
}
