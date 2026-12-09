import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { collectionIntroduction, lookRowFor, showsFittingsTile } from '@/content/collections'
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
import { closedEntryLine, OFF_FOR_CUSTOMERS } from '@/lib/admin-sides'
import { getShopScope } from '@/server/site/sides'

export const metadata: Metadata = { title: 'Collections' }

const PATH = '/admin/site/collections'

/** "Overcoats and trench coats in wool and cotton…": the first words, for a list. */
function excerpt(text: string, length = 110): string {
  const plain = plainText(text)
  return plain.length <= length ? plain : `${plain.slice(0, length - 1).trimEnd()}…`
}

/**
 * /admin/site/collections: every collection of each side (its categories, New in and Sale) with
 * its introduction, its shop-the-look row and whether the fittings tile shows there, each opening
 * its editor; and the words every collection shares (the fittings tile, the empty-collection words).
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
  const [{ document, collections, waiting }, facts, scope] = await Promise.all([loadCollectionsOverview(), currentFacts(), getShopScope()])
  const words = document.value
  const named = waiting.map((key) => (key === 'shared' ? 'the fittings tile and empty collections' : (collections.find((c) => c.key === key)?.name ?? key)))
  return (
    <>
      <div className={styles.lead}>
        <p className={styles.note}>
          Open a collection to change the words beside its heading, its shop-the-look row and whether the fittings tile shows in it. Changes are kept as one draft for every collection: preview it, then
          publish.
        </p>
        {document.info.hasDraft ? (
          <Notice tone="info" title="A draft is waiting.">
            {draftLine(document.info)} It changes {named.length ? named.join(', ') : 'nothing on the shop yet'}. Open one of them to preview and publish.
          </Notice>
        ) : null}
      </div>

      {(['women', 'men'] as const).map((side) => (
        <AdminSection key={side} title={side === 'men' ? 'Men' : 'Women'} description={side === scope.closed ? `${OFF_FOR_CUSTOMERS}. ${closedEntryLine(side)}` : undefined}>
          <DataTable<OfficeCollection>
            caption={`${side === 'men' ? 'Men’s' : 'Women’s'} collections`}
            rows={collections.filter((c) => c.side === side)}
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
              { key: 'tile', header: 'Fittings tile', cell: (c) => (showsFittingsTile(c.kind, c.slug, c.side, words) ? 'Shown' : <span className={styles.muted}>Not shown</span>) },
              {
                key: 'state',
                header: 'Where it stands',
                cell: (c) =>
                  c.hidden ? <Chip tone="neutral">Category hidden</Chip> : waiting.includes(c.key) ? <Chip tone="attention">Draft waiting</Chip> : <Chip tone="positive">On the shop</Chip>,
              },
            ]}
          />
        </AdminSection>
      ))}

      <AdminSection
        title="Across every collection"
        description="The fittings tile that fills a short last row, and what a collection says when it has nothing in it."
        actions={<Link href={`${PATH}/shared`}>Change the fittings tile and empty collections</Link>}
      >
        <p>
          <strong>{withFacts(words.fittingsTile.title, facts)}</strong>. {withFacts(words.fittingsTile.text, facts)}
        </p>
        {waiting.includes('shared') ? <p className={styles.note}>Changes to these are waiting in the draft.</p> : null}
      </AdminSection>
    </>
  )
}
