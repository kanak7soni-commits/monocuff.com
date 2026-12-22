import 'server-only'

import { and, eq, gt, inArray, isNull, sql } from 'drizzle-orm'
import { scopeOf, sellableSides, type ShopScope } from '@/lib/sides'
import type { Tx } from './db/client'
import { notifyRequests, productColours, products, siteDocuments, variants } from './db/schema'
import { sendBackInStock } from './messages'
import { categoryShown } from './off-shop'
import { checked } from './site/stored'
import { sidesSettingsSchema } from '@/lib/site/settings'

/**
 * Answers the Notify me requests waiting for sizes that are in stock again (ADMIN.md, screen 6):
 * one back-in-stock message per customer and size, and every waiting request of theirs for it
 * marked notified, inside the caller's transaction, so the message is written with the change that
 * brought the size back and never twice. Only sizes in stock now, of products on sale: a draft's or
 * archived product's requests wait until it is published, those of a side that is off until the side
 * is turned on again (spec/SIDES.md §16), and those of a hidden category until it is shown
 * (STITCHFORD.md §4.6; showing it answers them in its own transaction).
 *
 * Called wherever a size can come back: the office's stock adjustments, restocked returns,
 * cancelled orders, publishing and a category shown again (src/server/admin), and the order engine
 * when an unpaid order's pieces go back on the shelf (src/server/orders.ts). Returns how many
 * messages were written.
 */
export async function notifyBackInStock(tx: Tx, variantIds: readonly number[], scope?: ShopScope): Promise<number> {
  if (!variantIds.length) return 0
  // The sides open as this transaction sees them (the toggle passes the scope it is writing).
  const sides = sellableSides(scope ?? (await sidesIn(tx)))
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
    .where(and(inArray(variants.id, [...new Set(variantIds)]), gt(variants.stock, 0), eq(products.status, 'active'), inArray(products.side, sides), categoryShown))
  if (!sizes.length) return 0
  // Marked under the row locks of the update, so two changes at the same moment cannot both send.
  const requests = await tx
    .update(notifyRequests)
    .set({ notifiedAt: sql`now()` })
    .where(and(inArray(notifyRequests.variantId, sizes.map((s) => s.variantId)), isNull(notifyRequests.notifiedAt)))
    .returning({ variantId: notifyRequests.variantId, contact: notifyRequests.contact })
  // A customer who asked twice for the same size (two taps at once) is notified once.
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

/** "2 messages have been queued for customers", in the office's answers: they are sent once a provider is connected (Messages). */
export function queuedMessages(count: number): string {
  return count === 1 ? '1 message has been queued for a customer' : `${count} messages have been queued for customers`
}

/** Which sides are open, read in the transaction (never cached): a change committed just before is seen. */
export async function sidesIn(tx: Tx): Promise<ShopScope> {
  const [row] = await tx.select({ published: siteDocuments.published }).from(siteDocuments).where(eq(siteDocuments.key, 'settings.sides'))
  return scopeOf(checked(sidesSettingsSchema, row?.published, () => ({ women: false, men: true }), 'settings.sides'))
}
