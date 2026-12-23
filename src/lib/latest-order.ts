/**
 * "Your latest order" under "You are signed in" (SignIn board): the first piece, the order number
 * with the day it was placed, and where the parcel is. Pure: pass `now` for "today".
 */

import { formatDayMonth, formatFullDate, istParts } from './dates'
import { DELIVERY_DELAYED, deliveryHeadline, NOT_DELIVERED, statusSentence, type OrderStatus } from './order-status'
import type { ParcelState } from './parcels'

export interface LatestOrderInput {
  number: string
  status: OrderStatus
  placedAt: Date | null
  createdAt: Date
  estimatedDelivery: string
  deliveredAt: Date | null
  outOn?: Date | null
  parcel?: ParcelState | null
  lines: readonly { name: string; colourName: string; sizeLabel: string; quantity: number }[]
}

export interface LatestOrderNote {
  number: string
  /** "The Oxford Shirt in Sky, size M (40)", with "and 1 more item" when there are others. */
  item: string
  /** "Order SF-0396, placed 21 October. Arrives Tuesday 27 October." */
  meta: string
  href: string
  /** "Track this order" while it is on its way, "View this order" once delivered. */
  linkLabel: string
}

/** The order to show: the newest one that was not cancelled (orders newest first). */
export function pickLatestOrder<T extends { status: OrderStatus }>(orders: readonly T[]): T | null {
  return orders.find((o) => o.status !== 'cancelled' && o.status !== 'pending_payment') ?? null
}

export function latestOrderNote(order: LatestOrderInput, now: Date = new Date()): LatestOrderNote | null {
  const [first, ...rest] = order.lines
  if (!first) return null
  const size = first.sizeLabel.charAt(0).toLowerCase() + first.sizeLabel.slice(1)
  const others = rest.reduce((n, l) => n + l.quantity, 0) + (first.quantity - 1)
  const item = `${first.name} in ${first.colourName}, ${size}${others > 0 ? `, and ${others} more ${others === 1 ? 'item' : 'items'}` : ''}`

  const placed = order.placedAt ?? order.createdAt
  const placedLabel = istParts(placed).year === istParts(now).year ? formatDayMonth(placed) : formatFullDate(placed)
  const state = { status: order.status, estimatedDelivery: order.estimatedDelivery, deliveredAt: order.deliveredAt, outOn: order.outOn, parcel: order.parcel }
  const headline = deliveryHeadline(state, now)
  // "Delivery delayed" and "Delivery not completed" alone say too little: the whole sentence, as the account gives it.
  const progress = headline === DELIVERY_DELAYED || headline === NOT_DELIVERED ? statusSentence(state, now) : `${headline}.`

  return {
    number: order.number,
    item,
    meta: `Order ${order.number}, placed ${placedLabel}. ${progress}`,
    href: `/account/orders/${order.number}`,
    linkLabel: order.status === 'delivered' ? 'View this order' : 'Track this order',
  }
}
