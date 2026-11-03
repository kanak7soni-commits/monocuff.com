import 'server-only'

import { addDays } from '@/lib/dates'
import { deliveryHeadline, statusSentence, timelineFor, type OrderStatus } from '@/lib/order-status'
import { offersSleeveAndHemAlterations } from '@/lib/product-page'
import type { TrackingEvent } from '@/lib/tracking'
import type { AccountReturn } from '@/server/account'
import { getProductForOrder, getProductSlugs } from '@/server/catalog'
import type { listOrdersForUser, OrderView } from '@/server/orders'
import { deliveredOn, returnsCloseOn, returnWindowOf } from '@/server/returns'
import { getSettings } from '@/server/site'
import type { LineItemData } from './shared'

/**
 * Turns the customer's orders into what the account pages show: each line with a link while the
 * piece is still sold, what can still be returned and until when, the delivery headline, the
 * tracking steps and whether a piece can be altered. Pure apart from cached catalogue reads.
 */

type ListedOrder = Awaited<ReturnType<typeof listOrdersForUser>>[number]
type AnyOrder = ListedOrder | OrderView

export interface AccountOrder {
  id: string
  number: string
  status: OrderStatus
  placedAt: Date
  total: number
  estimatedDelivery: string
  lines: (LineItemData & { orderLineId: number; productSlug: string })[]
  returns: AccountReturn[]
  /** Lines with something left to return, and how many. */
  returnable: { orderLineId: number; name: string; quantity: number }[]
  deliveredAt: Date | null
  /** The last day of the return window; null until delivered. */
  returnsCloseOn: Date | null
  /** Days it can be returned in after delivery: the window promised with the order (Settings, Policies when it was placed). */
  returnDays: number
  returnsOpen: boolean
  /** "Arrives Tuesday 27 October", "Delivered on Tuesday 6 October" */
  headline: string
  /** "Confirmed. Arrives Thursday 29 October." */
  sentence: string
  timeline: { events: TrackingEvent[]; upcoming: string[] | undefined } | null
  carrier: string | null
  awb: string | null
  deliveryCode: string | null
  /** The first piece that can be altered at the atelier, by name, or null. */
  alterable: string | null
  /** The first piece with complimentary sleeve and hem alterations (a coat or trousers), by name, or null. */
  sleeveAndHem: string | null
  /** Sleeve and hem alterations are complimentary until this day (30 days from delivery), or while on its way. */
  alterationsOpen: boolean
}

export async function accountOrder(order: AnyOrder, allReturns: readonly AccountReturn[], now = new Date()): Promise<AccountOrder> {
  const returns = allReturns.filter((r) => r.orderId === order.id && r.status !== 'cancelled')
  // What was bought, whatever the sides open (the after-sales read: its alterations stay), and which
  // pieces are on sale now: a line's name links to its page only while it is (spec/SIDES.md §15).
  const [products, onSale, settings] = await Promise.all([
    Promise.all(order.lines.map((l) => (l.productId ? getProductForOrder(l.productSlug) : Promise.resolve(null)))),
    getProductSlugs(),
    getSettings(),
  ])
  const sold = new Set(onSale)
  const lines = order.lines.map((l, i) => ({
    id: l.id,
    orderLineId: l.id,
    productSlug: l.productSlug,
    name: l.name,
    fabricLine: l.fabricLine,
    colourName: l.colourName,
    sizeLabel: l.sizeLabel,
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    image: { src: l.imageSrc, alt: l.imageAlt },
    href: products[i] && sold.has(l.productSlug) ? `/products/${l.productSlug}` : null,
  }))
  const returnable = order.lines
    .map((l) => {
      const taken = returns.flatMap((r) => r.lines).filter((rl) => rl.orderLineId === l.id).reduce((n, rl) => n + rl.quantity, 0)
      return { orderLineId: l.id, name: l.name, quantity: l.quantity - taken }
    })
    .filter((l) => l.quantity > 0)
  const deliveredAt = deliveredOn(order)
  const closes = returnsCloseOn(order)
  const state = { status: order.status, estimatedDelivery: order.estimatedDelivery, deliveredAt }
  const alterableIndex = products.findIndex((p) => p && p.category.slug !== 'accessories' && p.sizeSystem !== 'one-size')
  const sleeveAndHemIndex = products.findIndex((p) => p && offersSleeveAndHemAlterations(p.category.slug, p.sizeSystem))
  const alterationsUntil = deliveredAt ? addDays(deliveredAt, settings.policies.alterationDays) : null
  return {
    id: order.id,
    number: order.number,
    status: order.status,
    placedAt: order.placedAt ?? order.createdAt,
    total: order.total,
    estimatedDelivery: order.estimatedDelivery,
    lines,
    returns,
    returnable,
    deliveredAt,
    returnsCloseOn: closes,
    returnDays: returnWindowOf(order),
    returnsOpen: Boolean(closes && closes > now),
    headline: deliveryHeadline(state, now),
    sentence: statusSentence(state, now),
    timeline: timelineFor({
      status: order.status,
      placedAt: order.placedAt,
      createdAt: order.createdAt,
      estimatedDelivery: order.estimatedDelivery,
      shipmentEvents: order.shipment?.events,
      packedAt: order.updatedAt,
      atelierCity: settings.contact.atelier.city,
    }),
    carrier: order.shipment?.carrier ?? null,
    awb: order.shipment?.awb ?? null,
    deliveryCode: order.shipment?.deliveryCode ?? null,
    alterable: alterableIndex >= 0 ? order.lines[alterableIndex]!.name : null,
    sleeveAndHem: sleeveAndHemIndex >= 0 ? order.lines[sleeveAndHemIndex]!.name : null,
    alterationsOpen: order.status !== 'cancelled' && (alterationsUntil === null || alterationsUntil > now),
  }
}

/** A return still worth showing at the top of the account: not cancelled, and not yet credited. */
export function isActiveReturn(ret: AccountReturn, now = new Date()): boolean {
  if (ret.status === 'cancelled') return false
  if (ret.status === 'exchanged') return false
  if (ret.status !== 'refunded') return true
  if (ret.refundExpectedBy) return new Date(`${ret.refundExpectedBy}T23:59:59+05:30`) >= now
  return Boolean(ret.refundedAt && addDays(ret.refundedAt, 14) >= now)
}
