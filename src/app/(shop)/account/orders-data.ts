import 'server-only'

import { parcelCodeKind, parcelCourier, usualCourier, type ParcelCourier } from '@/lib/courier'
import { addDays } from '@/lib/dates'
import { itemNames, namesApart, withQuantity } from '@/lib/order-summary'
import { deliveryHeadline, packedOn, statusSentence, timelineFor, type OrderStatus } from '@/lib/order-status'
import { orderReturnTerms } from '@/lib/invoice'
import { outForDeliveryOn } from '@/lib/parcels'
import { productHref } from '@/lib/product-address'
import { newSizesBy, noMoreReturns, type ReturnsMade, type ReturnTerms } from '@/lib/return-terms'
import type { DeliveryCodeKind } from '@/lib/site/settings'
import { ONE_SIZE } from '@/lib/sizes'
import type { TrackingEvent } from '@/lib/tracking'
import { trackingNumberNote, type Reach } from '@/lib/updates'
import type { AccountReturn, AccountReturnLine } from '@/server/account'
import { getProductForOrder, getProductSlugs } from '@/server/catalog'
import { customerReach } from '@/server/customer-reach'
import { customerHasInvoice, returnsThroughCare } from '@/lib/office-orders'
import type { listOrdersForUser, OrderView } from '@/server/orders'
import { deliveredOn, returnsCloseOn } from '@/server/returns'
import { sendsMessage } from '@/server/senders/updates'
import { getSettings } from '@/server/site'
import { shortName, type LineItemData } from './shared'

/**
 * Turns the customer's orders into what the account pages show: each line with a link while the
 * piece is still sold, what can still be returned and until when, the delivery headline and the
 * tracking steps. Pure apart from cached catalogue reads.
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
  /** Lines with something left to return, how many, and whether the item is sold as not returnable or for exchange only (src/lib/return-terms.ts). */
  returnable: { orderLineId: number; name: string; named: string; quantity: number; noReturns: boolean; exchangeOnly: boolean }[]
  deliveredAt: Date | null
  /** The last day of the return window; null until delivered. */
  returnsCloseOn: Date | null
  /** The return promise it was sold with: its days and fee, and whether exchanges are offered now. */
  returnTerms: ReturnTerms
  returnsOpen: boolean
  /** Once no other return can be asked for, said in place of the promise: every item is back or in a return, or the window has closed. */
  noMoreReturns: string | null
  /** Returns of this order are arranged with customer care (a replacement, a stall sale). */
  returnsByCare: boolean
  /** The customer has its GST invoice, to view and print (a replacement has none). */
  invoice: boolean
  /** "Arrives Tuesday 27 October", "Delivered on Tuesday 6 October" */
  headline: string
  /** "Confirmed. Arrives Thursday 29 October." */
  sentence: string
  timeline: { events: TrackingEvent[]; upcoming: string[] | undefined } | null
  /** Its courier, tracking number and the courier's own tracking page, once dispatched. */
  parcel: ParcelCourier
  deliveryCode: string | null
  /** Whether and by whom this parcel's delivery code is sent. */
  codeKind: DeliveryCodeKind
  /** Which of its messages reach the customer: none for an order taken by phone without an email address, while only emails are sent. */
  reach: Reach
  /** Whether the code is still to be sent again, on the day of delivery. */
  codeAgain: boolean
  /** Before the courier has the parcel: "We will send your tracking number as soon as Delhivery collects your parcel." */
  trackingNote: string
}

export async function accountOrder(order: AnyOrder, allReturns: readonly AccountReturn[], now = new Date()): Promise<AccountOrder> {
  const returns = allReturns.filter((r) => r.orderId === order.id && r.status !== 'cancelled')
  // What was bought, whatever the sides open (the after-sales read), and which pieces are on sale
  // now: a line's name links to its page only while it is (spec/SIDES.md §15).
  const [products, onSale, settings] = await Promise.all([
    Promise.all(order.lines.map((l) => (l.productId ? getProductForOrder(l.productSlug) : Promise.resolve(null)))),
    getProductSlugs(),
    getSettings(),
  ])
  const { delivery, policies } = settings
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
    noReturns: l.noReturns,
    exchangeOnly: l.exchangeOnly,
    href: products[i] && sold.has(l.productSlug) ? productHref(l.productSlug, { name: l.colourName }) : null,
  }))
  const named = namesApart(order.lines)
  const returnable = order.lines
    .map((l, i) => {
      // Never fewer than the customer has been given a new size for, whatever the parcel held (unitsTaken, src/server/returns.ts).
      const taken = returns.flatMap((r) => r.lines).filter((rl) => rl.orderLineId === l.id).reduce((n, rl) => n + Math.max(rl.quantity, rl.newSizes), 0)
      return { orderLineId: l.id, name: l.name, named: named[i]!, quantity: l.quantity - taken, noReturns: l.noReturns, exchangeOnly: l.exchangeOnly }
    })
    .filter((l) => l.quantity > 0)
  const deliveredAt = deliveredOn(order)
  const closes = returnsCloseOn(order)
  const state = { status: order.status, estimatedDelivery: order.estimatedDelivery, deliveredAt, outOn: outForDeliveryOn(order.shipment?.events), parcel: order.shipment?.state }
  const reach = customerReach({ email: order.email, whatsapp: order.whatsappUpdates }, settings)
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
    returnTerms: orderReturnTerms(order, policies),
    returnsOpen: Boolean(closes && closes > now) && !returnsThroughCare(order),
    noMoreReturns: closes ? noMoreReturns({ ...returnsMade(returns), left: returnable.length > 0, closesOn: closes }, now) : null,
    returnsByCare: returnsThroughCare(order),
    invoice: customerHasInvoice({ ...order, parcel: order.shipment?.state }),
    headline: deliveryHeadline(state, now),
    sentence: statusSentence(state, now),
    timeline: timelineFor({
      status: order.status,
      placedAt: order.placedAt,
      createdAt: order.createdAt,
      estimatedDelivery: order.estimatedDelivery,
      shipmentEvents: order.shipment?.events,
      packedAt: packedOn(order),
      parcel: order.shipment?.state,
    }),
    parcel: parcelCourier(order.shipment, delivery),
    deliveryCode: order.shipment?.deliveryCode ?? null,
    codeKind: parcelCodeKind(order.shipment, delivery.deliveryCode),
    reach,
    codeAgain: order.status !== 'out_for_delivery' && (await sendsMessage('out-for-delivery')),
    trackingNote: trackingNumberNote(reach, usualCourier(delivery)),
  }
}

