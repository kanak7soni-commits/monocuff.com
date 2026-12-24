import Image from 'next/image'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { cropStyle } from '@/lib/images'
import type { Paise } from '@/lib/money'
import type { Totals } from '@/lib/pricing'
import { itemReturnsNote } from '@/lib/return-terms'
import { Price } from '@/ui/Price'
import { Typeset } from '@/ui/Typeset'
import styles from './OrderSummary.module.css'

/** One item in an order summary. A bag line (CartLineView) and an order line both fit it. */
export interface SummaryLine {
  id: number | string
  name: string
  /** "in Oxford cotton" */
  fabricLine: string
  colourName: string
  /** "Size S (38)", "Size 4XL", "One size" (from sizeLabel in src/lib/sizes). */
  sizeLabel: string
  quantity: number
  unitPrice: Paise
  /** Defaults to unitPrice × quantity. */
  lineTotal?: Paise
  /** The product page; the name links to it when given. */
  href?: string
  image: { src: string; alt: string; width?: number; height?: number; position?: string }
  /** Sold as not returnable: said under the item. */
  noReturns?: boolean
  exchangeOnly?: boolean
}

export interface OrderSummaryProps<L extends SummaryLine = SummaryLine> {
  /** Default "Order summary". Customers never see the internal name for this panel. */
  heading?: string
  /** The heading level where the summary sits: 3 inside a drawer (default 2). */
  headingLevel?: 2 | 3
  lines: L[]
  /** From totals() in src/lib/pricing: the single source of every figure shown. */
  totals: Totals
  /** What the discount's row says ("Any 2 shirts for ₹1,799", "Code WELCOME10"); the row shows only when `totals` hold a discount. Free delivery is said under Delivery instead. Default "Discount". */
  discountLabel?: string | null
  /** "Delivery, arrives Thursday 29 October". Default "Delivery". */
  deliveryLabel?: string
  /**
   * Editable rows (the bag): each line is drawn by `renderLine`, normally a BagLine with its
   * quantity stepper, instead of the read-only row with "Qty 1".
   */
  editable?: boolean
  renderLine?: (line: L) => ReactNode
  /**
   * Says how much more makes standard delivery free ("Add ₹150 more for free delivery.") while the
   * goods are below the threshold, in a polite live region (the bag, its drawer and checkout).
   */
  freeDeliveryProgress?: boolean
  /** After that sentence, until when the offer that would make it free is valid ("Offer valid until Saturday 26 December."). */
  freeDeliveryEnds?: string | null
  /** What one or two more items would save ("Add 1 more to get any 2 shirts for ₹1,799."), in the same kind of live region; null or empty when nothing would. Leave out where the bag is not open to change. */
  offerProgress?: string | null
  /** Under the totals, inside the panel. */
  footer?: ReactNode
  /** One more line under "Includes GST of ₹…": until when the offer that applies is valid (the bag, checkout), "Paid in full by UPI" (the confirmation). */
  note?: ReactNode
  /** Id of the heading; give one when a page shows two summaries. */
  id?: string
  className?: string
}

/** Amounts are shown without paise (DESIGN.md §12): the GST inside a total is rounded to the rupee. */
function wholeRupees(amount: Paise): Paise {
  return Math.round(amount / 100) * 100
}

/** "Sky, size S (38)" from the colour and the size label. */
export function lineDetail(line: Pick<SummaryLine, 'colourName' | 'sizeLabel'>): string {
  const size = line.sizeLabel.charAt(0).toLowerCase() + line.sizeLabel.slice(1)
  return `${line.colourName}, ${size}`
}

export function itemCountLabel(count: number): string {
  return count === 1 ? '1 item' : `${count} items`
}

/**
 * The order summary (internally "the docket"): item rows, a perforation, then Subtotal, the discount
 * when there is one, Delivery (Free, with the discount that made it so, or its fee), the cash on
 * delivery fee when there is one, the Total and "Includes GST of ₹…" (the fees' GST included). Poplin, no shadow and no order number. Safe in Server Components (no hooks); in a Client Component
 * it can take `renderLine` for editable bag rows.
 */
