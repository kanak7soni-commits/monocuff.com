import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { formatFullDate } from '@/lib/dates'
import { amountInWords, invoiceNumber } from '@/lib/invoice'
import { pageMetadata } from '@/lib/metadata'
import { isDispatched } from '@/lib/order-status'
import { paymentMethodName } from '@/lib/order-summary'
import { signInHref } from '@/lib/sign-in'
import { stateByCode } from '@/lib/states'
import { formatInvoiceAmount, halfRate, invoiceRows } from '@/lib/tax-invoice'
import { formatMobile } from '@/server/auth'
import type { AddressSnapshot } from '@/server/db/schema'
import { getOrderForViewer, type OrderView } from '@/server/orders'
import { getSignedInUser } from '@/server/session'
import { store } from '@/theme/store'
import { Selvedge } from '@/ui/Selvedge'
import { PrintButton } from './PrintButton'
import styles from './invoice.module.css'

type Params = Promise<{ number: string }>

const ORDER_NUMBER = /^TN-\d{4,}$/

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
  const valid = ORDER_NUMBER.test(number)
  return pageMetadata({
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
 * out is asked to sign in first); it is issued once the order has been dispatched.
 */
export default async function InvoicePage({ params }: { params: Params }) {
  const { number } = await params
  if (!ORDER_NUMBER.test(number)) notFound()
  const order = await getOrderForViewer(number)
  if (!order || order.status === 'pending_payment') {
    // From an email or a bookmark while signed out: sign in, then come back. Whether the order
    // exists is not given away, since every signed-out visitor is asked the same.
    if (!(await getSignedInUser())) redirect(signInHref(`/invoice/${number}`))
    notFound()
  }

  const back = order.userId ? `/account/orders/${order.number}` : `/order/${order.number}`
  if (!isDispatched(order.status)) {
    return (
      <div className={styles.notReady}>
        <h1 className={styles.notReadyTitle}>{order.status === 'cancelled' ? 'This order was cancelled' : 'Your invoice is on its way'}</h1>
        <p>
          {order.status === 'cancelled'
            ? `Order ${order.number} was cancelled, so no tax invoice was issued for it.`
            : `We issue the GST tax invoice for order ${order.number} when it is dispatched. It will be ready here, and we will email it to you.`}
        </p>
        <Link href={back}>Back to order {order.number}</Link>
      </div>
    )
  }
  return <Invoice order={order} back={back} />
}

function Address({ a, gstin }: { a: AddressSnapshot; gstin?: string | null }) {
  return (
    <p className={styles.address}>
      <strong>{a.fullName}</strong>
      <br />
      {a.line1}
      <br />
      {a.line2}
      {a.landmark ? (
        <>
          <br />
          Landmark: {a.landmark}
        </>
      ) : null}
      <br />
      {a.city}, {a.stateName} <span className="num">{a.pin}</span>
      <br />
      State code <span className="num">{a.stateCode}</span>
      {gstin ? (
        <>
          <br />
          GSTIN {gstin}
        </>
      ) : null}
    </p>
  )
}

function Invoice({ order, back }: { order: OrderView; back: string }) {
  const placed = order.placedAt ?? order.createdAt
  const interState = order.placeOfSupply !== store.sellerStateCode
  const supply = stateByCode(order.placeOfSupply)
  const seller = stateByCode(store.sellerStateCode)
  const billing = order.billingAddress ?? order.shippingAddress
  const paid = order.payments.find((p) => p.status === 'captured')
  const { rows, totals } = invoiceRows({
    lines: order.lines.map((l) => ({
      description: l.name,
      detail: `${l.fabricLine.replace(/^in /, '')}, ${l.colourName}, ${l.sizeLabel.charAt(0).toLowerCase()}${l.sizeLabel.slice(1)}`,
      hsn: l.hsn,
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      taxable: l.taxable,
      tax: l.tax,
      gstRate: l.gstRate,
    })),
    deliveryFee: order.deliveryFee,
    interState,
    cgst: order.cgst,
  })
  const money = (amount: number) => <span className="price">{formatInvoiceAmount(amount)}</span>

  return (
    <>
      <div className={styles.toolbar}>
        <Link href={back} className={styles.back}>
          Back to order {order.number}
        </Link>
        <noscript>
          <style>{'[data-print-button]{display:none}'}</style>
          <p className={styles.noscript}>Use your browser&rsquo;s Print command to print this invoice or save it as a PDF.</p>
        </noscript>
        <PrintButton />
      </div>

      <article className={styles.sheet} aria-labelledby="invoice-title">
        <Selvedge className={styles.selvedge} />
        <header className={styles.head}>
          <div className={styles.seller}>
            <p className={styles.wordmark}>
              <span aria-hidden="true">{store.wordmark}</span>
              <span className="visually-hidden">{store.name}</span>
            </p>
            <p className={styles.address}>
              <strong>{store.legalName}</strong>
              <br />
              {store.registeredOffice}
              <br />
              GSTIN {store.gstin}
              <br />
              State {seller?.name}, code <span className="num">{store.sellerStateCode}</span>
            </p>
          </div>
          <div className={styles.meta}>
            <h1 id="invoice-title" className={styles.title}>
              Tax invoice
            </h1>
            <dl className={styles.metaList}>
              <div>
                <dt>Invoice number</dt>
                <dd>{invoiceNumber(order.number, placed)}</dd>
              </div>
              <div>
                <dt>Invoice date</dt>
                <dd>{formatFullDate(placed)}</dd>
              </div>
              <div>
                <dt>Order number</dt>
                <dd>{order.number}</dd>
              </div>
              <div>
                <dt>Place of supply</dt>
                <dd>
                  {supply?.name ?? order.shippingAddress.stateName}, code <span className="num">{order.placeOfSupply}</span>
                </dd>
              </div>
              <div>
                <dt>Tax payable on reverse charge</dt>
                <dd>No</dd>
              </div>
            </dl>
          </div>
        </header>

        <section className={styles.parties} aria-label="Customer">
          <div>
            <h2 className={styles.label}>Billed to</h2>
            <Address a={billing} gstin={order.gstin} />
          </div>
          <div>
            <h2 className={styles.label}>Delivery address</h2>
            <Address a={order.shippingAddress} />
            <p className={styles.small}>
              Mobile <span className="num">{formatMobile(order.mobile)}</span>
              <br />
              {order.email}
            </p>
          </div>
        </section>

        <div className={styles.tableWrap} role="region" aria-labelledby="items-caption" tabIndex={0}>
          <table className={styles.table}>
            <caption id="items-caption" className="visually-hidden">
              Items, taxable value and GST
            </caption>
            <thead>
              <tr>
                <th scope="col" className={styles.left}>
                  Description
                </th>
                <th scope="col" className={styles.left}>
                  HSN/SAC
                </th>
                <th scope="col">Qty</th>
                <th scope="col">Unit value</th>
                <th scope="col">Taxable value</th>
                {interState ? (
                  <th scope="col">IGST</th>
                ) : (
                  <>
                    <th scope="col">CGST</th>
                    <th scope="col">SGST</th>
                  </>
                )}
                <th scope="col">Total</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={`${row.code}-${i}`}>
                  <th scope="row" className={styles.left}>
                    <span className={styles.itemName}>{row.description}</span>
                    {row.detail ? <span className={styles.itemDetail}>{row.detail}</span> : null}
                  </th>
                  <td className={`${styles.left} num`}>{row.code}</td>
                  <td className="num">{row.quantity}</td>
                  <td>{money(row.unitTaxable)}</td>
                  <td>{money(row.taxable)}</td>
                  {interState ? (
                    <td>
                      {money(row.igst)}
                      <span className={styles.rate}>{row.rate}%</span>
                    </td>
                  ) : (
                    <>
                      <td>
                        {money(row.cgst)}
                        <span className={styles.rate}>{halfRate(row.rate)}</span>
                      </td>
                      <td>
                        {money(row.sgst)}
                        <span className={styles.rate}>{halfRate(row.rate)}</span>
                      </td>
                    </>
                  )}
                  <td>{money(row.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className={styles.foot}>
          <div className={styles.words}>
            <h2 className={styles.label}>Amount in words</h2>
            <p>{amountInWords(order.total)}</p>
            <p className={styles.small}>
              {order.paymentMethod === 'cod'
                ? order.status === 'delivered'
                  ? 'Paid in cash on delivery.'
                  : 'To be paid in cash on delivery.'
                : `Paid by ${paymentMethodName(order.paymentMethod)} on ${formatFullDate(placed)}${paid?.providerRef ? `, payment reference ${paid.providerRef}` : ''}.`}{' '}
              Prices include GST.
            </p>
          </div>
          <dl className={styles.totals}>
            <div>
              <dt>Taxable value</dt>
              <dd>{money(totals.taxable)}</dd>
            </div>
            {interState ? (
              <div>
                <dt>IGST</dt>
                <dd>{money(totals.igst)}</dd>
              </div>
            ) : (
              <>
                <div>
                  <dt>CGST</dt>
                  <dd>{money(totals.cgst)}</dd>
                </div>
                <div>
                  <dt>SGST</dt>
                  <dd>{money(totals.sgst)}</dd>
                </div>
              </>
            )}
            {order.deliveryFee ? null : (
              <div>
                <dt>Delivery</dt>
                <dd>Free</dd>
              </div>
            )}
            <div className={styles.grand}>
              <dt>Total</dt>
              <dd>{money(order.total)}</dd>
            </div>
          </dl>
        </div>

        <footer className={styles.footer}>
          <p>This is a computer-generated invoice and needs no signature.</p>
          <p>
            {store.legalName}, {store.registeredOffice}. Client services {store.clientServices.phone}, {store.clientServices.email}. Grievance
            Officer: {store.grievanceOfficer.name}, {store.grievanceOfficer.email}.
          </p>
        </footer>
      </article>
    </>
  )
}
