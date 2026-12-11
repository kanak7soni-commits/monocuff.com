import Image from 'next/image'
import Link from 'next/link'
import type { ReactNode } from 'react'
import type { Paise } from '@/lib/money'
import type { Totals } from '@/lib/pricing'
import { Price } from '@/ui/Price'
import styles from './OrderSummary.module.css'

/** One item in an order summary. A bag line (CartLineView) and an order line both fit it. */
export interface SummaryLine {
  id: number | string
  name: string
  /** "in double-faced wool" */
  fabricLine: string
  colourName: string
  /** "Size S (UK 8)", "Size 40", "One size" (from sizeLabel in src/lib/sizes). */
  sizeLabel: string
  quantity: number
  unitPrice: Paise
  /** Defaults to unitPrice × quantity. */
  lineTotal?: Paise
  /** The product page; the name links to it when given. */
  href?: string
  image: { src: string; alt: string; width?: number; height?: number }
}

export interface OrderSummaryProps<L extends SummaryLine = SummaryLine> {
  /** Default "Order summary". Customers never see the internal name for this panel. */
  heading?: string
  /** The heading level where the summary sits: 3 inside a drawer (default 2). */
  headingLevel?: 2 | 3
  lines: L[]
  /** From totals() in src/lib/pricing: the single source of every figure shown. */
  totals: Totals
  /** "Delivery, arrives Thursday 29 October". Default "Delivery". */
  deliveryLabel?: string
  /** Adds the "Gift wrap and card: Free" row. */
  giftWrap?: boolean
  /**
   * Editable rows (the bag): each line is drawn by `renderLine`, normally a BagLine with its
   * quantity stepper, instead of the read-only row with "Qty 1".
   */
  editable?: boolean
  renderLine?: (line: L) => ReactNode
  /** Under the totals, inside the panel (for example "Redeem a gift card" on the checkout). */
  footer?: ReactNode
  /** One more line under "Includes GST of ₹…", such as "Paid in full by UPI" on the confirmation. */
  note?: ReactNode
  /** Id of the heading; give one when a page shows two summaries. */
  id?: string
  className?: string
}

/** Amounts are shown without paise (DESIGN.md §12): the GST inside a total is rounded to the rupee. */
function wholeRupees(amount: Paise): Paise {
  return Math.round(amount / 100) * 100
}

/** "Ink, size S (UK 8)" from the colour and the size label. */
export function lineDetail(line: Pick<SummaryLine, 'colourName' | 'sizeLabel'>): string {
  const size = line.sizeLabel.charAt(0).toLowerCase() + line.sizeLabel.slice(1)
  return `${line.colourName}, ${size}`
}

export function itemCountLabel(count: number): string {
  return count === 1 ? '1 item' : `${count} items`
}

/**
 * The order summary (internally "the docket"): item rows, a perforation, then Subtotal,
 * Delivery and Gift wrap, the Total, "Includes GST of ₹…" and the no-cost EMI line. Poplin,
 * no shadow and no order number. Safe in Server Components (no hooks); in a Client Component
 * it can take `renderLine` for editable bag rows.
 */
export function OrderSummary<L extends SummaryLine>({
  heading = 'Order summary',
  headingLevel = 2,
  lines,
  totals,
  deliveryLabel = 'Delivery',
  giftWrap = false,
  editable = false,
  renderLine,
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

      <div className={styles.perforation} aria-hidden="true" />

      <dl className={styles.totals}>
        <div className={styles.row}>
          <dt>Subtotal</dt>
          <dd>
            <Price amount={totals.subtotal} size="sm" className={styles.amount} />
          </dd>
        </div>
        <div className={`${styles.row} ${styles.muted}`}>
          <dt>{deliveryLabel}</dt>
          <dd>
            <Price amount={totals.deliveryFee} size="sm" className={styles.amount} />
          </dd>
        </div>
        {giftWrap ? (
          <div className={`${styles.row} ${styles.muted}`}>
            <dt>Gift wrap and card</dt>
            <dd>
              <Price amount={0} size="sm" className={styles.amount} />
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
      <p className={styles.notes}>
        <span>
          Includes GST of <Price amount={wholeRupees(totals.tax)} size="sm" className={styles.inline} />
        </span>
        {totals.emiFrom ? (
          <span>
            No-cost EMI from <Price amount={totals.emiFrom} size="sm" className={styles.inline} /> a month on select credit cards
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
  const name = <span className={styles.name}>{line.name}</span>
  return (
    <div className={styles.line}>
      <Image src={line.image.src} alt={line.image.alt} width={64} height={80} sizes="64px" className={styles.image} />
      <div className={styles.text}>
        {line.href ? (
          <Link href={line.href} className={styles.nameLink}>
            {name}
          </Link>
        ) : (
          name
        )}
        <span className={styles.fabric}>{line.fabricLine}</span>
        <span className={styles.meta}>{lineDetail(line)}</span>
        <span className={styles.meta}>
          Qty <span className="num">{line.quantity}</span>
        </span>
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
