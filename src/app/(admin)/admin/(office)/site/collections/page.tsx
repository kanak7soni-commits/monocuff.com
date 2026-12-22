import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { collectionIntroduction, emptyWordsOf, lookRowFor, showsSoldOutLast } from '@/content/collections'
import { plainText } from '@/content/text'
import { FILTER_KEYS } from '@/lib/listing'
import { withFacts } from '@/lib/site/facts'
import { draftLine } from '@/lib/site/versions'
import { requireStaff } from '@/server/admin/session'
import { currentFacts } from '@/server/admin/site/engine'
import { loadCollectionsOverview, type OfficeCollection } from '@/server/admin/site/home-editors'
import { AdminSection } from '@/ui/admin/AdminSection'
import { DataTable } from '@/ui/admin/DataTable'
import { Chip } from '@/ui/admin/StatusChip'
import { Notice } from '@/ui/Notice'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import { FirstCollectionLink } from './FirstCollectionLink'
import { FILTER_NAMES } from './labels'
import styles from '../home/editor.module.css'

export const metadata: Metadata = { title: 'Collections' }

const PATH = '/admin/site/collections'

/** "Oxford shirts in a soft basketweave cotton…": the first words, for a list. */
function excerpt(text: string, length = 110): string {
  const plain = plainText(text)
  return plain.length <= length ? plain : `${plain.slice(0, length - 1).trimEnd()}…`
}

/**
 * /admin/site/collections: every collection of the shop (its categories, New in, Sale and All products) with
 * its introduction and its Shop the look section, each opening its editor; and what every
 * collection shares (its filters, where sold-out items stand, what an empty one says).
 * One document holds them all, so one draft: the list says which collections it changes.
 */
export default function CollectionsScreen() {
  return (
    <>
      <SiteScreenHeader section="site-collections" actions={<FirstCollectionLink />} />
      <Suspense fallback={<Skeleton lines={14} />}>
        <Collections />
      </Suspense>
    </>
  )
}

async function Collections() {
  await requireStaff('content.view', PATH)
  const [{ document, collections, waiting }, facts] = await Promise.all([loadCollectionsOverview(), currentFacts()])
  const words = document.value
  const named = waiting.map((key) => (key === 'shared' ? 'Filters and empty collections' : (collections.find((c) => c.key === key)?.name ?? key)))
  const empty = emptyWordsOf(words)
  const offered = FILTER_KEYS.filter((key) => !words.filtersLeftOut?.includes(key))
  return (
    <>
      <div className={styles.lead}>
        <p className={styles.note}>
          Open a collection to edit its introduction, picture, default sort order, search results and Shop the look section. All collections share one draft, so publishing one publishes them all.
        </p>
        {document.info.hasDraft ? (
          <Notice tone="info" title={document.info.scheduledAt ? 'Scheduled changes' : 'Unpublished changes'}>
            {draftLine(document.info)} {named.length ? `Changed: ${named.join(', ')}.` : 'The draft matches the published version.'} Open a collection to preview and publish.
          </Notice>
        ) : null}
      </div>

      {/* The shop sells men's clothing only, so its collections are the men's (/men/…). */}
      <AdminSection title="All collections">
        <DataTable<OfficeCollection>
          caption="Collections"
          rows={collections.filter((c) => c.side === 'men')}
          rowKey={(c) => c.key}
          isMuted={(c) => c.hidden}
          columns={[
            {
              key: 'name',
              header: 'Collection',
              width: '24%',
              phone: 'title',
              cell: (c) => (
                <span className={styles.group}>
                  <Link href={`${PATH}/${c.side}/${c.slug}`} className={styles.rowTitle}>
                    {c.name}
                  </Link>
                  <span className={styles.address}>{c.path}</span>
                </span>
              ),
            },
            {
              key: 'intro',
              header: 'Introduction',
              width: '38%',
              cell: (c) => {
                const own = words.introductions[c.key]
                if (own) return <span className={styles.excerpt}>{excerpt(withFacts(own, facts))}</span>
                const fallback = collectionIntroduction(c.side, c.slug, c.description, words)
                return <span className={styles.muted}>{fallback ? `Category description: ${excerpt(fallback, 80)}` : 'None'}</span>
              },
            },
            {
              key: 'look',
              header: 'Shop the look',
              cell: (c) => {
                const row = lookRowFor(c.side, c.slug, words)
                return row ? `${withFacts(row.title, facts)}${row.shown === false ? ' (hidden)' : ''}` : <span className={styles.muted}>None</span>
              },
            },
            {
              key: 'state',
              header: 'Status',
              cell: (c) =>
                c.hidden ? <Chip tone="neutral">Hidden</Chip> : waiting.includes(c.key) ? <Chip tone="attention">{document.info.scheduledAt ? 'Scheduled' : 'Unpublished changes'}</Chip> : <Chip tone="positive">Published</Chip>,
            },
          ]}
        />
      </AdminSection>

      <AdminSection
        title="Filters and empty collections"
        description="The filters every collection offers, the place of sold-out items, and the message shown when a collection has no products."
        actions={<Link href={`${PATH}/shared`}>Edit</Link>}
      >
        <p>Filters: {offered.length ? offered.map((key) => FILTER_NAMES[key]).join(', ') : 'none'}.</p>
        <p>{showsSoldOutLast(words) ? 'Sold-out items are shown last.' : 'Sold-out items keep their place.'}</p>
        <p>
          <strong>{withFacts(empty.title, facts)}</strong>. {withFacts(empty.newIn, facts)}
        </p>
        {waiting.includes('shared') ? <p className={styles.note}>These settings have unpublished changes.</p> : null}
      </AdminSection>
    </>
  )
}
