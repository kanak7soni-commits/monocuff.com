import 'server-only'

import Image from 'next/image'
import type { ReactNode } from 'react'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { formatDayMonth, formatFullDate, istParts } from '@/lib/dates'
import { formatINR, type Paise } from '@/lib/money'
import { lineDetail } from '@/ui/OrderSummary'
import { signInHref } from '@/lib/sign-in'
import type { PaidWith } from '@/server/account'
import { formatMobile } from '@/server/auth'
import { getSignedInUser } from '@/server/session'
import { deliveryCodeWords } from '@/ui/ParcelWords'
import { Price } from '@/ui/Price'
import { Typeset } from '@/ui/Typeset'
import type { AccountOrder } from './orders-data'
import styles from './account.module.css'

/**
 * Helpers shared by the account pages. Server-only: they read the session.
 */

export interface AccountUser {
  id: string
  name: string | null
  firstName: string | null
  email: string | null
  mobile: string | null
  /** "+91 98200 41873" */
  mobileShown: string | null
}

/**
 * The signed-in customer, or a redirect to /sign-in that returns to `next` afterwards. Call it
 * inside a Suspense boundary: once the page has started streaming the redirect is made in the
 * browser (and by a refresh tag without JavaScript).
 */
export async function requireAccount(next: string): Promise<AccountUser> {
  const user = await getSignedInUser()
  if (!user) redirect(signInHref(next))
  return {
    id: user.id,
    name: user.name,
    firstName: user.name?.trim().split(/\s+/)[0] || null,
    email: user.email,
    mobile: user.mobile,
    mobileShown: user.mobile ? formatMobile(user.mobile) : null,
  }
}

/** "The Oxford Shirt" → "Oxford Shirt", for "Return the Oxford Shirt" and "Oxford Shirt returned". */
export function shortName(name: string): string {
  return name.replace(/^The /, '')
}

/** The delivery code of an order on its way: the code, and where it is also sent, which is nowhere while no message can reach the customer. A courier's own goes to the mobile number (`mobile`) whatever the shop sends. */
export function orderCodeWords({ codeKind, deliveryCode, reach }: AccountOrder, mobile: string | null): ReactNode {
  return deliveryCodeWords({ kind: codeKind, code: deliveryCode, mobile: deliveryCode && !reach.mobile ? null : mobile, byEmail: reach.email && !reach.mobile })
}

/** Customer care about an order: a WhatsApp chat that opens with the order number already written, or a call while WhatsApp is not offered. */
export function helpHref({ whatsappHref, phoneHref }: CustomerCareLinks, orderNumber: string): string {
  return whatsappHref ? `${whatsappHref}?text=${encodeURIComponent(`Hello, I have a question about order ${orderNumber}.`)}` : phoneHref
}

/** The two ways to reach customer care, as derivedSettings gives them; `whatsappHref` is null while WhatsApp is not offered. */
export interface CustomerCareLinks {
  whatsappHref: string | null
  phoneHref: string
}

/** "2 October", or "3 June 2025" for an earlier year. */
export function placedLabel(date: Date, now = new Date()): string {
  return istParts(date).year === istParts(now).year ? formatDayMonth(date) : formatFullDate(date)
}

/** Where a refund goes: "your card ending 4417", "the UPI account you paid from", "your Stitchford credit" (the store's name now). */
export function refundDestination(paidWith: PaidWith | null, refundTo: 'original' | 'credit', storeName: string): string {
  if (refundTo === 'credit') return `your ${storeName} credit`
  switch (paidWith?.method) {
    case 'card':
      return paidWith.cardLast4 ? `your card ending ${paidWith.cardLast4}` : 'the card you paid with'
    case 'upi':
      return paidWith.upiId ? `the UPI account you paid from (${paidWith.upiId})` : 'the UPI account you paid from'
    case 'netbanking':
      return 'the bank account you paid from'
    case 'cod':
      return 'a UPI ID or bank account in your name'
    default:
      return 'your original payment method'
  }
}

/** An amount in running text, in the shop font: "₹12,800". */
export function Amount({ value }: { value: Paise }) {
  return <span className="price">{formatINR(value)}</span>
}

/** Product photographs are shown whole; fabric swatches and line drawings get the pinked edge. */
export function isSwatchImage(src: string): boolean {
  return src.startsWith('/images/fabrics/') || src.endsWith('.svg')
}

export interface LineItemData {
  id: number | string
  name: string
  fabricLine: string
  colourName: string
  sizeLabel: string
  quantity: number
  unitPrice: Paise
  image: { src: string; alt: string }
  /** The product page, while the piece is still sold. */
  href?: string | null
  /** Sold as not returnable. */
  noReturns?: boolean
  exchangeOnly?: boolean
}

/**
 * An item in an order, as on the Account board: the photograph (72 × 90, the images' 4:5), the name
 * in the house face with the fabric in italic, colour and size, quantity, and the price.
 */
export function LineItem({ line, size = 'md', children }: { line: LineItemData; size?: 'md' | 'sm'; children?: ReactNode }) {
  const [w, h] = size === 'md' ? [72, 90] : [64, 80]
  const name = (
    <span className={styles.lineName}>
      <Typeset text={line.name} />
    </span>
  )
  return (
    <div className={size === 'md' ? styles.line : `${styles.line} ${styles.lineSmall}`}>
      <Image
        src={line.image.src}
        alt={line.image.alt}
        width={w}
        height={h}
        sizes={`${w}px`}
        quality={75}
        className={isSwatchImage(line.image.src) ? `${styles.lineImage} ${styles.pinked}` : styles.lineImage}
      />
      <div className={styles.lineText}>
        {line.href ? (
          <Link href={line.href} className={styles.lineLink}>
            {name}
          </Link>
        ) : (
          name
        )}
        <span className={styles.lineFabric}>{line.fabricLine}</span>
        <span className={styles.lineMeta}>{lineDetail(line)}</span>
        <span className={styles.lineMeta}>
          Qty <span className="num">{line.quantity}</span>
        </span>
        {children}
      </div>
      <Price amount={line.unitPrice * line.quantity} className={styles.linePrice} />
    </div>
  )
}
