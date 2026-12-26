import type { ReactNode } from 'react'
import styles from './StatusChip.module.css'

/**
 * The office's status chips. One vocabulary for every list and page: an order, its payment, a
 * return, a size's stock, a product, a refund, a staff account. The label always says the status
 * in words; the tone only helps the eye.
 *
 * Tones: `attention` (sky: waiting on the office, such as an order to pack), `positive`
 * (madras green: complete), `negative` (bengal red: failed, out of stock, refund due), `progress` (ink: in
 * transit), `neutral` (muted: no action needed).
 */

export type ChipTone = 'attention' | 'positive' | 'negative' | 'progress' | 'neutral'

const STATUSES = {
  order: {
    pending_payment: ['Awaiting payment', 'neutral'],
    confirmed: ['To pack', 'attention'],
    packed: ['Packed', 'attention'],
    shipped: ['Dispatched', 'progress'],
    out_for_delivery: ['Out for delivery', 'progress'],
    delivered: ['Delivered', 'positive'],
    cancelled: ['Cancelled', 'neutral'],
  },
  payment: {
    unpaid: ['Unpaid', 'neutral'],
    pending: ['Payment pending', 'neutral'],
    paid: ['Paid', 'positive'],
    failed: ['Payment failed', 'negative'],
    refunded: ['Refunded', 'neutral'],
    partially_refunded: ['Partially refunded', 'neutral'],
    cash_on_delivery: ['Cash on delivery', 'neutral'],
    refund_due: ['Refund due', 'negative'],
  },
  /** One payment attempt (an order can have several: a declined card, then UPI). */
  attempt: {
    created: ['Started', 'neutral'],
    pending: ['Pending', 'neutral'],
    captured: ['Paid', 'positive'],
    failed: ['Declined', 'negative'],
    cancelled: ['Cancelled', 'neutral'],
    expired: ['Expired', 'neutral'],
    refund_due: ['Refund due', 'negative'],
  },
  return: {
    requested: ['Requested', 'attention'],
    pickup_scheduled: ['Pickup scheduled', 'attention'],
    picked_up: ['Picked up', 'progress'],
    received: ['Received', 'attention'],
    refunded: ['Refunded', 'positive'],
    exchanged: ['Exchanged', 'positive'],
    closed: ['Closed', 'neutral'],
    cancelled: ['Cancelled', 'neutral'],
  },
  stock: {
    in_stock: ['In stock', 'positive'],
    low: ['Low stock', 'attention'],
    sold_out: ['Out of stock', 'negative'],
  },
  product: {
    draft: ['Draft', 'neutral'],
    active: ['Published', 'positive'],
    archived: ['Archived', 'neutral'],
  },
  refund: {
    pending: ['Due', 'attention'],
    processed: ['Paid', 'positive'],
  },
  staff: {
    active: ['Active', 'positive'],
    inactive: ['Deactivated', 'neutral'],
  },
  /** A message to a customer (`messageState`, src/lib/admin-messages.ts). */
  message: {
    sent: ['Sent', 'positive'],
    waiting: ['Waiting', 'attention'],
    failed: ['Failed', 'negative'],
    unsent: ['Not sent', 'neutral'],
  },
} as const satisfies Record<string, Record<string, readonly [string, ChipTone]>>

export type StatusKind = keyof typeof STATUSES
export type StatusOf<K extends StatusKind> = keyof (typeof STATUSES)[K]

/** The label and tone of a status ("To pack", attention). Unknown statuses read as they are, in neutral. */
export function statusChip<K extends StatusKind>(kind: K, status: StatusOf<K> | (string & {})): { label: string; tone: ChipTone } {
  const entry = (STATUSES[kind] as Record<string, readonly [string, ChipTone]>)[status as string]
  if (entry) return { label: entry[0], tone: entry[1] }
  const words = String(status).replace(/_/g, ' ')
  return { label: words.charAt(0).toUpperCase() + words.slice(1), tone: 'neutral' }
}

/** Every status of a kind with its label, in order: for filter menus ("Status: To pack"). */
export function statusOptions<K extends StatusKind>(kind: K): { value: StatusOf<K>; label: string }[] {
  return Object.entries(STATUSES[kind]).map(([value, [label]]) => ({ value: value as StatusOf<K>, label }))
}

/** Stock in words for a size: out of stock at 0 or below, low at the office's number or fewer (Settings, Policies). */
export function stockStatus(stock: number, lowAt: number): StatusOf<'stock'> {
  if (stock <= 0) return 'sold_out'
  return stock <= lowAt ? 'low' : 'in_stock'
}

export interface StatusChipProps<K extends StatusKind> {
  kind: K
  status: StatusOf<K> | (string & {})
  className?: string
}

export function StatusChip<K extends StatusKind>({ kind, status, className }: StatusChipProps<K>) {
  const { label, tone } = statusChip(kind, status)
  return (
    <Chip tone={tone} className={className}>
      {label}
    </Chip>
  )
}

/** A chip with its own words, for statuses outside the vocabulary ("Express"). */
export function Chip({ tone = 'neutral', children, className }: { tone?: ChipTone; children: ReactNode; className?: string }) {
  return (
    <span className={[styles.chip, styles[tone], className].filter(Boolean).join(' ')} data-tone={tone}>
      <span className={styles.mark} aria-hidden="true" />
      {children}
    </span>
  )
}

/** A return's status in words: one the customer sends themselves has no pickup. It is waited for, and here once its items are to be checked again. */
export function returnStatus(ret: { status: StatusOf<'return'>; sentBy: 'pickup' | 'customer' }): { label: string; tone: ChipTone } {
  if (ret.sentBy === 'customer') {
    if (ret.status === 'requested' || ret.status === 'pickup_scheduled') return { label: 'Awaiting the parcel', tone: 'attention' }
    if (ret.status === 'picked_up') return { label: 'To be checked', tone: 'attention' }
  }
  return statusChip('return', ret.status)
}

export function ReturnChip({ ret }: { ret: Parameters<typeof returnStatus>[0] }) {
  const { label, tone } = returnStatus(ret)
  return <Chip tone={tone}>{label}</Chip>
}
