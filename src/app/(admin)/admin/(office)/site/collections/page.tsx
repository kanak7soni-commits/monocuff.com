import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { collectionIntroduction, emptyWordsOf, lookRowFor } from '@/content/collections'
import { plainText } from '@/content/text'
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
import styles from '../home/editor.module.css'

export const metadata: Metadata = { title: 'Collections' }

const PATH = '/admin/site/collections'

/** "Oxford shirts in a soft basketweave cotton…": the first words, for a list. */
function excerpt(text: string, length = 110): string {
  const plain = plainText(text)
  return plain.length <= length ? plain : `${plain.slice(0, length - 1).trimEnd()}…`
}

/**
 * /admin/site/collections: every collection of the shop (its categories, New in and Sale) with
 * its introduction and its shop-the-look row, each opening its editor; and the words every
 * collection shares (what an empty collection says).
 * One document holds them all, so one draft: the list says which collections it changes.
 */
export default function CollectionsScreen() {
  return (
    <>
      <SiteScreenHeader section="site-collections" />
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
  const named = waiting.map((key) => (key === 'shared' ? 'the empty collections’ words' : (collections.find((c) => c.key === key)?.name ?? key)))
  const empty = emptyWordsOf(words)
  return (
    <>
      <div className={styles.lead}>
        <p className={styles.note}>
          Open a collection to change the words beside its heading and its shop-the-look row. Changes are kept as one draft for every collection: preview it, then
          publish.
        </p>
        {document.info.hasDraft ? (
          <Notice tone="info" title="A draft is waiting.">
            {draftLine(document.info)} It changes {named.length ? named.join(', ') : 'nothing on the shop yet'}. Open one of them to preview and publish.
          </Notice>
        ) : null}
      </div>

      {/* The shop sells men's shirts only, so its collections are the men's (/men/…). */}
      <AdminSection title="The shop’s collections">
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
              header: 'Beside the heading',
              width: '38%',
              cell: (c) => {
                const own = words.introductions[c.key]
                if (own) return <span className={styles.excerpt}>{excerpt(withFacts(own, facts))}</span>
                const fallback = collectionIntroduction(c.side, c.kind, c.slug, c.description, words)
                return <span className={styles.muted}>{fallback ? `The category’s description: ${excerpt(fallback, 80)}` : 'Nothing'}</span>
              },
            },
            {
              key: 'look',
              header: 'Shop the look',
              cell: (c) => {
                const row = lookRowFor(c.side, c.kind, c.slug, words)
                return row ? withFacts(row.title, facts) : <span className={styles.muted}>None</span>
              },
            },
            {
              key: 'state',
              header: 'Where it stands',
              cell: (c) =>
                c.hidden ? <Chip tone="neutral">Category hidden</Chip> : waiting.includes(c.key) ? <Chip tone="attention">Draft waiting</Chip> : <Chip tone="positive">On the shop</Chip>,
            },
          ]}
        />
      </AdminSection>

      <AdminSection
        title="Across every collection"
        description="What a collection says when it has nothing in it."
        actions={<Link href={`${PATH}/shared`}>Change the empty collections’ words</Link>}
      >
        <p>
          <strong>{withFacts(empty.title, facts)}</strong>. {withFacts(empty.newIn, facts)}
        </p>
        {waiting.includes('shared') ? <p className={styles.note}>Changes to these are waiting in the draft.</p> : null}
      </AdminSection>
    </>
  )
}
