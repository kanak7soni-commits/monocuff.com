import 'server-only'

import { stateByCode, type IndianState } from '@/lib/states'
// PIN code data: GeoNames (www.geonames.org), CC BY 4.0. Credited on the site's credits page.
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

export function lookupPinCode(raw: string): PinCodeInfo | null {
  const pin = raw.replace(/\s/g, '')
  if (!isPinCode(pin)) return null
  const row = table[pin]
  if (!row) return null
  const state = stateByCode(row[1])
  if (!state) return null
  return { pin, city: row[0], state }
}
