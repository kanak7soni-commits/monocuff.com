import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { Suspense } from 'react'
import { Address } from '@/app/(print)/invoice/[number]/TaxInvoice'
import { PrintButton } from '@/app/(print)/invoice/[number]/PrintButton'
import invoice from '@/app/(print)/invoice/[number]/invoice.module.css'
import { formatFullDate } from '@/lib/dates'
import { isOrderNumber } from '@/lib/ids'
import { orderSeller } from '@/lib/invoice'
import { isReplacement } from '@/lib/office-orders'
import { brandOf } from '@/lib/site/settings'
import { getOrderDetail } from '@/server/admin/orders'
import { requireStaff } from '@/server/admin/session'
import { formatMobile } from '@/server/auth'
import { getSettings } from '@/server/site'
import { Selvedge } from '@/ui/Selvedge'
import { Skeleton } from '@/ui/Skeleton'
import { Wordmark } from '@/ui/Wordmark'

type Params = Promise<{ number: string }>

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { number } = await params
  return { title: isOrderNumber(number) ? `Delivery note for order ${number}` : 'Delivery note' }
}

/**
 * /admin/orders/SF-0421/delivery-note: what goes in the parcel with a replacement, in place of a GST
 * invoice: the items and quantities, where they go and the order they replace, with no amounts.
 */
export default function DeliveryNotePage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<Skeleton lines={14} />}>
      <DeliveryNote params={params} />
    </Suspense>
  )
}

async function DeliveryNote({ params }: { params: Params }) {
  const { number } = await params
  await requireStaff('orders.view', `/admin/orders/${encodeURIComponent(number)}/delivery-note`)
  const [detail, settings] = await Promise.all([isOrderNumber(number) ? getOrderDetail(number) : null, getSettings()])
  if (!detail) notFound()
  const { order } = detail
  const back = `/admin/orders/${order.number}`
  if (!isReplacement(order)) redirect(back)
  const seller = orderSeller(order)
  return (
    <>
      <div className={invoice.toolbar}>
        <Link href={back} className={invoice.back}>
          Back to order {order.number}
        </Link>
        <PrintButton />
      </div>
      <article className={invoice.sheet} aria-labelledby="note-title">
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
            <h1 id="note-title" className={invoice.title}>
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
            <p>{detail.replaces ? `Replacement for order ${detail.replaces.number}, free of charge` : 'Replacement, free of charge'}</p>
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
              {detail.lines.map((line) => (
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
    </>
  )
}
