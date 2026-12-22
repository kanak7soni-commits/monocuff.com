import 'server-only'

import { stateByCode, type IndianState } from '@/lib/states'
import { getSettings } from './site'
// PIN code data: GeoNames (www.geonames.org), CC BY 4.0. Credited on the site's credits page. It gives
// districts; for a city's own PIN codes the table has the city as customers write it on a parcel (781001 is
// Guwahati, not Kamrup), and districts by the names in use today (tests/unit/pin-code-towns.test.ts).
import data from './data/pincodes.json'

const table = data as unknown as Record<string, [string, string]>

export interface PinCodeInfo {
  pin: string
  city: string
  state: IndianState
}

export function isPinCode(value: string): boolean {
  return /^[1-9]\d{5}$/.test(value)
}

/** The town and state of a PIN code: the store's own list first (Settings, Delivery), then the table. */
export async function lookupPinCode(raw: string): Promise<PinCodeInfo | null> {
  const pin = raw.replace(/\s/g, '')
  if (!isPinCode(pin)) return null
  const own = (await getSettings()).delivery.pinCodes.find((p) => p.pin === pin)
  const row = own ? [own.town, own.state] as const : table[pin]
  if (!row) return null
  const state = stateByCode(row[1])
  if (!state) return null
  return { pin, city: row[0], state }
}
