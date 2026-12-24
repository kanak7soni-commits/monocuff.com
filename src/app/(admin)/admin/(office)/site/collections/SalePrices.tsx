import Link from 'next/link'
import { clearSaleDatesAction, endSaleAction } from '@/app/actions/admin/bulk'
import { discountDates } from '@/lib/admin-discounts'
import { countLabel } from '@/lib/admin-format'
import { formatINR } from '@/lib/money'
import type { SaleRow } from '@/server/admin/sales'
import { ActionButton } from '@/ui/admin/ActionButton'
import { AdminSection } from '@/ui/admin/AdminSection'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { DataTable } from '@/ui/admin/DataTable'
import { Price } from '@/ui/Price'
import { inSentence } from '@/ui/ShopTheLook/words'
import styles from '../../_catalogue/catalogue.module.css'

/** Whether customers see it in Sale, and if not why. */
function standing(row: SaleRow): string {
  if (row.salePrice === null) return 'Not started'
  if (row.status !== 'active') return 'Not listed: the product is not published'
  if (row.categoryHidden) return 'Not listed: its category is hidden'
  return row.priorPrice === null ? 'Not listed: its price was as low in the last 30 days' : 'Listed in Sale'
}

/** What the page showed of each product's price and sale, sent back with its buttons. */
const seenOf = (rows: readonly SaleRow[]) => JSON.stringify(Object.fromEntries(rows.map((row) => [row.slug, row.seen])))

/** Every product with a sale price or with a sale to come, each ended or cancelled here, and all of them at once (owners and managers). */
export function SalePrices({ sales, now, canPrice }: { sales: readonly SaleRow[]; now: Date; canPrice: boolean }) {
  const running = sales.filter((row) => row.salePrice !== null)
  return (
    <AdminSection
      title="Sale prices"
      description={
        <>
          Every product with a current or scheduled sale price.
          {canPrice ? (
            <>
              {' '}
              To set a sale, choose the products in <Link href="/admin/products">Catalogue, Products</Link>.
            </>
          ) : null}
        </>
      }
      actions={
        canPrice && running.length > 1 ? (
          <ConfirmDialog
            trigger={{ label: 'End every sale' }}
            title={`End the sale of ${countLabel(running.length, 'product')}?`}
            confirmLabel="End every sale"
            pendingLabel="Ending sales"
            cancelLabel="Keep the sales"
            hidden={{ products: running.map((row) => row.slug).join(','), seen: seenOf(running) }}
            action={endSaleAction}
          >
            <p>Each product returns to its regular price immediately. Orders already placed keep the price customers paid.</p>
          </ConfirmDialog>
        ) : undefined
      }
    >
      <DataTable<SaleRow>
        caption="Sale prices"
        rows={sales}
        rowKey={(row) => row.slug}
        isMuted={(row) => row.salePrice === null}
        empty={
          <p className={styles.note}>
            No product is on sale. Choose the products in <Link href="/admin/products">Products</Link>, then Set a sale.
          </p>
        }
        columns={[
          {
            key: 'name',
            header: 'Product',
            phone: 'title',
            width: '24%',
            cell: (row) => (
              <Link href={`/admin/products/${row.slug}`} className={styles.name}>
                {row.name}
              </Link>
            ),
          },
          { key: 'price', header: 'Price', width: '18%', cell: (row) => <Price amount={row.salePrice ?? row.regular} was={row.priorPrice} size="sm" /> },
          { key: 'standing', header: 'In the shop', width: '20%', cell: standing },
          {
            key: 'dates',
            header: 'Dates',
            width: '18%',
            cell: (row) =>
              row.next ? (
                <>
                  <span className="price">{formatINR(row.next.price)}</span>, {discountDates(row.next, now)}
                </>
              ) : (
                discountDates({ startsAt: null, endsAt: row.endsAt }, now)
              ),
          },
          ...(canPrice
            ? [
                {
                  key: 'end',
                  header: 'End or cancel',
                  cell: (row: SaleRow) => (
                    <span className={styles.buttons}>
                      {row.salePrice !== null ? (
                        <ConfirmDialog
                          trigger={{ label: 'End the sale', hiddenText: ` of ${inSentence(row.name)}` }}
                          title={`End the sale of ${inSentence(row.name)}?`}
                          confirmLabel="End the sale"
                          pendingLabel="Ending sale"
                          cancelLabel="Keep the sale"
                          hidden={{ products: row.slug, seen: seenOf([row]) }}
                          action={endSaleAction}
                        >
                          <p>
                            Its price returns to <span className="price">{formatINR(row.regular)}</span> immediately.
                          </p>
                        </ConfirmDialog>
                      ) : null}
                      {row.next ? <ActionButton label="Cancel the scheduled sale" pendingLabel="Cancelling sale" action={clearSaleDatesAction} hidden={{ products: row.slug, seen: seenOf([row]) }} variant="secondary" /> : null}
                    </span>
                  ),
                },
              ]
            : []),
        ]}
      />
    </AdminSection>
  )
}
