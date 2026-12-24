import 'server-only'

import { eq } from 'drizzle-orm'
import { customersAddress } from '@/lib/given-name'
import { MAX_ADDRESSES } from '@/lib/order-limits'
import type { Tx } from './db/client'
import { addresses, type AddressSnapshot, type orders } from './db/schema'

/** The same door: PIN code, flat and street alike, however they were typed. */
function sameDoor(a: Pick<AddressSnapshot, 'pin' | 'line1' | 'line2'>, b: Pick<AddressSnapshot, 'pin' | 'line1' | 'line2'>): boolean {
  const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()
  return a.pin === b.pin && plain(a.line1) === plain(b.line1) && plain(a.line2) === plain(b.line2)
}

/**
 * Saves the delivery address of an order in the account that placed it. The next checkout begins with the first one
 * saved, so an account without any keeps its customer's own before that of somebody they send a present to.
 */
export async function saveAddresses(tx: Tx, userId: string, order: Pick<typeof orders.$inferSelect, 'shippingAddress' | 'billingAddress' | 'gstin' | 'mobile'>): Promise<void> {
  const saved: (typeof addresses.$inferSelect)[] = await tx.select().from(addresses).where(eq(addresses.userId, userId))
  for (const address of saved.length ? [order.shippingAddress] : [customersAddress(order), order.shippingAddress]) {
    const { fullName, pin, line1, line2, landmark, city, stateCode } = address
    // An order handed over at a stall has none.
    if (!line1 || saved.length >= MAX_ADDRESSES || saved.some((a) => sameDoor(a, address))) continue
    saved.push(...(await tx.insert(addresses).values({ userId, fullName, mobile: order.mobile, pin, line1, line2, landmark, city, stateCode, isDefault: !saved.length }).returning()))
  }
}
