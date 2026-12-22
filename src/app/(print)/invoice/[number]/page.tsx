import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { pageMetadata } from '@/lib/metadata'
import { customerHasInvoice, isReplacement } from '@/lib/office-orders'
import { signInHref } from '@/lib/sign-in'
import { isOrderNumber } from '@/lib/ids'
import { issueMissingInvoice } from '@/server/invoices'
import { getOrderForViewer } from '@/server/orders'
import { reaches } from '@/server/senders'
import { getSignedInUser } from '@/server/session'
import { getSettings } from '@/server/site'
import { TaxInvoice } from './TaxInvoice'
import styles from './invoice.module.css'

type Params = Promise<{ number: string }>

/*
 * The invoice is read in one piece instead of streaming into a Suspense placeholder (as the bag
 * page does): a tax invoice is a document to print or save as a PDF, so it should arrive whole and
 * print without waiting for scripts. The read is a handful of small queries, and the plain frame
 * has nothing to show while it waits. That frame is the prerendered shell and is sent first, so
 * src/proxy.ts answers a signed-out visitor (a 307 to sign in) and anyone who did not place the
 * order (a 404, ../unavailable) before this page renders; the checks below are kept for safety.
 */
export const instant = false

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { number } = await params
  const valid = isOrderNumber(number)
  const settings = await getSettings()
  return pageMetadata({
    store: settings.store,
    title: valid ? `Tax invoice for order ${number}` : 'Tax invoice',
    description: 'The GST tax invoice for your order, to print or save as a PDF.',
    path: valid ? `/invoice/${number}` : '/account',
    noIndex: true,
  })
}

/**
 * The GST tax invoice for an order: seller and buyer, invoice and order numbers, place of supply,
 * each item with its HSN, taxable value and CGST and SGST (or IGST), the delivery charge, the
 * total in words. Only the customer who placed the order can open it (a visitor who is signed
 * out is asked to sign in first), once the order has been dispatched, or once an order that had its
 * invoice was cancelled.
 */
export default async function InvoicePage({ params }: { params: Params }) {
  const { number } = await params
  if (!isOrderNumber(number)) notFound()
  const order = await getOrderForViewer(number)
  if (!order || order.status === 'pending_payment') {
    // From an email or a bookmark while signed out: sign in, then come back. Whether the order
    // exists is not given away, since every signed-out visitor is asked the same.
    if (!(await getSignedInUser())) redirect(signInHref(`/invoice/${number}`))
    notFound()
  }

  const back = order.userId ? `/account/orders/${order.number}` : `/order/${order.number}`
  if (!customerHasInvoice({ ...order, parcel: order.shipment?.state })) {
    return (
      <div className={styles.notReady}>
        <h1 className={styles.notReadyTitle}>{order.status === 'cancelled' ? 'This order was cancelled' : isReplacement(order) ? 'This order has no tax invoice' : 'Your invoice is not available yet'}</h1>
        <p>
          {order.status === 'cancelled'
            ? `Order ${order.number} was cancelled, so no tax invoice was issued for it.`
            : isReplacement(order)
              ? `Order ${order.number} was sent free of charge as a replacement. It is covered by the tax invoice for your original order.`
              : `We issue the GST tax invoice for order ${order.number} when it is dispatched. It will be ready here${reaches('email') && order.email ? ', and we will email it to you' : ''}.`}
        </p>
        <Link href={back}>Back to order {order.number}</Link>
      </div>
    )
  }
  if (!order.invoiceNumber) {
    await issueMissingInvoice(order.id)
    redirect(`/invoice/${order.number}`)
  }
  return <TaxInvoice order={order} back={back} />
}
