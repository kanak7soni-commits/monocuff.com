import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { CUSTOMER_KINDS, LAST_ORDERS, NEWSLETTER_CHOICES, ORDER_COUNTS, SPENT_FROM } from '@/lib/admin-customers'
import { countLabel } from '@/lib/admin-format'
import { hrefWith, pageParam, sortParam, type SearchParamsRecord } from '@/lib/admin-query'
import { formatINR, rupees } from '@/lib/money'
import { formatMobile } from '@/server/auth'
import { CUSTOMER_PAGE_SIZE, CUSTOMER_SORTS, listCustomers, type CustomerListRow } from '@/server/admin/customers'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { countUnusedAccounts } from '@/server/unused-accounts'
import { Count } from '@/ui/admin/Count'
import { DataTable } from '@/ui/admin/DataTable'
import { DownloadLink } from '@/ui/admin/DownloadLink'
import { FilterSearch, FilterSelect, FiltersBar } from '@/ui/admin/FiltersBar'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Pagination } from '@/ui/admin/Pagination'
import { Stamp } from '@/ui/admin/Stamp'
import { Chip } from '@/ui/admin/StatusChip'
import { Notice } from '@/ui/Notice'
import { Price } from '@/ui/Price'
import { Skeleton } from '@/ui/Skeleton'
import styles from './customers.module.css'
import { customerFilter } from './filter'

export const metadata: Metadata = { title: 'Customers' }

const PATH = '/admin/customers'

/**
 * /admin/customers: everyone with an account and everyone who ordered as a guest, newest first,
 * found by name, mobile number, email address or one of their order numbers, and by what they
 * ordered and agreed to. Managers and owners also see, filter and sort by what each spent
 * (figures.view), and can download the list shown.
 */
export default function CustomersPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  return (
    <>
      <PageHeader title="Customers" description="Customers with an account and guests who have ordered, newest first." />
      <Suspense fallback={<Skeleton lines={10} />}>
        <CustomersList searchParams={searchParams} />
      </Suspense>
    </>
  )
}

async function CustomersList({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  const params = await searchParams
  const staff = await requireStaff('customers.view', hrefWith(PATH, params, {}))
  const seesSpent = can(staff.role, 'figures.view')
  const filter = customerFilter(params, staff.role)
  const sort = sortParam(params, seesSpent ? CUSTOMER_SORTS : CUSTOMER_SORTS.filter((key) => key !== 'spent'), { key: 'joined', dir: 'desc' })
  const page = pageParam(params)
  const [{ rows, total }, unused] = await Promise.all([listCustomers({ ...filter, sort, page }), countUnusedAccounts()])
  const now = new Date()
  const active = Object.values(filter).filter(Boolean).length

  return (
    <>
      <FiltersBar action={PATH} label="Find customers" keep={{ sort: params.sort ? sort.key : undefined, dir: params.sort ? sort.dir : undefined }} active={active}>
        <FilterSearch name="q" label="Search" hint="Name, mobile number, email address or order number" defaultValue={filter.q} />
        <FilterSelect name="kind" label="Customer" options={CUSTOMER_KINDS} defaultValue={filter.kind} />
        <FilterSelect name="orders" label="Orders" allLabel="Any number" options={ORDER_COUNTS} defaultValue={filter.orders} />
        {seesSpent ? <FilterSelect name="spent" label="Amount spent" allLabel="Any amount" options={SPENT_FROM.map((value) => ({ value, label: `${formatINR(rupees(Number(value)))} or more` }))} defaultValue={filter.spent} /> : null}
        <FilterSelect name="last" label="Last order" allLabel="Any time" options={LAST_ORDERS} defaultValue={filter.last} />
        <FilterSelect name="newsletter" label="Newsletter" options={NEWSLETTER_CHOICES} defaultValue={filter.newsletter} />
      </FiltersBar>

      {params.erased ? (
        <Notice tone="success" title="Personal data erased." className={styles.notice}>
          Records of orders, payments, invoices, returns and complaints are kept, as required by law.
        </Notice>
      ) : null}
      {unused.accounts ? (
        <Notice tone="info" title={`${countLabel(unused.accounts, 'account')} not used for ${countLabel(unused.years, 'year')}.`} className={styles.notice}>
          Each customer is sent a message, and the account is closed 48 hours after it has been sent. Change the period in <Link href="/admin/settings/policies#policies-accounts">Policies</Link>.
        </Notice>
      ) : null}
      {total > 0 && can(staff.role, 'customers.edit') ? (
        <p className={styles.download}>
          <DownloadLink href={hrefWith(`${PATH}/export`, params, { page: undefined, erased: undefined })} label={`Download ${active ? 'filtered list' : 'list'} as CSV`} note={`${countLabel(total, 'customer')}, for a spreadsheet. Downloads are recorded in History.`} />
        </p>
      ) : null}

      <DataTable<CustomerListRow>
        caption={active ? 'Customers matching the filters' : 'Customers'}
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
          { key: 'kind', header: 'Type', cell: (c) => <Chip tone="neutral">{c.kind === 'guest' ? 'Guest' : 'Account'}</Chip> },
          {
            key: 'orders',
            header: 'Orders',
            sort: 'orders',
            firstDir: 'desc',
            align: 'end',
            width: '6rem',
            cell: (c) => <Count n={c.orders} />,
          },
          ...(seesSpent
            ? [{ key: 'spent', header: 'Spent', sort: 'spent', firstDir: 'desc', align: 'end', width: '8rem', cell: (c: CustomerListRow) => (c.spent ? <Price amount={c.spent} size="sm" /> : <span className={styles.muted}>None</span>) } as const]
            : []),
          {
            key: 'last',
            header: 'Last order',
            sort: 'last',
            firstDir: 'desc',
            cell: (c) => (c.lastOrderAt ? <Stamp at={c.lastOrderAt} now={now} /> : <span className={styles.muted}>None</span>),
          },
          { key: 'joined', header: 'Customer since', sort: 'joined', firstDir: 'desc', phone: 'hide', cell: (c) => <Stamp at={c.joinedAt} now={now} /> },
        ]}
        empty={
          active ? (
            <>
              No customers match these filters. <Link href={PATH}>Show all customers</Link>
            </>
          ) : (
            'No customers yet.'
          )
        }
      />
      <Pagination page={page} pageSize={CUSTOMER_PAGE_SIZE} total={total} path={PATH} params={params} noun={['customer', 'customers']} />
    </>
  )
}