/** A return still worth showing at the top of the account: not cancelled, not yet credited, or with a parcel still to be sent to the customer or lately on its way. */
export function isActiveReturn(ret: AccountReturn, now = new Date()): boolean {
  if (ret.status === 'cancelled') return false
  const parcels = [ret.newSize ? new Date(`${ret.newSize.sentOn}T12:00:00+05:30`) : null, ret.sentBack?.at ?? null]
  if (ret.toSend || parcels.some((sent) => sent && addDays(sent, 14) >= now)) return true
  if (ret.status === 'exchanged' || ret.status === 'closed') return false
  if (ret.status !== 'refunded') return true
  if (ret.refundedInCash) return false
  if (ret.refundExpectedBy) return new Date(`${ret.refundExpectedBy}T23:59:59+05:30`) >= now
  return Boolean(ret.refundedAt && addDays(ret.refundedAt, 14) >= now)
}

const booked = (ret: AccountReturn) => ret.status === 'requested' || ret.status === 'pickup_scheduled'
/**
 * What can become of an item in a return, in the customer's words, and of how many pieces: booked, then done once the courier has called,
 * and corrected by what the parcel held. Missing from a parcel only in the `last` return it was in: the next may have brought it.
 */
const ENDS: readonly [words: string, pieces: (line: AccountReturnLine, ret: AccountReturn, last: boolean) => number | false][] = [
  ['returned', (l, ret) => !booked(ret) && l.inReturn && !l.exchangeSize && l.quantity],
  ['exchanged', (l, ret) => !booked(ret) && l.newSizes],
  ['not accepted for return', (l) => l.accepted === false && l.quantity],
  ['not in the return parcel', (l, _, last) => last && l.quantity === 0 && l.booked],
  ['return booked', (l, ret) => booked(ret) && ret.resolution !== 'exchange' && l.quantity],
  ['exchange booked', (l, ret) => booked(ret) && ret.resolution === 'exchange' && l.quantity],
]

/**
 * Under an order on the overview, what became of its items: "Oxford Shirt returned", "Linen Shirt not accepted for
 * return", "Return window closed". Of a product ordered in two sizes, the one it became of: "Oxford Shirt (White, size L)
 * returned", and of several, how many, in all its returns together: "Oxford Shirt (quantity 1 of 2) returned".
 */
export function returnNotes(order: Pick<AccountOrder, 'status' | 'lines' | 'returns' | 'returnsOpen' | 'returnsByCare'>): string[] {
  const last = new Map([...order.returns].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).flatMap((ret) => ret.lines.map((line) => [line.orderLineId, ret] as const)))
  const notes = ENDS.flatMap(([words, pieces]) => {
    const met = new Map<number, { line: AccountReturnLine; count: number }>()
    for (const ret of order.returns) {
      for (const line of ret.lines) {
        const count = pieces(line, ret, last.get(line.orderLineId) === ret) || 0
        if (count) met.set(line.orderLineId, { line, count: count + (met.get(line.orderLineId)?.count ?? 0) })
      }
    }
    const all = (name: string) => order.lines.every((l) => l.name !== name || met.get(l.orderLineId)?.count === l.quantity)
    const names = new Set([...met.values()].map(({ line, count }) => shortName(all(line.name) ? line.name : withQuantity(line.named, count, line.ordered))))
    return names.size ? [`${itemNames([...names])} ${words}`] : []
  })
  if (order.status === 'delivered' && !order.returnsOpen && !order.returnsByCare) notes.push('Return window closed')
  return notes
}

const returnsMade = (returns: readonly AccountReturn[]): ReturnsMade => ({
  refused: returns.some((ret) => !ret.notWanted && ret.lines.some((l) => l.accepted === false)),
  newSizeBy: newSizesBy(
    returns.filter((ret) => ret.lines.some((l) => l.newSizes > 0 && l.exchangeSize !== ONE_SIZE)).map((ret) => ({ exchangeAt: ret.exchangeAt, pickupDate: ret.pickupDate, sentOn: ret.newSize?.sentOn ?? null })),
  ),
})

/** Why nothing in a delivered order can be returned while its window is open. */
export function nothingToReturn(returns: readonly AccountReturn[], closesOn: Date, now: Date): string {
  return noMoreReturns({ ...returnsMade(returns), left: false, closesOn }, now)!
}
