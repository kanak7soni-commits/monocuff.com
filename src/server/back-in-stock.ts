import 'server-only'

import { and, eq, gt, inArray, isNull, sql } from 'drizzle-orm'
import type { Tx } from './db/client'
import { notifyRequests, productColours, products, variants } from './db/schema'
import { sendBackInStock } from './messages'

/**
 * Answers the Notify me requests waiting for sizes that are in stock again (ADMIN.md, screen 6):
 * one back-in-stock message per customer and size, and every waiting request of theirs for it
 * marked notified, inside the caller's transaction, so the message is written with the change that
 * brought the size back and never twice. Only sizes in stock now, of products in the shop: a
 * draft's or archived product's requests wait until it is published.
 *
 * Called wherever a size can come back: the office's stock adjustments, restocked returns,
 * cancelled orders and publishing (src/server/admin), and the order engine when an unpaid order's
 * pieces go back on the shelf (src/server/orders.ts). Returns how many messages were written.
 */
export async function notifyBackInStock(tx: Tx, variantIds: readonly number[]): Promise<number> {
  if (!variantIds.length) return 0
  const colourCount = sql<number>`(select count(*) from ${productColours} c where c.product_id = ${products}.${sql.identifier('id')})::int`
  const sizes = await tx
    .select({
      variantId: variants.id,
      size: variants.size,
      colourName: productColours.name,
      productName: products.name,
      slug: products.slug,
      colours: colourCount,
    })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .innerJoin(productColours, eq(productColours.id, variants.colourId))
    .where(and(inArray(variants.id, [...new Set(variantIds)]), gt(variants.stock, 0), eq(products.status, 'active')))
  if (!sizes.length) return 0
  // Marked under the row locks of the update, so two changes at the same moment cannot both send.
  const requests = await tx
    .update(notifyRequests)
    .set({ notifiedAt: sql`now()` })
    .where(and(inArray(notifyRequests.variantId, sizes.map((s) => s.variantId)), isNull(notifyRequests.notifiedAt)))
    .returning({ variantId: notifyRequests.variantId, contact: notifyRequests.contact })
  // A customer who asked twice for the same size (two taps at once) hears once: "the only message".
  const sent = new Set<string>()
  for (const request of requests) {
    const key = `${request.variantId}:${request.contact.toLowerCase()}`
    if (sent.has(key)) continue
    sent.add(key)
    const size = sizes.find((s) => s.variantId === request.variantId)!
    await sendBackInStock(tx, {
      contact: request.contact,
      productName: size.productName,
      size: size.size,
      // The colour is named when the piece comes in more than one, as the request's confirmation does.
      colourName: size.colours > 1 ? size.colourName : null,
      slug: size.slug,
    })
  }
  return sent.size
}
