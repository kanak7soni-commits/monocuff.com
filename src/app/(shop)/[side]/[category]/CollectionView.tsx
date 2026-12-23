import { Suspense } from 'react'
import { collectionIntroduction, collectionKey, lookRowFor, showsSoldOutLast, type CollectionWords } from '@/content/collections'
import { withOpenLinks } from '@/content/text'
import { itemCount, PAGE_SIZE } from '@/lib/listing'
import { breadcrumbRoot, scopeOf, type ShopScope } from '@/lib/sides'
import { leadsSomewhere } from '@/lib/site/links'
import type { SiteSettings } from '@/lib/site/settings'
import { breadcrumbJsonLd } from '@/lib/structured-data'
import { getListingItems, type Collection } from '@/server/listing'
import { openAddresses } from '@/server/open-addresses'
import { Breadcrumbs } from '@/ui/Breadcrumbs'
import { InlineText } from '@/ui/ContentPage/InlineText'
import { ReadMore } from '@/ui/ReadMore'
import { JsonLd } from '@/ui/JsonLd'
import { Typeset } from '@/ui/Typeset'
import { CollectionResults, EmptyCollection, LookRow, ResultsSkeleton, ViewCount, type RenderLook } from './CollectionParts'
import styles from './collection.module.css'

type SearchParams = Promise<Record<string, string | string[] | undefined>>

export interface CollectionViewProps {
  collection: Collection
  /** The collection words (Site, Collections), facts filled in: published, or the draft in the staff preview. */
  words: CollectionWords
  settings: Pick<SiteSettings, 'sides'>
  searchParams: SearchParams
  /** What counts as on the shop, when it is not the live scope: the staff preview of a hidden category (`withHidden`). */
  scope?: ShopScope
}

/**
 * A collection page's body, shared by the shop (/men/oxford-shirts) and the staff preview of the
 * collection words' draft (/admin/preview/collections/…): the breadcrumb, the heading, its count
 * and introduction, then the view the address asks for (filters, sort, "Load more"), which reads
 * searchParams and streams in behind a placeholder of the same shape, with the "shop the look" row
 * in its place among them.
 */
export async function CollectionView({ collection: found, words, settings, searchParams, scope: previewed }: CollectionViewProps) {
  const scope = previewed ?? scopeOf(settings.sides)
  const collection = { ...found, opensWith: words.sorts?.[collectionKey(found.side, found.slug)], soldOutLast: showsSoldOutLast(words) }
  const [items, open] = await Promise.all([getListingItems(collection.side, collection.kind, collection.slug, previewed), openAddresses()])
  const written = collectionIntroduction(collection.side, collection.slug, collection.description, words)
  // A link to a page not on the shop now reads as plain words, as in the pages themselves.
  const intro = written && withOpenLinks(written, { linkIsOpen: (href) => leadsSomewhere(href, open) })
  const look = lookRowFor(collection.side, collection.slug, words)
  const shownLook = look?.shown === false ? null : look
  const renderLook: RenderLook | null = shownLook ? (copy, eager) => <LookRow look={shownLook} side={collection.side} copy={copy} eager={eager} /> : null
  // "Home / Oxford shirts".
  const crumbs = [breadcrumbRoot(), { label: collection.name, href: collection.path }]

  return (
    <div className={`page-width ${styles.page}`}>
      <JsonLd data={breadcrumbJsonLd(crumbs)} />
      <Breadcrumbs items={crumbs} className={styles.breadcrumbs} />

      <header className={styles.header}>
        <div className={styles.heading}>
          <h1 className={styles.title}>
            <Typeset text={collection.name} />
          </h1>
          <p className={styles.count}>
            {items.length === 0 ? (
              itemCount(0)
            ) : (
              <Suspense fallback={itemCount(items.length)}>
                <ViewCount collection={collection} searchParams={searchParams} scope={previewed} />
              </Suspense>
            )}
          </p>
        </div>
        {/* Between sales there is nothing at sale prices to introduce; the empty state says so. */}
        {intro && !(collection.kind === 'sale' && items.length === 0) ? (
          <ReadMore className={styles.intro}>
            <InlineText text={intro} />
          </ReadMore>
        ) : null}
      </header>

      {items.length === 0 ? (
        <EmptyCollection collection={collection} words={words} scope={scope} />
      ) : (
        <Suspense fallback={<ResultsSkeleton count={Math.min(items.length, PAGE_SIZE)} renderLook={renderLook} lookAfter={shownLook?.after} more={items.length > PAGE_SIZE} />}>
          <CollectionResults collection={collection} searchParams={searchParams} renderLook={renderLook} lookAfter={shownLook?.after} words={words} scope={scope} />
        </Suspense>
      )}
    </div>
  )
}
