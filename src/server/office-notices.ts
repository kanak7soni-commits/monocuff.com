import 'server-only'

import { asc, eq, inArray, sql } from 'drizzle-orm'
import { countLabel } from '@/lib/admin-format'
import { variantTitle } from '@/lib/admin-products'
import { formatINR, type Paise } from '@/lib/money'
import { OFFICE_NOTICES, type OfficeNoticeKind } from '@/lib/office-notices'
import { paidBy } from '@/lib/order-summary'
import { db, type Tx } from './db/client'
import { officeNotices, orderLines, productColours, products, variants, type orders } from './db/schema'
import { sendOfficeNotice } from './messages'
import { getSettings } from './site'

/*
 * Emails to the office (Settings, Office notices): what happened, never who the customer is, and a
 * link to it. Written to the message store like every message, for the addresses that ask for each;
 * none to start.
 */

async function notify(kind: OfficeNoticeKind, notice: { subject: string; text: string; href: string }, tx: Pick<Tx, 'select' | 'insert'> = db) {
  const { key } = OFFICE_NOTICES.find((n) => n.kind === kind)!
  const to = await tx.select({ email: officeNotices.email }).from(officeNotices).where(eq(officeNotices[key], true)).orderBy(asc(officeNotices.email))
  for (const { email } of to) await sendOfficeNotice({ email, kind, ...notice }, tx)
}

/** An order is confirmed: paid, or placed with cash on delivery. */
export async function noticeNewOrder(order: Pick<typeof orders.$inferSelect, 'id' | 'number' | 'total' | 'paymentMethod'>, tx: Pick<Tx, 'select' | 'insert'> = db) {
  const [row] = await tx.select({ n: sql<number>`coalesce(sum(${orderLines.quantity}), 0)::int` }).from(orderLines).where(eq(orderLines.orderId, order.id))
  const paid = order.paymentMethod === 'cod' ? 'cash on delivery' : order.paymentMethod ? `paid ${paidBy(order.paymentMethod)}` : 'paid online'
  await notify('order', { subject: `New order ${order.number}`, text: `Order ${order.number}: ${countLabel(row?.n ?? 0, 'item')}, ${formatINR(order.total)}, ${paid}.`, href: `/admin/orders/${order.number}` }, tx)
}

export async function noticeReturnBooked(tx: Tx, ret: { number: string; orderNumber: string; quantity: number }) {
  await notify('return', { subject: `Return ${ret.number} booked`, text: `Return ${ret.number}: ${countLabel(ret.quantity, 'item')} from order ${ret.orderNumber}.`, href: `/admin/returns/${ret.number}` }, tx)
}

/** Money to send back: a return received, a payment that arrived for a cancelled order, a refund the provider did not confirm. */
export async function noticeRefundDue(refund: { amount: Paise; orderNumber: string; returnNumber?: string; why: string }, tx?: Tx) {
  await notify(
    'refund',
    {
      subject: `Refund to pay on order ${refund.orderNumber}`,
      text: `${formatINR(refund.amount)} is to be refunded on order ${refund.orderNumber}. ${refund.why}`,
      href: refund.returnNumber ? `/admin/returns/${refund.returnNumber}` : `/admin/orders/${refund.orderNumber}`,
    },
    tx,
  )
}

/** Sizes an order has taken the last of. */
export async function noticeSoldOut(tx: Tx, variantIds: readonly number[]) {
  if (!variantIds.length) return
  const sizes = await tx
    .select({
      id: variants.id,
      size: variants.size,
      name: products.name,
      colour: productColours.name,
      colours: sql<number>`(select count(*) from ${productColours} c where c.product_id = ${products.id})::int`,
    })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .innerJoin(productColours, eq(productColours.id, variants.colourId))
    .where(inArray(variants.id, [...variantIds]))
    .orderBy(asc(variants.id))
  const { policies } = await getSettings()
  for (const v of sizes) {
    const title = variantTitle(v.name, v.size, Number(v.colours) > 1 ? v.colour : null)
    await notify('sold-out', { subject: `Sold out: ${title}`, text: `${title} has sold out.${policies.notifyOn ? ' Customers can ask to be notified when it is available again.' : ''}`, href: `/admin/stock/${v.id}` }, tx)
  }
}
