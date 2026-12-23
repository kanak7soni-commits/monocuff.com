import 'server-only'

import { cacheLife, cacheTag } from 'next/cache'
import { SETTINGS_TAG } from '@/lib/site/documents'
import { changesIn, statusAt, type StatusNow } from '@/lib/site/shop-status'
import { readStoredDocument } from './site/stored'

/**
 * Whether the shop is open now, read straight from the database: for src/proxy.ts (the closed page)
 * and for everything that takes an order or starts a payment, so closing the shop takes effect at
 * once whatever is cached.
 */
export async function readShopStatus(now = new Date()): Promise<StatusNow> {
  return statusAt(await readStoredDocument('settings.status'), now)
}

/**
 * Whether the shop is open, for the static shell of its pages (the bag's checkout buttons, the
 * staff bar). Expired at once when it is changed in the office, and drawn again when
 * a planned closing begins and when the time to open comes; the browser corrects a page drawn before it (src/ui/ShopStatus).
 */
export async function getShopStatus(): Promise<StatusNow> {
  'use cache'
  cacheTag(SETTINGS_TAG)
  const now = new Date()
  const status = statusAt(await readStoredDocument('settings.status'), now)
  const left = changesIn(status, now)
  if (left === null) cacheLife('hours')
  else cacheLife({ stale: 300, revalidate: Math.min(3600, Math.max(1, Math.ceil(left / 1000))), expire: 86_400 })
  return status
}

/** What a customer reads when an order or a payment is refused because the shop is not taking orders; null while it is open. */
export async function notTakingOrders(now = new Date()): Promise<string | null> {
  const status = await readShopStatus(now)
  return status.mode === 'open' ? null : status.message
}
