import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { countLabel, formatDay } from '@/lib/admin-format'
import { HISTORY_SECTIONS } from '@/lib/admin-history'
import { istDateValue } from '@/lib/admin-orders'
import { hrefWith, pageParam, type SearchParamsRecord } from '@/lib/admin-query'
import { keptFor } from '@/lib/retention'
import { HISTORY_PAGE_SIZE, historyPeople, listHistory, type HistoryEntry } from '@/server/admin/history'
import { requireStaff } from '@/server/admin/session'
import { AdminSection } from '@/ui/admin/AdminSection'
import { DownloadLink } from '@/ui/admin/DownloadLink'
import { FilterDate, FilterSelect, FiltersBar } from '@/ui/admin/FiltersBar'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Pagination } from '@/ui/admin/Pagination'
import { Timeline } from '@/ui/admin/Timeline'
import { Skeleton } from '@/ui/Skeleton'
import { historyFilter } from './filter'
import styles from './history.module.css'

export const metadata: Metadata = { title: 'History' }

const PATH = '/admin/history'

/**
 * /admin/history (owners): every change made in the office, with the sign-ins and downloads still kept
 * (src/lib/retention.ts), by day, filtered by person, section and dates, each leading to what it was made to.
 */
export default function HistoryPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  return (
    <>
      <PageHeader title="History" description={`Every change made in the office, newest first. Sign-ins and downloads are kept for ${keptFor('accessLog')}.`} />
      <Suspense fallback={<Skeleton lines={12} />}>
        <History searchParams={searchParams} />
      </Suspense>
    </>
  )
}

async function History({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  const params = await searchParams
  await requireStaff('history.view', hrefWith(PATH, params, {}))
  const filter = historyFilter(params)
  const page = pageParam(params)
  const [{ entries, total }, people] = await Promise.all([listHistory({ ...filter, page }), historyPeople()])
  const now = new Date()
  const active = Object.values(filter).filter(Boolean).length
  const days = new Map<string, HistoryEntry[]>()
  for (const e of entries) days.set(istDateValue(e.createdAt), [...(days.get(istDateValue(e.createdAt)) ?? []), e])

  return (
    <>
      <FiltersBar action={PATH} label="Filter history" active={active}>
        <FilterSelect name="person" label="Staff member" allLabel="Everyone" options={people.map((p) => ({ value: p.id, label: p.name }))} defaultValue={filter.person} />
        <FilterSelect name="section" label="Section" options={HISTORY_SECTIONS} defaultValue={filter.section} />
        <FilterDate name="from" label="From" defaultValue={filter.from} />
        <FilterDate name="to" label="Until" defaultValue={filter.to} />
      </FiltersBar>
      {total ? (
        <p className={styles.download}>
          <DownloadLink href={hrefWith(`${PATH}/export`, params, { page: undefined })} label={`Download ${active ? 'filtered history' : 'history'} as a spreadsheet`} note={`${countLabel(total, 'entry', 'entries')}. A file holds the latest 10,000.`} />
        </p>
      ) : (
        <p>
          No entries match these filters. <Link href={PATH}>Show all history</Link>
        </p>
      )}
      {[...days].map(([day, list], index) => (
        <AdminSection key={day} title={formatDay(list[0]!.createdAt, now)} startsList={index === 0}>
          <Timeline now={now} entries={list.map((e) => ({ id: e.id, at: e.createdAt, by: e.staff.name, title: <Title entry={e} />, detail: e.line }))} />
        </AdminSection>
      ))}
      <Pagination page={page} pageSize={HISTORY_PAGE_SIZE} total={total} path={PATH} params={params} noun={['entry', 'entries']} />
    </>
  )
}

function Title({ entry: { label, subject } }: { entry: HistoryEntry }) {
  if (!subject) return label
  return (
    <>
      {label}: {subject.href ? <Link href={subject.href} prefetch={false}>{subject.name}</Link> : subject.name}
    </>
  )
}
