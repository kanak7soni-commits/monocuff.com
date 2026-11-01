import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { itemCount, PAGE_SIZE } from '@/lib/listing'
import { pageMetadata } from '@/lib/metadata'
import { breadcrumbJsonLd } from '@/lib/structured-data'
import { collectionTitle, getCollection, getCollectionParams, getListingItems } from '@/server/listing'
import { getFacts, getSettings } from '@/server/site'
import { Breadcrumbs } from '@/ui/Breadcrumbs'
import { JsonLd } from '@/ui/JsonLd'
import { collectionDescription, collectionIntroduction, collectionWordsWith, lookRowFor } from '@/content/collections'
import { CollectionResults, EmptyCollection, LookRow, ResultsSkeleton, ViewCount, type RenderLook } from './CollectionParts'
import styles from './collection.module.css'

/*
 * A collection: /women/coats-jackets, /men/knitwear, /women/new-in, /men/sale.
 *
 * The static shell holds the breadcrumb, the heading and introduction, and the "shop the look"
 * row; the view the address asks for (filters, sort, "Load more") reads searchParams and streams
 * in behind a placeholder of the same shape. An unknown side or category is answered with a 404
 * before anything streams (see src/proxy.ts for the first request to an address that was not
 * prerendered).
 */

/**
 * The side and category are checked before anything streams, so that an unknown address answers
 * with a real 404 status. That read of params blocks a navigation by design, so instant validation
 * is off; every real collection is prerendered, so navigations to them use the static shell.
 */
export const instant = false

export function generateStaticParams() {
  return getCollectionParams()
}

type Params = Promise<{ side: string; category: string }>
type SearchParams = Promise<Record<string, string | string[] | undefined>>

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { side, category } = await params
  const collection = await getCollection(side, category)
  if (!collection) return {}
  const [items, facts, settings] = await Promise.all([getListingItems(collection.side, collection.kind, collection.slug), getFacts(), getSettings()])
  const title = collectionTitle(collection)
  const intro = collectionIntroduction(collection.side, collection.kind, collection.slug, collection.description, collectionWordsWith(facts))
  return pageMetadata({
    siteName: settings.store.name,
    title,
    description: collectionDescription(intro, title, settings.store.name),
    path: collection.path,
    // An empty collection has nothing to offer a search engine yet.
    noIndex: items.length === 0,
  })
}

export default async function CollectionPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  // Checked before anything streams, so an unknown category (/women/kids) answers with a 404 status.
  const { side, category } = await params
  const collection = await getCollection(side, category)
  if (!collection) notFound()

  // The words follow the live facts (the season, the return and alteration windows); the words
  // themselves move to the collections document with the collections assignment.
  const [items, facts] = await Promise.all([getListingItems(collection.side, collection.kind, collection.slug), getFacts()])
  const words = collectionWordsWith(facts)
  const intro = collectionIntroduction(collection.side, collection.kind, collection.slug, collection.description, words)
  const look = lookRowFor(collection.side, collection.kind, collection.slug, words)
  const renderLook: RenderLook | null = look
    ? (copy) => <LookRow look={look} side={collection.side} copy={copy} />
    : null
  const crumbs = [
    { label: collection.side === 'men' ? 'Men' : 'Women', href: `/${collection.side}` },
    { label: collection.name, href: collection.path },
  ]

  return (
    <div className={`page-width ${styles.page}`}>
      <JsonLd data={breadcrumbJsonLd(crumbs)} />
      <Breadcrumbs items={crumbs} className={styles.breadcrumbs} />

      <header className={styles.header}>
        <div className={styles.heading}>
          <h1 className={styles.title}>{collection.name}</h1>
          <p className={styles.count}>
            {items.length === 0 ? (
              itemCount(0)
            ) : (
              <Suspense fallback={itemCount(items.length)}>
                <ViewCount collection={collection} searchParams={searchParams} />
              </Suspense>
            )}
          </p>
        </div>
        {/* Between sales there is nothing at sale prices to introduce; the empty state says so. */}
        {intro && !(collection.kind === 'sale' && items.length === 0) ? <p className={styles.intro}>{intro}</p> : null}
      </header>

      {items.length === 0 ? (
        <EmptyCollection collection={collection} />
      ) : (
        <Suspense fallback={<ResultsSkeleton count={Math.min(items.length, PAGE_SIZE)} renderLook={renderLook} more={items.length > PAGE_SIZE} />}>
          <CollectionResults collection={collection} searchParams={searchParams} renderLook={renderLook} />
        </Suspense>
      )}
    </div>
  )
}
