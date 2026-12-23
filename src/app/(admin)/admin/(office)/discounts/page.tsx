import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { discountDates, STATE_ORDER, type DiscountState } from '@/lib/admin-discounts'
import { formatINR } from '@/lib/money'
import { listDiscounts, type OfficeDiscount } from '@/server/admin/discounts'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { DataTable } from '@/ui/admin/DataTable'
import { Button } from '@/ui/Button'
import { Icon } from '@/ui/Icon'
import { Skeleton } from '@/ui/Skeleton'
import { Typeset } from '@/ui/Typeset'
import { SiteScreenHeader } from '../_shell/SiteScreen'
import styles from '../_catalogue/catalogue.module.css'
import { DiscountStateChip } from './DiscountState'
import own from './discounts.module.css'

export const metadata: Metadata = { title: 'Discounts' }

const PATH = '/admin/discounts'

/**
 * /admin/discounts: every discount code and automatic offer, those customers can use now first, with
 * its dates, how many orders used it and what it took off them. Everyone in the office reads it;
 * managers and owners add, change, pause and remove discounts.
 */
export default function DiscountsScreen() {
  return (
    <>
      <SiteScreenHeader section="discounts" />
      <Suspense fallback={<Skeleton lines={10} />}>
        <DiscountsList />
      </Suspense>
    </>
  )
}

const OVER: readonly DiscountState[] = ['ended', 'redeemed', 'paused']

async function DiscountsList() {
  const staff = await requireStaff('discounts.view', PATH)
  const now = new Date()
  const rows = (await listDiscounts(now)).sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || b.id - a.id)
  const canEdit = can(staff.role, 'discounts.edit')
  return (
    <>
      <div className={styles.lead}>
        <p className={styles.note}>
          One discount applies to an order: the offer or the code that saves the customer more. Sale items are excluded unless a discount includes them.
          {canEdit ? null : ' You can view discounts. Only managers and owners can change them.'}
        </p>
        {canEdit ? (
          <Button href={`${PATH}/new`} icon={<Icon name="plus" size={16} />}>
            Add discount
          </Button>
        ) : null}
      </div>
      <DataTable<OfficeDiscount>
        caption="Discounts"
        rows={rows}
        rowKey={(row) => row.id}
        isMuted={(row) => OVER.includes(row.state)}
        empty={<p className={styles.note}>No discounts yet. Add a code for customers to enter in the bag, or an offer that applies automatically.</p>}
        columns={[
          {
            key: 'name',
            header: 'Discount',
            width: '34%',
            phone: 'title',
            cell: (row) => (
              <span className={own.named}>
                <Link href={`${PATH}/${row.id}`} className={styles.name}>
                  <Typeset text={row.code ?? row.label} />
                </Link>
                <span className={styles.muted}>{row.code ? <Typeset text={row.label} /> : 'Applies automatically'}</span>
              </span>
            ),
          },
          { key: 'state', header: 'Status', width: '9rem', phone: 'title', cell: (row) => <DiscountStateChip state={row.state} /> },
          { key: 'dates', header: 'Dates', cell: (row) => discountDates(row, now) },
          {
            key: 'uses',
            header: 'Orders',
            align: 'end',
            cell: (row) => (
              <span className={own.uses}>
                <span className="num">{row.uses.toLocaleString('en-IN')}</span>
                {row.totalLimit === null ? null : (
                  <span className={styles.muted}>
                    of <span className="num">{row.totalLimit.toLocaleString('en-IN')}</span>
                  </span>
                )}
              </span>
            ),
          },
          { key: 'given', header: 'Total discount', align: 'end', cell: (row) => <span className="price">{formatINR(row.given)}</span> },
        ]}
      />
    </>
  )
}
