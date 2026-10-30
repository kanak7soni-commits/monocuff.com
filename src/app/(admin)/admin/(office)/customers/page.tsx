import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { hrefWith, pageParam, param, sortParam, type SearchParamsRecord } from '@/lib/admin-query'
import { formatMobile } from '@/server/auth'
import { CUSTOMER_PAGE_SIZE, CUSTOMER_SORTS, listCustomers, type CustomerListRow } from '@/server/admin/customers'
import { requireStaff } from '@/server/admin/session'
import { DataTable } from '@/ui/admin/DataTable'
import { FilterSearch, FiltersBar } from '@/ui/admin/FiltersBar'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Pagination } from '@/ui/admin/Pagination'
import { Stamp } from '@/ui/admin/Stamp'
import { Price } from '@/ui/Price'
import { Skeleton } from '@/ui/Skeleton'
import styles from './customers.module.css'

export const metadata: Metadata = { title: 'Customers' }

const PATH = '/admin/customers'

/**
 * /admin/customers: everyone with an account, newest first, found by name, mobile number, email
 * address or one of their order numbers, with how many orders they placed and what they spent.
 * Read-only. Customers who checked out as guests are found on Orders (the empty search says so).
 */
export default function CustomersPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  return (
    <>
      <PageHeader title="Customers" description="Everyone with an account, newest first. Customers change their own details in their account." />
      <Suspense fallback={<Skeleton lines={10} />}>
        <CustomersList searchParams={searchParams} />
      </Suspense>
    </>
  )
}

async function CustomersList({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  const params = await searchParams
  await requireStaff('customers.view', hrefWith(PATH, params, {}))
  const q = param(params, 'q')
  const sort = sortParam(params, CUSTOMER_SORTS, { key: 'joined', dir: 'desc' })
  const page = pageParam(params)
  const { rows, total } = await listCustomers({ q, sort, page })
  const now = new Date()

  return (
    <>
      <FiltersBar action={PATH} label="Find customers" keep={{ sort: params.sort ? sort.key : undefined, dir: params.sort ? sort.dir : undefined }} active={q ? 1 : 0}>
        <FilterSearch name="q" label="Search" hint="Name, mobile number, email address or order number" defaultValue={q} />
      </FiltersBar>

      <DataTable<CustomerListRow>
        caption={q ? `Customers matching “${q}”` : 'Customers'}
        rows={rows}
        rowKey={(c) => c.id}
        sort={{ state: sort, path: PATH, params }}
        columns={[
          {
            key: 'name',
            header: 'Customer',
            sort: 'name',
            phone: 'title',
            cell: (c) => (
              <Link href={`${PATH}/${c.id}`} className={styles.name}>
                {c.name || <span className={styles.unnamed}>No name given</span>}
              </Link>
            ),
          },
          {
            key: 'contact',
            header: 'Contact',
            cell: (c) => (
              <span className={styles.contact}>
                {c.mobile ? <span className="num">{formatMobile(c.mobile)}</span> : null}
                {c.email ? <span className={styles.email}>{c.email}</span> : null}
                {!c.mobile && !c.email ? <span className={styles.muted}>None</span> : null}
              </span>
            ),
          },
          {
            key: 'orders',
            header: 'Orders',
            sort: 'orders',
            firstDir: 'desc',
            align: 'end',
            width: '6rem',
            cell: (c) => <span className="num">{c.orders.toLocaleString('en-IN')}</span>,
          },
          { key: 'spent', header: 'Spent', sort: 'spent', firstDir: 'desc', align: 'end', width: '8rem', cell: (c) => (c.spent ? <Price amount={c.spent} size="sm" /> : <span className={styles.muted}>None</span>) },
          {
            key: 'last',
            header: 'Last order',
            sort: 'last',
            firstDir: 'desc',
            cell: (c) => (c.lastOrderAt ? <Stamp at={c.lastOrderAt} now={now} /> : <span className={styles.muted}>None yet</span>),
          },
          { key: 'joined', header: 'Joined', sort: 'joined', firstDir: 'desc', phone: 'hide', cell: (c) => <Stamp at={c.joinedAt} now={now} /> },
        ]}
        empty={
          q ? (
            <>
              No account matches “{q}”. Customers who checked out as guests have no account:{' '}
              <Link href={hrefWith('/admin/orders', {}, { q })}>search orders for “{q}”</Link>.
            </>
          ) : (
            'No customers yet.'
          )
        }
      />
      <Pagination page={page} pageSize={CUSTOMER_PAGE_SIZE} total={total} path={PATH} params={params} noun={['customer', 'customers']} />
      {q && total > 0 ? (
        <p className={styles.guests}>
          Guests have no account. <Link href={hrefWith('/admin/orders', {}, { q })}>Search orders for “{q}”</Link> to find their orders too.
        </p>
      ) : null}
    </>
  )
}
