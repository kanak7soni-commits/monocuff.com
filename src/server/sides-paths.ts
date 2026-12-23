import 'server-only'

import type { SidesSettings } from '@/lib/site/settings'
import { readStoredDocument } from './site/stored'

/**
 * Which sides are open, read straight from the database (no 'use cache'), for src/proxy.ts: it
 * answers `/`, the closed side's addresses and the side cookie before any page renders
 * (spec/SIDES.md §18.2), and keeps the answer for a minute, reading it again at once after a side is
 * turned on or off on this server (`notePathsChanged('collections')`).
 */
export async function readShopSides(): Promise<SidesSettings> {
  return readStoredDocument('settings.sides')
}
