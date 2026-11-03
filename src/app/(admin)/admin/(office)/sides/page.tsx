import type { Metadata } from 'next'
import { Suspense } from 'react'
import { HISTORY_START, historyLine, lastChangeLine, lastSideNote, offFacts, onFacts, stampLine, unisexNote } from '@/lib/admin-sides'
import { sideName } from '@/lib/sides'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { loadSidesScreen } from '@/server/admin/site/sides'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Skeleton } from '@/ui/Skeleton'
import { SidesPanel, type SideRow } from './SidesPanel'
import styles from './sides.module.css'

export const metadata: Metadata = { title: 'Women and Men' }

const PATH = '/admin/sides'

/**
 * Catalogue, Women and Men (/admin/sides; spec/SIDES.md §20): whether the shop sells women's
 * clothing, men's clothing or both. One row per side, on or off, with what it holds and what waits
 * for it; the owner turns a side off or on through a dialog that reads the numbers when it opens
 * and says what the change does; everyone else reads the page. The history lists every change with
 * its note.
 */
export default function SidesScreen() {
  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Catalogue', href: '/admin/products' }, { label: 'Women and Men' }]}
        title="Women and Men"
        description="Which sides of the shop customers see. Turning a side off takes its pages and products off the shop without deleting anything. Turning it on again brings everything back as it was."
      />
      <Suspense fallback={<Skeleton lines={10} />}>
        <SidesContent />
      </Suspense>
    </>
  )
}

async function SidesContent() {
  const staff = await requireStaff('content.view', PATH)
  const { scope, version, rows, unisex, history } = await loadSidesScreen()
  const canChange = can(staff.role, 'settings.edit')
  const sideRows: SideRow[] = rows.map((facts) => {
    const words = facts.open ? onFacts(facts, unisex) : offFacts(facts)
    const onlyOneOn = facts.open && scope.only === facts.side
    return {
      side: facts.side,
      name: sideName(facts.side),
      open: facts.open,
      line: words.line,
      muted: words.muted,
      // The only side on keeps no button: one side always stays on (§20.2).
      note: onlyOneOn ? lastSideNote(facts.side) : null,
      canTurn: canChange && !onlyOneOn,
    }
  })
  return (
    <>
      <p className={styles.changed}>
        {lastChangeLine(history[0] ?? null)}{' '}
        <a href="/" target="_blank" rel="noopener">
          View the shop<span className="visually-hidden"> (opens in a new tab)</span>
        </a>
      </p>
      {canChange ? null : <p className={styles.ownerOnly}>Only the owner can turn a side on or off.</p>}
      <SidesPanel rows={sideRows} version={version} />
      <p className={styles.foot}>{unisexNote(unisex)}</p>
      <section className={styles.history} aria-labelledby="sides-history">
        <h2 id="sides-history" className={styles.historyTitle}>
          History
        </h2>
        <ol className={styles.historyList}>
          {history.map((change, index) => {
            const words = historyLine(change)
            return (
              <li key={`${change.at.toISOString()}-${index}`} className={styles.historyRow}>
                <span className={styles.when}>{stampLine(change.at)}</span>
                <span>
                  {words.title}
                  {words.note ? <span className={styles.quote}>{words.note}</span> : null}
                </span>
              </li>
            )
          })}
          <li className={styles.historyRow}>
            <span className={styles.when}>{HISTORY_START.when}</span>
            <span>{HISTORY_START.what}</span>
          </li>
        </ol>
      </section>
    </>
  )
}
