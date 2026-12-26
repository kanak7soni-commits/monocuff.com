import type { Metadata } from 'next'
import { Suspense } from 'react'
import { countLabel } from '@/lib/admin-format'
import { oneOf, type SearchParamsRecord } from '@/lib/admin-query'
import { formatINR } from '@/lib/money'
import { gstTotals, monthLabel, recentMonths, type GstTotals } from '@/lib/office-downloads'
import { gstForMonth } from '@/server/admin/gst'
import { requireStaff } from '@/server/admin/session'
import { AdminSection } from '@/ui/admin/AdminSection'
import { FilterSelect, FiltersBar } from '@/ui/admin/FiltersBar'
import { KeyValue } from '@/ui/admin/KeyValue'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Notice } from '@/ui/Notice'
import { Skeleton } from '@/ui/Skeleton'
import styles from '../orders.module.css'

export const metadata: Metadata = { title: 'GST for a month' }

const PATH = '/admin/orders/gst'

/**
 * /admin/orders/gst?month=2026-11: a month's GST for the accountant: the tax invoices dated in it and
 * its credit notes, each with its totals and a spreadsheet to download.
 */
export default function GstPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  return (
    <>
      <PageHeader breadcrumbs={[{ label: 'Orders', href: '/admin/orders' }, { label: 'GST' }]} title="GST for a month" description="The figures your accountant needs for the GST return, to download as spreadsheets." />
      <Suspense fallback={<Skeleton lines={10} />}>
        <Gst searchParams={searchParams} />
      </Suspense>
    </>
  )
}

async function Gst({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  await requireStaff('orders.export', PATH)
  const months = recentMonths(new Date())
  // The month just ended is the one usually filed.
  const month = oneOf(await searchParams, 'month', months) ?? months[1]!
  const figures = (await gstForMonth(month))!
  const invoices = gstTotals(figures.invoices)
  const credited = gstTotals(figures.creditRows)
  const label = monthLabel(month)
  return (
    <>
      <FiltersBar action={PATH} label="Choose a month" submitLabel="View month" className={styles.month}>
        <FilterSelect name="month" label="Month" allLabel={`${monthLabel(months[1]!)} (last month)`} options={months.filter((m) => m !== months[1]).map((m) => ({ value: m, label: monthLabel(m) }))} defaultValue={month === months[1] ? '' : month} />
      </FiltersBar>
      {figures.testOrders ? (
        <Notice tone="info" className={styles.lead}>
          {countLabel(figures.testOrders, 'order')} paid in test mode {figures.testOrders === 1 ? 'is' : 'are'} left out, as no money was received.
        </Notice>
      ) : null}
      <AdminSection title="Tax invoices" found={`${label}. ${countLabel(figures.count, 'invoice')}.`} description={`${label}. ${countLabel(figures.count, 'invoice')}, by the date on the invoice.`}>
        <Totals totals={invoices} />
        {figures.count ? (
          <p className={styles.downloads}>
            <a href={`${PATH}/export?month=${month}`}>
              Download invoices for {label}
            </a>
          </p>
        ) : null}
      </AdminSection>
      <AdminSection title="Credit notes" description={`${label}. ${countLabel(figures.creditNotes, 'credit note')}, for refunds and for orders cancelled after they were packed, whichever month their invoice is from.`}>
        <Totals totals={credited} />
        {figures.creditNotes ? (
          <p className={styles.downloads}>
            <a href={`${PATH}/export?month=${month}&part=credit-notes`}>
              Download credit notes for {label}
            </a>
          </p>
        ) : null}
      </AdminSection>
    </>
  )
}

function Totals({ totals }: { totals: GstTotals }) {
  const money = (amount: number) => <span className="price">{formatINR(amount)}</span>
  return (
    <KeyValue
      columns={2}
      items={[
        { label: 'Taxable value', value: money(totals.taxable) },
        { label: 'CGST', value: money(totals.cgst) },
        { label: 'SGST', value: money(totals.sgst) },
        { label: 'IGST', value: money(totals.igst) },
        { label: 'Total, including GST', value: money(totals.total) },
      ]}
    />
  )
}
