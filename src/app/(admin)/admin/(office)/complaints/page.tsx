import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { istDateTimeValue } from '@/lib/admin-orders'
import { hrefWith, oneOf, pageParam, param, type SearchParamsRecord } from '@/lib/admin-query'
import { COMPLAINT_STATES, complaintDue, type ComplaintState } from '@/lib/complaints'
import { COMPLAINT_PAGE_SIZE, complaintCounts, listComplaints, type ComplaintRow } from '@/server/admin/complaints'
import { requireStaff } from '@/server/admin/session'
import { reaches } from '@/server/senders'
import { DataTable } from '@/ui/admin/DataTable'
import { FilterSearch, FilterSelect, FiltersBar } from '@/ui/admin/FiltersBar'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Pagination } from '@/ui/admin/Pagination'
import { QueueLinks } from '@/ui/admin/QueueLinks'
import { Stamp } from '@/ui/admin/Stamp'
import { Skeleton } from '@/ui/Skeleton'
import { ComplaintForm } from './ComplaintDialogs'
import styles from './complaints.module.css'
import { ComplaintChip } from './ComplaintChip'

export const metadata: Metadata = { title: 'Complaints' }

const PATH = '/admin/complaints'
const STATES = Object.keys(COMPLAINT_STATES) as ComplaintState[]

/**
 * /admin/complaints: complaints to the Grievance Officer, the longest waiting first, each with its
 * reference number and what is due when. Everyone in the office records and acknowledges them.
 */
export default function ComplaintsPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  return (
    <>
      <PageHeader
        title="Complaints"
        description={
          <>
            Complaints made to the Grievance Officer. The <Link href="/legal/grievance">Grievance redressal</Link> page promises an acknowledgement within 48 hours and an answer within one month.
          </>
        }
      />
      <Suspense fallback={<Skeleton lines={8} />}>
        <Complaints searchParams={searchParams} />
      </Suspense>
    </>
  )
}

async function Complaints({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  const params = await searchParams
  await requireStaff('complaints.view', hrefWith(PATH, params, {}))
  const q = param(params, 'q')
  const state = oneOf(params, 'status', STATES)
  const page = pageParam(params)
  const [{ rows, total }, counts] = await Promise.all([listComplaints({ q, state, page }), complaintCounts()])
  const now = new Date()
  const active = [q, state].filter(Boolean).length
  const queue = (s: 'acknowledge' | 'answer') => ({ label: COMPLAINT_STATES[s], href: hrefWith(PATH, {}, { status: s }), count: counts[s], current: state === s && active === 1 })

  return (
    <>
      <div className={styles.add}>
        <ComplaintForm now={istDateTimeValue(now)} texts={reaches('sms')} />
      </div>
      <QueueLinks label="Complaints by status" links={[queue('acknowledge'), queue('answer')]} />
      <FiltersBar action={PATH} label="Find complaints" active={active}>
        <FilterSearch name="q" label="Search" hint="Reference number, name, mobile number, email address or order number" defaultValue={q} />
        <FilterSelect name="status" label="Status" options={STATES.map((value) => ({ value, label: COMPLAINT_STATES[value] }))} defaultValue={state} />
      </FiltersBar>
      <DataTable<ComplaintRow>
        caption={active ? 'Complaints matching the filters' : 'Complaints'}
        rows={rows}
        rowKey={(c) => c.number}
        columns={[
          {
            key: 'number',
            header: 'Complaint',
            phone: 'title',
            cell: (c) => (
              <span className={styles.number}>
                <Link href={`${PATH}/${c.number}`} className="num">
                  {c.number}
                </Link>
                <span>{c.name}</span>
              </span>
            ),
          },
          { key: 'status', header: 'Status', phone: 'title', cell: (c) => <ComplaintChip complaint={c} now={now} /> },
          {
            key: 'due',
            header: 'Due',
            cell: (c) => {
              const due = complaintDue(c, now)
              return due ? <span className={due.late ? styles.late : undefined}>{due.text}</span> : <Stamp at={c.answeredAt!} now={now} />
            },
          },
          {
            key: 'order',
            header: 'Order',
            cell: (c) =>
              c.orderNumber ? (
                <Link href={`/admin/orders/${c.orderNumber}`} className="num">
                  {c.orderNumber}
                </Link>
              ) : (
                <span className={styles.muted}>None</span>
              ),
          },
          { key: 'received', header: 'Received', cell: (c) => <Stamp at={c.receivedAt} now={now} /> },
        ]}
        empty={
          active ? (
            <>
              No complaints match these filters. <Link href={PATH}>Show all complaints</Link>
            </>
          ) : (
            'No complaints recorded.'
          )
        }
      />
      <Pagination page={page} pageSize={COMPLAINT_PAGE_SIZE} total={total} path={PATH} params={params} noun={['complaint', 'complaints']} />
    </>
  )
}
