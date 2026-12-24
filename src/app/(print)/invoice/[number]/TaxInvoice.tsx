import { Fragment } from 'react'
import Link from 'next/link'
import { streetLines, townAndState } from '@/lib/address'
import { formatFullDate } from '@/lib/dates'
import { refundReasonLabel } from '@/lib/admin-orders'
import { amountInWords } from '@/lib/invoice'
import { paidOnDelivery } from '@/lib/office-orders'
import { orderDiscountLabel, paidBy } from '@/lib/order-summary'
import { stateByCode } from '@/lib/states'
import { formatInvoiceAmount, halfRate, orderInvoice } from '@/lib/tax-invoice'
import { formatMobile } from '@/server/auth'
import type { AddressSnapshot } from '@/server/db/schema'
import type { CreditNote } from '@/server/invoices'
import type { OrderView } from '@/server/orders'
import { brandOf } from '@/lib/site/settings'
import { getSettings } from '@/server/site'
import { Selvedge } from '@/ui/Selvedge'
import { Typeset } from '@/ui/Typeset'
import { Wordmark } from '@/ui/Wordmark'
import { PrintButton } from './PrintButton'
import styles from './invoice.module.css'

export function Address({ a, gstin }: { a: AddressSnapshot; gstin?: string | null }) {
  return (
    <p className={styles.address}>
      <strong>{a.fullName}</strong>
      <br />
      {streetLines(a).map((line, i) => (
        <Fragment key={line}>
          {i ? <br /> : null}
          {line}
        </Fragment>
      ))}
      {a.landmark ? (
        <>
          <br />
          Landmark: {a.landmark}
        </>
      ) : null}
      {streetLines(a).length ? <br /> : null}
      {townAndState(a)} {a.pin ? <span className="num">{a.pin}</span> : null}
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
  | 'discount'
  | 'discountCode'
  | 'discountLabel'
  | 'seller'
  | 'invoiceNumber'
  | 'invoicedAt'
  | 'invoiceDetails'
> & {
  lines: readonly Pick<OrderView['lines'][number], 'name' | 'fabricLine' | 'colourName' | 'sizeLabel' | 'hsn' | 'quantity' | 'unitPrice' | 'discount' | 'taxable' | 'tax' | 'gstRate'>[]
  payments: readonly Pick<OrderView['payments'][number], 'status' | 'amount' | 'providerRef' | 'collectedAs'>[]
}

/**
 * The GST tax invoice for an order, with the way back (`back`) and Print above it. Shared by the
 * customer's page (/invoice/SF-0396) and the office's copy (/admin/orders/SF-0396/invoice).
 *
 * With `credit` it is that credit note instead: the same sheet, for what it takes off the invoice.
 */
export function TaxInvoice({ order, credit, back }: { order: InvoiceOrder; credit?: CreditNote; back: string }) {
  return (
    <>
      <div className={styles.toolbar}>
        <Link href={back} className={styles.back}>
          Back to order {order.number}
        </Link>
        <noscript>
          <style>{'[data-print-button]{display:none}'}</style>
          <p className={styles.noscript}>
            Use your browser&rsquo;s Print command to print this {credit ? 'credit note' : 'invoice'} or save it as a PDF.
          </p>
        </noscript>
        <PrintButton />
      </div>
      <InvoiceSheet order={order} credit={credit} />
    </>
  )
}

/**
 * The document itself, one sheet: alone under its bar (TaxInvoice), or one of several on the office's
 * GST invoices page (/admin/orders/invoices), so an order's invoice is the same wherever it is printed.
 *
 * The seller (legal name, registered office, GSTIN and its state) is the one kept with the order
 * when it was placed, so a GSTIN changed later in the office never rewrites an invoice; an order
 * placed before sellers were kept names the starting content's (src/theme/store.ts), which every
 * deployment stores with it (scripts/setup-db.ts). The number, the date and the lines set in Settings
 * are the invoice's own (src/server/invoices.ts). The store's name and the ways to reach customer
 * care are the live settings.
 */
export async function InvoiceSheet({ order, credit }: { order: InvoiceOrder; credit?: CreditNote }) {
  const settings = await getSettings()
  const { contact } = settings
  const placed = order.placedAt ?? order.createdAt
  const invoice = orderInvoice(order, order.lines)
  const { seller: sold, interState } = invoice
  const { rows, totals } = credit
    ? { rows: credit.rows, totals: { taxable: credit.taxable, cgst: credit.cgst, sgst: credit.sgst, igst: credit.igst, total: credit.amount } }
    : invoice
  const issued = credit?.issuedAt ?? order.invoicedAt ?? placed
  const details = (credit ? credit.details : order.invoiceDetails) ?? {}
  const supply = stateByCode(order.placeOfSupply)
  const seller = stateByCode(sold.stateCode)
  const billing = order.billingAddress ?? order.shippingAddress
  // A cash on delivery order that came to ₹0 is delivered with nothing collected.
  const paid = order.payments.find((p) => p.status === 'captured' && p.amount > 0)
  // Free delivery takes nothing off the goods: the fee is not charged, so it is not on the invoice.
  const discount = credit || !order.discount ? null : orderDiscountLabel(order)
  const what = credit ? 'credit note' : 'invoice'
  // Several can stand on one page.
  const id = credit?.number ?? order.number
  const payment = credit
    ? `Reason: ${refundReasonLabel(credit.reason).toLowerCase()}.`
    : order.status === 'cancelled'
      ? 'The order was cancelled, and a credit note issued against this invoice.'
      : !order.total && !paid
        ? 'No payment is due.'
        : order.paymentMethod === 'cod'
          ? order.status === 'delivered'
            ? `Paid ${paidOnDelivery(order.payments)}.`
            : 'To be paid in cash on delivery.'
          : `Paid ${paidBy(order.paymentMethod)} on ${formatFullDate(placed)}${paid?.providerRef ? `, payment reference ${paid.providerRef}` : ''}.`
  const money = (amount: number) => <span className="price">{formatInvoiceAmount(amount)}</span>

  return (
    <article className={styles.sheet} aria-labelledby={`${id}-title`}>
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
            {details.pan ? (
              <>
                PAN {details.pan}
                <br />
              </>
            ) : null}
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
          <h1 id={`${id}-title`} className={styles.title}>
            {credit ? 'Credit note' : 'Tax invoice'}
          </h1>
          {/* The customer's copy is marked so (CGST Rules, rule 48). */}
          {credit ? null : <p className={styles.copyMark}>Original for recipient</p>}
          <dl className={styles.metaList}>
            <div>
              <dt>{credit ? 'Credit note number' : 'Invoice number'}</dt>
              <dd>{credit?.number ?? order.invoiceNumber}</dd>
            </div>
            <div>
              <dt>{credit ? 'Credit note date' : 'Invoice date'}</dt>
              <dd>{formatFullDate(issued)}</dd>
            </div>
            {credit ? (
              <div>
                <dt>Against tax invoice</dt>
                <dd>
                  {order.invoiceNumber}
                  {order.invoicedAt ? `, ${formatFullDate(order.invoicedAt)}` : null}
                </dd>
              </div>
            ) : null}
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

      <div className={styles.parties}>
        <div>
          <h2 className={styles.label}>Billed to</h2>
          <Address a={billing} gstin={order.gstin} />
        </div>
        <div>
          {/* A sale handed over at a stall was made without an address. */}
          <h2 className={styles.label}>{order.shippingAddress.line1 ? 'Delivery address' : 'Contact details'}</h2>
          {order.shippingAddress.line1 ? <Address a={order.shippingAddress} /> : null}
          <p className={styles.small}>
            Mobile <span className="num">{formatMobile(order.mobile)}</span>
            {order.email ? (
              <>
                <br />
                {order.email}
              </>
            ) : null}
          </p>
        </div>
      </div>

      <div className={styles.tableWrap} role="region" aria-label={`Items on ${what} ${credit?.number ?? order.invoiceNumber}`} tabIndex={0}>
        <table className={styles.table}>
          <caption className="visually-hidden">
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
                {/* A credit note for part of the price, with no item returned, counts no pieces. */}
                <td className="num">{row.quantity || null}</td>
                <td>{row.quantity ? money(row.unitTaxable) : null}</td>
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
        <div className={styles.sums}>
          <div className={styles.words}>
            <h2 className={styles.label}>Amount in words</h2>
            <p>{amountInWords(totals.total)}</p>
            <p className={styles.small}>
              {payment} {credit ? 'Amounts' : 'Prices'} include GST.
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
            {order.deliveryFee || credit ? null : (
              <div>
                <dt>Delivery</dt>
                <dd>Free</dd>
              </div>
            )}
            <div className={styles.grand}>
              <dt>Total</dt>
              <dd>{money(totals.total)}</dd>
            </div>
          </dl>
        </div>
      </div>

      <div>
        <div className={details.signatory ? `${styles.last} ${styles.signed}` : styles.last}>
          {details.signatory ? (
            <div className={styles.signature}>
              <p>For {sold.legalName}</p>
              <p className={styles.signHere}>{details.signatory}</p>
              <p className={styles.small}>Authorised signatory</p>
            </div>
          ) : null}
          <footer className={styles.footer}>
            {details.note ? (
              <p>
                <Typeset text={details.note} />
              </p>
            ) : null}
            {details.signatory ? null : <p>This is a computer-generated {what} and needs no signature.</p>}
            <p>
              {sold.legalName}, {sold.registeredOffice}. Customer care {contact.clientServices.phone}, {contact.clientServices.email}. Grievance
              Officer: {contact.grievanceOfficer.name}, {contact.grievanceOfficer.email}.
            </p>
          </footer>
        </div>
      </div>
    </article>
  )
}
