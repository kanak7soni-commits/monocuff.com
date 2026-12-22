import Link from 'next/link'
import { formatFullDate } from '@/lib/dates'
import { amountInWords, invoiceNumber, isInterState, orderSeller } from '@/lib/invoice'
import { orderDiscountLabel, paymentMethodName } from '@/lib/order-summary'
import { stateByCode } from '@/lib/states'
import { formatInvoiceAmount, halfRate, invoiceRows, orderFees } from '@/lib/tax-invoice'
import { formatMobile } from '@/server/auth'
import type { AddressSnapshot } from '@/server/db/schema'
import type { OrderView } from '@/server/orders'
import { brandOf } from '@/lib/site/settings'
import { getSettings } from '@/server/site'
import { Selvedge } from '@/ui/Selvedge'
import { Typeset } from '@/ui/Typeset'
import { Wordmark } from '@/ui/Wordmark'
import { PrintButton } from './PrintButton'
import styles from './invoice.module.css'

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

/** What the invoice is drawn from: an order with its lines and payments (the shop's OrderView, or the office's read of it). */
export type InvoiceOrder = Pick<
  OrderView,
  | 'number'
  | 'status'
  | 'placedAt'
  | 'createdAt'
  | 'placeOfSupply'
  | 'billingAddress'
  | 'shippingAddress'
  | 'gstin'
  | 'mobile'
  | 'email'
  | 'paymentMethod'
  | 'deliveryMethod'
  | 'deliveryFee'
  | 'deliveryFeeTax'
  | 'codFee'
  | 'codFeeTax'
  | 'feeGstRate'
  | 'cgst'
  | 'sgst'
  | 'igst'
  | 'total'
  | 'discountCode'
  | 'discountLabel'
  | 'seller'
> & {
  lines: readonly Pick<OrderView['lines'][number], 'name' | 'fabricLine' | 'colourName' | 'sizeLabel' | 'hsn' | 'quantity' | 'unitPrice' | 'discount' | 'taxable' | 'tax' | 'gstRate'>[]
  payments: readonly Pick<OrderView['payments'][number], 'status' | 'providerRef'>[]
}

/**
 * The GST tax invoice for an order, with the way back (`back`) and Print above it. Shared by the
 * customer's page (/invoice/SF-0396) and the office's copy (/admin/orders/SF-0396/invoice).
 *
 * The seller (legal name, registered office, GSTIN and its state) is the one kept with the order
 * when it was placed, so a GSTIN changed later in the office never rewrites an invoice; an order
 * placed before sellers were kept names the starting content's (src/theme/store.ts), which every
 * deployment stores with it (scripts/setup-db.ts). The store's name and the ways to
 * reach customer care are the live settings.
 */
export async function TaxInvoice({ order, back }: { order: InvoiceOrder; back: string }) {
  const settings = await getSettings()
  const { contact } = settings
  const sold = orderSeller(order)
  const placed = order.placedAt ?? order.createdAt
  const interState = isInterState(order, sold)
  const supply = stateByCode(order.placeOfSupply)
  const seller = stateByCode(sold.stateCode)
  const billing = order.billingAddress ?? order.shippingAddress
  const paid = order.payments.find((p) => p.status === 'captured')
  const { rows, totals } = invoiceRows({
    lines: order.lines.map((l) => ({
      description: l.name,
      detail: `${l.fabricLine.replace(/^in /, '')}, ${l.colourName}, ${l.sizeLabel.charAt(0).toLowerCase()}${l.sizeLabel.slice(1)}`,
      hsn: l.hsn,
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      discount: l.discount,
      taxable: l.taxable,
      tax: l.tax,
      gstRate: l.gstRate,
    })),
    fees: orderFees(order),
    interState,
    cgst: order.cgst,
  })
  const discount = orderDiscountLabel(order)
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
              <Wordmark brand={brandOf(settings)} named />
            </p>
            <p className={styles.address}>
              <strong>{sold.legalName}</strong>
              <br />
              {sold.registeredOffice}
              <br />
              GSTIN {sold.gstin}
              <br />
              {sold.cin ? (
                <>
                  CIN {sold.cin}
                  <br />
                </>
              ) : null}
              State {seller?.name}, code <span className="num">{sold.stateCode}</span>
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
                {discount ? <th scope="col">Discount</th> : null}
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
                  {discount ? <td>{money(row.discount)}</td> : null}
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
            {discount ? (
              <p className={styles.small}>
                Discount: <Typeset text={discount} />. The discount column is before GST.
              </p>
            ) : null}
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
            {sold.legalName}, {sold.registeredOffice}. Customer care {contact.clientServices.phone}, {contact.clientServices.email}. Grievance
            Officer: {contact.grievanceOfficer.name}, {contact.grievanceOfficer.email}.
          </p>
        </footer>
      </article>
    </>
  )
}