export function OrderSummary<L extends SummaryLine>({
  heading = 'Order summary',
  headingLevel = 2,
  lines,
  totals,
  discountLabel,
  deliveryLabel = 'Delivery',
  editable = false,
  renderLine,
  freeDeliveryProgress = false,
  freeDeliveryEnds,
  offerProgress,
  footer,
  note,
  id,
  className,
}: OrderSummaryProps<L>) {
  const Heading = headingLevel === 3 ? 'h3' : 'h2'
  const headingId = id ?? `order-summary-${headingLevel}`

  return (
    <section aria-labelledby={headingId} className={className ? `${styles.summary} ${className}` : styles.summary}>
      <div className={styles.head}>
        <Heading id={headingId} className={styles.heading}>
          {heading}
        </Heading>
        <span className={styles.count}>{itemCountLabel(totals.itemCount)}</span>
      </div>

      {lines.length > 0 ? (
        <ul className={styles.lines} aria-label="Items">
          {lines.map((line) => (
            <li key={line.id} className={styles.lineItem}>
              {editable && renderLine ? renderLine(line) : <SummaryRow line={line} />}
            </li>
          ))}
        </ul>
      ) : null}

      <div className={styles.sum}>
        <div className={styles.perforation} aria-hidden="true" />
        <dl className={styles.totals}>
          <div className={styles.row}>
            <dt>Subtotal</dt>
            <dd>
              <Price amount={totals.subtotal} size="sm" className={styles.amount} />
            </dd>
          </div>
          {totals.discount > 0 ? (
            <div className={styles.row}>
              <dt>
                <Typeset text={discountLabel || 'Discount'} />
              </dt>
              <dd>
                <Price amount={-totals.discount} size="sm" className={styles.amount} />
              </dd>
            </div>
          ) : null}
          <div className={`${styles.row} ${styles.muted}`}>
            <dt>
              {deliveryLabel}
              {totals.deliveryDiscount > 0 && discountLabel ? (
                <span className={styles.why}>
                  <Typeset text={discountLabel} />
                </span>
              ) : null}
            </dt>
            <dd>
              {/* Free when it costs nothing (DESIGN.md §13). */}
              <Price amount={totals.deliveryFee} size="sm" className={styles.amount} />
            </dd>
          </div>
          {totals.codFee > 0 ? (
            <div className={`${styles.row} ${styles.muted}`}>
              <dt>Cash on delivery fee</dt>
              <dd>
                <Price amount={totals.codFee} size="sm" className={styles.amount} />
              </dd>
            </div>
          ) : null}

          <div className={`${styles.row} ${styles.total}`}>
            <dt>Total</dt>
            <dd>
              <Price amount={totals.total} className={styles.totalAmount} />
            </dd>
          </div>
        </dl>
      </div>
      {freeDeliveryProgress ? (
        // Always in the page, so a change of quantity that crosses the threshold is read out, and
        // read out whole (aria-atomic: not just the amount that changed). Once delivery is free the
        // line says so to screen readers only, the row above already showing Free: a removal alone
        // is not announced. Nothing is said on arrival, a live region speaking only of changes.
        <p className={styles.progress} aria-live="polite" aria-atomic="true">
          {totals.freeDeliveryShortfall > 0 ? (
            <>
              Add <Price amount={totals.freeDeliveryShortfall} size="sm" className={styles.inline} /> more for free delivery.{freeDeliveryEnds ? ` ${freeDeliveryEnds}` : null}
            </>
          ) : totals.itemCount > 0 && totals.deliveryFee === 0 ? (
            <span className="visually-hidden">Your order qualifies for free delivery.</span>
          ) : null}
        </p>
      ) : null}
      {offerProgress === undefined ? null : (
        <p className={styles.progress} aria-live="polite" aria-atomic="true">
          {offerProgress ? <Typeset text={offerProgress} /> : null}
        </p>
      )}
      <p className={styles.notes}>
        {totals.tax ? (
          <span>
            Includes GST of <Price amount={wholeRupees(totals.tax)} size="sm" className={styles.inline} />
          </span>
        ) : null}
        {note ? <span>{note}</span> : null}
      </p>

      {footer ? <div className={styles.footer}>{footer}</div> : null}
    </section>
  )
}

/** A read-only item row: image, name, fabric, colour and size, quantity, line price. */
function SummaryRow({ line }: { line: SummaryLine }) {
  const total = line.lineTotal ?? line.unitPrice * line.quantity
  const name = (
    <span className={styles.name}>
      <Typeset text={line.name} />
    </span>
  )
  return (
    <div className={styles.line}>
      <Image src={line.image.src} style={cropStyle(line.image)} alt={line.image.alt} width={64} height={80} sizes="64px" className={styles.image} />
      <div className={styles.text}>
        {line.href ? (
          <Link href={line.href} className={styles.nameLink}>
            {name}
          </Link>
        ) : (
          name
        )}
        <span className={styles.fabric}>
          <Typeset text={line.fabricLine} />
        </span>
        <span className={styles.meta}>
          <Typeset text={lineDetail(line)} />
        </span>
        <span className={styles.meta}>
          Qty <span className="num">{line.quantity}</span>
        </span>
        {itemReturnsNote(line) ? <span className={styles.meta}>{itemReturnsNote(line)}</span> : null}
      </div>
      <div className={styles.prices}>
        <Price amount={total} />
        {line.quantity > 1 ? (
          <span className={styles.each}>
            <Price amount={line.unitPrice} size="sm" className={styles.inline} /> each
          </span>
        ) : null}
      </div>
    </div>
  )
}
