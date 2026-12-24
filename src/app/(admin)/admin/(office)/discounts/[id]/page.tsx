import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { setDiscountActiveAction } from '@/app/actions/admin/discounts'
import { discountDates, discountToForm } from '@/lib/admin-discounts'
import { countLabel } from '@/lib/admin-format'
import { rowIdIn } from '@/lib/ids'
import { formatINR } from '@/lib/money'
import { discountOptions, getDiscountDetail, type DiscountDetail } from '@/server/admin/discounts'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { titleOf } from '@/server/admin/titles'
import { pickedProductsById } from '@/server/admin/site/products'
import { ActionButton } from '@/ui/admin/ActionButton'
import { AdminSection } from '@/ui/admin/AdminSection'
import { DataTable } from '@/ui/admin/DataTable'
import { Stamp } from '@/ui/admin/Stamp'
import { StatusChip } from '@/ui/admin/StatusChip'
import { Timeline } from '@/ui/admin/Timeline'
import { Skeleton } from '@/ui/Skeleton'
import { Typeset } from '@/ui/Typeset'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import styles from '../../_catalogue/catalogue.module.css'
import { DiscountEditor } from '../DiscountEditor'
import { DiscountStateChip } from '../DiscountState'
import { RemoveDiscount } from './RemoveDiscount'

/** Named in the browser tab, so several open at once can be told apart. */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  return titleOf('discount', (await params).id, 'Discount', (name) => `${name}, discount`)
}

/**
 * /admin/discounts/<id>: one discount's terms, whether customers can use it now (with Pause or
 * Resume), the latest orders that used it, Remove (only while none has) and what was changed.
 * Everyone in the office reads it; managers and owners change it.
 */
export default function DiscountScreen({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<Skeleton lines={16} />}>
      <Screen params={params} />
    </Suspense>
  )
}

/** Whether it applies now, in a sentence under the title. */
function standing({ discount }: DiscountDetail, now: Date): string {
  const dates = discountDates(discount, now)
  const isCode = discount.kind === 'code'
  switch (discount.state) {
    case 'active':
      return `${isCode ? 'Customers can use this code now' : 'This offer applies automatically now'}. ${dates}.`
    case 'scheduled':
      return `Not started yet. ${dates}.`
    case 'paused':
      return isCode ? 'Paused. Customers who enter this code are told that it is currently unavailable.' : 'Paused. This offer is not shown or applied.'
    case 'redeemed':
      return 'Fully redeemed. Customers who enter this code are told that it is no longer available.'
    case 'ended':
      return `Ended. ${dates}.`
  }
}

async function Screen({ params }: { params: Promise<{ id: string }> }) {
  const { id: raw } = await params
  const staff = await requireStaff('discounts.view', `/admin/discounts/${encodeURIComponent(raw)}`)
  const id = rowIdIn(raw)
  if (id === null) notFound()
  const now = new Date()
  const [detail, options] = await Promise.all([getDiscountDetail(id, now), discountOptions()])
  if (!detail) notFound()
  const { discount, orders, history } = detail
  // A product removed or archived since it was chosen has left the list.
  const chosen = await pickedProductsById(discount.productIds ?? [])
  const canEdit = can(staff.role, 'discounts.edit')
  const name = discount.code ?? discount.label
  const hidden = { id: String(discount.id) }

  return (
    <>
      <SiteScreenHeader
        section="discounts"
        title={<Typeset text={name} />}
        trail={[{ label: 'Discounts', href: '/admin/discounts' }, { label: name }]}
        status={<DiscountStateChip state={discount.state} />}
        noLastChange
      />
      <div className={styles.lead}>
        <p className={styles.note}>{standing(detail, now)}</p>
        {canEdit && discount.state !== 'ended' ? (
          discount.active ? (
            <ActionButton label="Pause" pendingLabel="Pausing" variant="secondary" action={setDiscountActiveAction} hidden={{ ...hidden, active: 'false' }} />
          ) : (
            <ActionButton label="Resume" pendingLabel="Resuming" variant="secondary" action={setDiscountActiveAction} hidden={{ ...hidden, active: 'true' }} />
          )
        ) : null}
      </div>

      <DiscountEditor
        key={discount.id}
        id={discount.id}
        value={discountToForm({ ...discount, productIds: discount.productIds && chosen.flatMap((product) => product.id ?? []) }, options.words)}
        version={discount.version}
        options={options}
        chosen={chosen}
        readOnly={canEdit ? null : 'You can view this discount. Only managers and owners can change it.'}
      />

      <AdminSection
        title="Orders"
        description={
          discount.uses ? (
            <>
              Used in {countLabel(discount.uses, 'order')}, with a total discount of <span className="price">{formatINR(discount.given)}</span>. Cancelled orders are not counted.
            </>
          ) : (
            'No orders have used this discount yet.'
          )
        }
      >
        {orders.length ? (
          <DataTable<DiscountDetail['orders'][number]>
            caption="Latest orders with this discount"
            rows={orders}
            rowKey={(o) => o.number}
            isMuted={(o) => o.status === 'cancelled'}
            columns={[
              {
                key: 'order',
                header: 'Order',
                phone: 'title',
                cell: (o) => (
                  <Link href={`/admin/orders/${o.number}`} className={styles.name}>
                    {o.number}
                  </Link>
                ),
              },
              { key: 'status', header: 'Status', phone: 'title', cell: (o) => <StatusChip kind="order" status={o.status} /> },
              { key: 'placed', header: 'Placed', cell: (o) => <Stamp at={o.placedAt} now={now} /> },
              { key: 'customer', header: 'Customer', cell: (o) => o.customer },
              { key: 'discount', header: 'Discount', align: 'end', cell: (o) => <span className="price">{formatINR(o.discount)}</span> },
              { key: 'total', header: 'Total', align: 'end', cell: (o) => <span className="price">{formatINR(o.total)}</span> },
            ]}
          />
        ) : null}
      </AdminSection>

      {canEdit ? (
        <AdminSection title="Remove">
          {orders.length ? (
            <p className={styles.note}>A discount used in an order cannot be removed, so that the order’s record stays complete. Pause it instead.</p>
          ) : (
            <RemoveDiscount id={discount.id} name={name} version={discount.version} />
          )}
        </AdminSection>
      ) : null}

      <div className={styles.history}>
        <Timeline
          heading="History"
          entries={history.map((entry) => ({ id: entry.id, at: entry.createdAt, title: entry.label, by: entry.staff.name }))}
          empty="No changes yet."
        />
      </div>
    </>
  )
}
