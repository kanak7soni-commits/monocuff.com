import 'server-only'

import { and, eq, isNull } from 'drizzle-orm'
import { priceBag } from '@/lib/bag-pricing'
import { discountRowLabel, leftOutInCash, type AppliedDiscount } from '@/lib/discounts'
import { isRemote } from '@/lib/delivery'
import { clothingRatesOn } from '@/lib/gst'
import { orderSeller } from '@/lib/invoice'
import { orderDiscountLabel, orderTotals, paidInCash } from '@/lib/order-summary'
import { priceLine, type Totals } from '@/lib/pricing'
import type { ShopRules } from '@/lib/shop-rules'
import { db } from './db/client'
import { carts, orderLines, orders } from './db/schema'
import { discountChoices, pricingLines, type DiscountCustomer } from './discounts'

/**
 * An order still waiting for its payment, as it comes out in cash on delivery instead: what the payment
 * page shows beside that choice, and what is charged when it is made (src/server/orders.ts).
 *
 * It keeps its goods, its discount and its delivery, and gains the cash on delivery fee. A discount that
 * was only for paying online leaves it, though: the order is then priced again whole, at the prices it
 * was placed at, with the offers of the moment and the code still in the bag that placed it, as checkout
 * would have priced it for cash.
 */

type UnpaidOrder = typeof orders.$inferSelect & { lines: (typeof orderLines.$inferSelect)[] }

export interface OrderInCash {
  totals: Totals
  /** What the row of its discount says; null when it has none then. */
  discountLabel: string | null
  /** Said beside the choice when the discount for paying online leaves the order; null otherwise. */
  leftOut: string | null
  /** The new discount and what each line then carries, when it was priced again; null when only the fee is added. */
  repriced: Repriced | null
}

export interface Repriced {
  discount: AppliedDiscount | null
  /** Its bag, and the code there, for a code that turns out not to be this customer's. */
  cartId: string | null
  customer: DiscountCustomer
  pricing: Awaited<ReturnType<typeof pricingLines>>
  lines: { id: number; discount: number; gstRate: number; taxable: number; tax: number }[]
}

export async function orderInCash(order: UnpaidOrder, shop: ShopRules, now = new Date()): Promise<OrderInCash> {
  // Its GST is split by the seller's state kept with the order, as its other rows were.
  const rules: ShopRules = { ...shop, sellerStateCode: orderSeller(order).stateCode }
  if (!order.discountOnlineOnly) return { totals: paidInCash(orderTotals(order, rules), rules, order.placeOfSupply), discountLabel: orderDiscountLabel(order), leftOut: null, repriced: null }
  const customer: DiscountCustomer = { userId: order.userId, sessionId: order.sessionId, mobile: order.mobile }
  const owner = order.userId ? eq(carts.userId, order.userId) : order.sessionId ? and(eq(carts.sessionId, order.sessionId), isNull(carts.userId)) : undefined
  const [bag] = owner ? await db.select({ id: carts.id, code: carts.discountCode }).from(carts).where(owner).limit(1) : []
  const [known, choices] = await Promise.all([pricingLines(order.lines), discountChoices(bag?.code ?? null, customer)])
  // A product removed from the catalogue in the last few minutes is still in the order, at the GST rate it was sold at.
  const pricing = order.lines.map(
    (line) => known.find((one) => one.key === line.id) ?? { key: line.id, unitPrice: line.unitPrice, quantity: line.quantity, productId: 0, categoryId: 0, onSale: false, gstRule: { kind: 'fixed' as const, ratePercent: line.gstRate }, hsn: line.hsn },
  )
  const priced = priceBag(pricing, choices, rules, { delivery: order.deliveryMethod, remote: isRemote(order.shippingAddress.pin, rules), payment: 'cod', placeOfSupplyStateCode: order.placeOfSupply, now })
  const clothing = clothingRatesOn(rules.clothingGst, now)
  return {
    totals: priced.totals,
    discountLabel: priced.applied ? discountRowLabel(priced.applied) : null,
    leftOut: leftOutInCash({ code: order.discountCode, label: order.discountLabel ?? '', onlineOnly: true }),
    repriced: {
      discount: priced.applied,
      cartId: bag?.id ?? null,
      customer,
      pricing,
      lines: priced.lines.map((line, index) => {
        const { discount, gstRate, taxable, tax } = priceLine(line, clothing)
        return { id: order.lines[index]!.id, discount, gstRate, taxable, tax }
      }),
    },
  }
}
