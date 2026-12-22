import type { Metadata } from 'next'
import { Suspense } from 'react'
import { removeCourierPaymentAction } from '@/app/actions/admin/orders'
import { countLabel, formatStamp } from '@/lib/admin-format'
import { inSentence, istDateValue } from '@/lib/admin-orders'
import { pageParam, type SearchParamsRecord } from '@/lib/admin-query'
import { formatINR } from '@/lib/money'
import { arrivalLabel } from '@/lib/order-summary'
import { cashWithCouriers, COURIER_PAYMENT_PAGE, listCourierPayments } from '@/server/admin/courier-money'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { AdminSection } from '@/ui/admin/AdminSection'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { CourierPaymentForm } from '@/ui/admin/CourierPaymentForm'
import { DataTable } from '@/ui/admin/DataTable'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Pagination } from '@/ui/admin/Pagination'
import { Skeleton } from '@/ui/Skeleton'

export const metadata: Metadata = { title: 'Cash with the courier' }

const PATH = '/admin/orders/cash'

/**
 * /admin/orders/cash: cash on delivery money each courier has collected and not yet paid to the shop,
 * oldest delivery first, to tick against the courier's payment; and the payments recorded, which
 * owners and managers can remove when one was recorded by mistake.
 */
export default function CourierCashPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Orders', href: '/admin/orders' }, { label: 'Cash with the courier' }]}
        title="Cash with the courier"
        description="Cash on delivery payments collected by couriers and not yet paid to the shop."
      />
      <Suspense fallback={<Skeleton lines={8} />}>
        <CourierCash searchParams={searchParams} />
      </Suspense>
    </>
  )
}

async function CourierCash({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  const staff = await requireStaff('orders.view', PATH)
  const params = await searchParams
  const page = pageParam(params)
  const [couriers, payments] = await Promise.all([cashWithCouriers(), listCourierPayments(page)])
  const now = new Date()
  const canRecord = can(staff.role, 'orders.edit')
  return (
    <>
      {couriers.length ? (
        couriers.map((courier) => (
          <AdminSection
            key={courier.carrier}
            title={courier.carrier}
            description={
              <>
                <span className="price">{formatINR(courier.amount)}</span> from {countLabel(courier.orders.length, 'order')}, oldest delivery first.
              </>
            }
          >
            <CourierPaymentForm
              key={courier.orders.map((o) => o.number).join()}
              carrier={courier.carrier}
              today={istDateValue(now)}
              canRecord={canRecord}
              orders={courier.orders.map((o) => ({ ...o, delivered: o.deliveredAt ? inSentence(formatStamp(o.deliveredAt, now)) : null }))}
            />
          </AdminSection>
        ))
      ) : (
        <AdminSection title="To be paid to the shop">
          <p>No cash with the courier.</p>
        </AdminSection>
      )}

      <AdminSection title="Payments from couriers" description="Payments recorded here, newest first.">
        <DataTable
          caption="Payments from couriers"
          rows={payments.rows}
          rowKey={(p) => p.id}
          empty="No payments recorded yet."
          columns={[
            { key: 'date', header: 'Date', phone: 'title', cell: (p) => arrivalLabel(p.paidOn) },
            { key: 'courier', header: 'Courier', cell: (p) => p.carrier },
            { key: 'reference', header: 'Reference', cell: (p) => p.reference },
            { key: 'orders', header: 'Orders', align: 'end', cell: (p) => <span className="num">{p.orders}</span> },
            { key: 'amount', header: 'Amount', align: 'end', cell: (p) => <span className="price">{formatINR(p.amount)}</span> },
            { key: 'by', header: 'Recorded by', cell: (p) => p.staffName },
            ...(canRecord
              ? [
                  {
                    key: 'remove',
                    header: 'Remove',
                    cell: (p: (typeof payments.rows)[number]) => (
                      <ConfirmDialog
                        trigger={{ label: 'Remove', variant: 'text' as const, hiddenText: ` payment ${p.reference}` }}
                        title="Remove this payment?"
                        confirmLabel={`Remove payment of ${formatINR(p.amount)}`}
                        pendingLabel="Removing"
                        hidden={{ id: String(p.id) }}
                        action={removeCourierPaymentAction}
                        fields={[{ name: 'reason', label: 'Reason', kind: 'textarea', maxLength: 300, hint: 'Kept in the history of its orders. Visible to staff only.' }]}
                      >
                        <p>{countLabel(p.orders, 'order')} will be listed as cash with the courier again.</p>
                      </ConfirmDialog>
                    ),
                  },
                ]
              : []),
          ]}
        />
        <Pagination page={page} pageSize={COURIER_PAYMENT_PAGE} total={payments.total} path={PATH} params={params} noun={['payment', 'payments']} />
      </AdminSection>
    </>
  )
}
