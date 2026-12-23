import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { collectionDescription, collectionIntroduction, collectionKey, collectionTitle } from '@/content/collections'
import { plainText } from '@/content/text'
import { editorialImage } from '@/lib/images'
import { pageMetadata } from '@/lib/metadata'
import { getCollection, getCollectionParams, getListingItems } from '@/server/listing'
import { getDocument, getSettings } from '@/server/site'
import { getShopScope } from '@/server/site/sides'
import { CollectionView } from './CollectionView'

/*
 * A collection: /men/oxford-shirts, /men/linen-shirts, /men/new-in, /men/sale.
 *
 * The static shell holds the breadcrumb, the heading and introduction, and the "shop the look"
 * row; the view the address asks for (filters, sort, "Load more") reads searchParams and streams
 * in behind a placeholder of the same shape. The words (introduction, look row, empty
 * collection) are the published collection words (Site, Collections), read cached with
 * their facts filled in, together with the address (see below). An unknown side or category is
 * answered with a 404 before anything streams (see src/proxy.ts for the first request to an address
 * that was not prerendered).
 */

/**
 * The side and category are checked before anything streams, so that an unknown address answers
 * with a real 404 status. That read of params blocks a navigation by design, so instant validation
 * is off; every real collection is prerendered, so navigations to them use the static shell.
 */
export const instant = false

export function generateStaticParams() {
  // Both sides' collections whatever the sides open (SIDES.md §2.5, §18.3).
  return getCollectionParams({ everySide: true })
}

type Params = Promise<{ side: string; category: string }>
type SearchParams = Promise<Record<string, string | string[] | undefined>>

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { side, category } = await params
  const collection = await getCollection(side, category)
  if (!collection) return {}
  const [items, words, settings] = await Promise.all([getListingItems(collection.side, collection.kind, collection.slug), getDocument('collections'), getSettings()])
  const key = collectionKey(collection.side, collection.slug)
  // The owner's words for search engines, else the automatic ones.
  const own = words.search?.[key]
  const picture = words.pictures?.[key]
  const automatic = collectionTitle(collection)
  const intro = collectionIntroduction(collection.side, collection.slug, collection.description, words)
  return pageMetadata({
    store: settings.store,
    title: own?.title ?? automatic,
    description: own?.description ?? collectionDescription(intro ? plainText(intro) : null, automatic, settings.store.name),
    path: collection.path,
    image: picture && { ...editorialImage(picture), alt: picture.alt },
    // An empty collection has nothing to offer a search engine yet.
    noIndex: items.length === 0,
  })
}

export default async function CollectionPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  // The words are read with the address, not after it: Next.js keeps one shell for every collection
  // of a side (/women/[category]) and serves it to the first visit after a change, so that shell must
  // carry the words' tag too, or it would answer with the words of before (src/server/site/README.md,
  // "Publishing shows at once").
  const [{ side, category }, words, settings] = await Promise.all([params, getDocument('collections'), getSettings(), getShopScope()])
  // Checked before anything streams, so an unknown category (/women/kids) answers with a 404 status.
  const collection = await getCollection(side, category)
  if (!collection) notFound()
  return <CollectionView collection={collection} words={words} settings={settings} searchParams={searchParams} />
}
