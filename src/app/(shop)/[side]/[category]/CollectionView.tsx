import { Suspense } from 'react'
import { collectionIntroduction, lookRowFor, type CollectionWords } from '@/content/collections'
import { itemCount, PAGE_SIZE } from '@/lib/listing'
import { breadcrumbRoot, scopeOf } from '@/lib/sides'
import type { SiteSettings } from '@/lib/site/settings'
import { breadcrumbJsonLd } from '@/lib/structured-data'
import { getListingItems, type Collection } from '@/server/listing'
import { Breadcrumbs } from '@/ui/Breadcrumbs'
import { InlineText } from '@/ui/ContentPage/Blocks'
import { JsonLd } from '@/ui/JsonLd'
import { CollectionResults, EmptyCollection, LookRow, ResultsSkeleton, ViewCount, type RenderLook } from './CollectionParts'
import styles from './collection.module.css'

type SearchParams = Promise<Record<string, string | string[] | undefined>>

export interface CollectionViewProps {
  collection: Collection
  /** The collection words (Site, Collections), facts filled in: published, or the draft in the staff preview. */
  words: CollectionWords
  settings: Pick<SiteSettings, 'sides'>
  searchParams: SearchParams
}

/**
 * A collection page's body, shared by the shop (/women/coats-jackets) and the staff preview of the
 * collection words' draft (/admin/preview/collections/…): the breadcrumb, the heading, its count
 * and introduction, then the view the address asks for (filters, sort, "Load more"), which reads
 * searchParams and streams in behind a placeholder of the same shape, with the "shop the look" row
 * after the first full row and the fittings tile in a short last row.
 */
export async function CollectionView({ collection, words, settings, searchParams }: CollectionViewProps) {
  const scope = scopeOf(settings.sides)
  const items = await getListingItems(collection.side, collection.kind, collection.slug)
  const intro = collectionIntroduction(collection.side, collection.kind, collection.slug, collection.description, words)
  const look = lookRowFor(collection.side, collection.kind, collection.slug, words)
  const renderLook: RenderLook | null = look ? (copy) => <LookRow look={look} side={collection.side} copy={copy} /> : null
  // "Home / Coats & jackets" with one side open (spec/SIDES.md §6); "Women / Coats & jackets" with both.
  const crumbs = [breadcrumbRoot(collection.side, scope), { label: collection.name, href: collection.path }]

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
        {intro && !(collection.kind === 'sale' && items.length === 0) ? (
          <p className={styles.intro}>
            <InlineText text={intro} />
          </p>
        ) : null}
      </header>

      {items.length === 0 ? (
        <EmptyCollection collection={collection} words={words} scope={scope} />
      ) : (
        <Suspense fallback={<ResultsSkeleton count={Math.min(items.length, PAGE_SIZE)} renderLook={renderLook} more={items.length > PAGE_SIZE} />}>
          <CollectionResults collection={collection} searchParams={searchParams} renderLook={renderLook} words={words} scope={scope} />
        </Suspense>
      )}
    </div>
  )
}
