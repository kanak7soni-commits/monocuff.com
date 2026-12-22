import { Address } from '@/app/(print)/invoice/[number]/TaxInvoice'
import invoice from '@/app/(print)/invoice/[number]/invoice.module.css'
import { formatFullDate } from '@/lib/dates'
import { orderSeller } from '@/lib/invoice'
import { brandOf } from '@/lib/site/settings'
import { formatMobile } from '@/server/auth'
import type { orderLines, orders } from '@/server/db/schema'
import { getSettings } from '@/server/site'
import { Selvedge } from '@/ui/Selvedge'
import { Wordmark } from '@/ui/Wordmark'

/**
 * What goes in the parcel with a replacement, in place of a GST invoice: the items and quantities,
 * where they go and the order they replace, with no amounts. Alone at
 * /admin/orders/SF-0421/delivery-note, or among the GST invoices of several orders.
 */
export async function DeliveryNoteSheet({
  order,
  lines,
  replaces,
}: {
  order: typeof orders.$inferSelect
  lines: readonly Pick<typeof orderLines.$inferSelect, 'id' | 'name' | 'colourName' | 'sizeLabel' | 'quantity'>[]
  /** The number of the order it replaces. */
  replaces: string | null
}) {
  const settings = await getSettings()
  const seller = orderSeller(order)
  return (
    <article className={invoice.sheet} aria-labelledby={`${order.number}-title`}>
      <Selvedge className={invoice.selvedge} />
      <header className={invoice.head}>
        <div>
          <p className={invoice.wordmark}>
            <Wordmark brand={brandOf(settings)} named />
          </p>
          <p className={invoice.address}>
            <strong>{seller.legalName}</strong>
            <br />
            {seller.registeredOffice}
            <br />
            GSTIN {seller.gstin}
          </p>
        </div>
        <div className={invoice.meta}>
          <h1 id={`${order.number}-title`} className={invoice.title}>
            Delivery note
          </h1>
          <dl className={invoice.metaList}>
            <div>
              <dt>Order number</dt>
              <dd>{order.number}</dd>
            </div>
            <div>
              <dt>Order date</dt>
              <dd>{formatFullDate(order.placedAt ?? order.createdAt)}</dd>
            </div>
          </dl>
        </div>
      </header>
      <section className={invoice.parties} aria-label="Delivery">
        <div>
          <h2 className={invoice.label}>Delivery address</h2>
          <Address a={order.shippingAddress} />
          <p className={invoice.small}>
            Mobile <span className="num">{formatMobile(order.mobile)}</span>
          </p>
        </div>
        <div>
          <h2 className={invoice.label}>Purpose</h2>
          <p>{replaces ? `Replacement for order ${replaces}, free of charge` : 'Replacement, free of charge'}</p>
        </div>
      </section>
      <div className={invoice.tableWrap}>
        <table className={`${invoice.table} ${invoice.note}`}>
          <caption className="visually-hidden">Items in the parcel</caption>
          <thead>
            <tr>
              <th scope="col" className={invoice.left}>
                Description
              </th>
              <th scope="col">Qty</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.id}>
                <th scope="row" className={invoice.left}>
                  <span className={invoice.itemName}>{line.name}</span>
                  <span className={invoice.itemDetail}>
                    {line.colourName}, {line.sizeLabel.charAt(0).toLowerCase()}
                    {line.sizeLabel.slice(1)}
                  </span>
                </th>
                <td className="num">{line.quantity}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <footer className={invoice.footer}>
        <p>This is not a tax invoice. The items are sent free of charge.</p>
        <p>
          Customer care {settings.contact.clientServices.phone}, {settings.contact.clientServices.email}.
        </p>
      </footer>
    </article>
  )
}
