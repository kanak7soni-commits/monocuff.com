import 'server-only'

import { and, eq, gt } from 'drizzle-orm'
import { addressesLeading } from '@/lib/site/addresses'
import { FIXED_SHOP_PATHS, leadsSomewhere } from '@/lib/site/links'
import { db } from './db/client'
import { oldAddresses } from './db/schema'

/** Every old address kept, with where it was sent (Site, Old addresses). */
export async function oldAddressRows(): Promise<(typeof oldAddresses.$inferSelect)[]> {
  return db.select().from(oldAddresses)
}

/** Where each old address sends a visitor now, given every address that answers (`addressesLeading` in src/lib/site/addresses.ts). */
export async function readLeadingAddresses(open: ReadonlySet<string>): Promise<Map<string, string>> {
  const answers = (path: string) => open.has(path) || ((FIXED_SHOP_PATHS as readonly string[]).includes(path) && leadsSomewhere(path, open))
  return addressesLeading(await oldAddressRows(), answers)
}

/** The address that a page, product or other had at `path` has moved to since `then`; null when it has not. Where the owner sends an address (`added`) is not the same page. */
export async function movedSince(path: string, then: Date): Promise<string | null> {
  const [moved] = await db
    .select({ target: oldAddresses.target })
    .from(oldAddresses)
    .where(and(eq(oldAddresses.path, path), eq(oldAddresses.reason, 'moved'), gt(oldAddresses.createdAt, then)))
  return moved?.target ?? null
}
