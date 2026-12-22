import 'server-only'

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
