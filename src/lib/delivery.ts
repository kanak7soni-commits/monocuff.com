/**
 * Delivery promises by PIN code. Orders placed before the express cut-off (1 pm IST to start
 * with) are dispatched the same day; Sunday is not a dispatch or delivery day. The rules are the
 * store's live settings (Settings, Delivery and Policies in the office), passed in as `ShopRules`
 * (src/lib/shop-rules.ts), so a courier's serviceability feed can replace them later.
 */

import { addDays, istNoon, istParts } from './dates'
import type { DeliveryZone, ShopRules } from './shop-rules'

export type { DeliveryZone }

type ZoneRules = Pick<ShopRules, 'expressPrefixes' | 'remotePrefixes' | 'sellerStateCode'>
type DeliveryRules = ZoneRules & Pick<ShopRules, 'expressFee' | 'expressCutoffHour' | 'standardDays'>

export interface DeliveryOption {
  method: 'standard' | 'express'
  /** Paise. */
  fee: number
  arrives: Date
}

export function isExpressEligible(pin: string, rules: Pick<ShopRules, 'expressPrefixes'>): boolean {
  return rules.expressPrefixes.some((p) => pin.startsWith(p))
}

export function zoneFor(pin: string, stateCode: string | undefined, rules: ZoneRules): DeliveryZone {
  if (rules.remotePrefixes.some((p) => pin.startsWith(p))) return 'remote'
  if (isExpressEligible(pin, rules)) return 'metro'
  if (stateCode && stateCode === rules.sellerStateCode) return 'sameState'
  return 'rest'
}

function nextWorkingDay(date: Date): Date {
  let d = date
  while (istParts(d).weekday === 0) d = addDays(d, 1)
  return d
}

function addWorkingDays(start: Date, days: number): Date {
  let d = start
  let left = days
  while (left > 0) {
    d = addDays(d, 1)
    if (istParts(d).weekday !== 0) left -= 1
  }
  return d
}

/** The day the parcel leaves the atelier. */
export function dispatchDate(now: Date, rules: Pick<ShopRules, 'expressCutoffHour'>): Date {
  const p = istParts(now)
  const today = istNoon(p.year, p.month, p.day)
  const afterCutoff = p.hour >= rules.expressCutoffHour
  return nextWorkingDay(afterCutoff || p.weekday === 0 ? addDays(today, 1) : today)
}

export function deliveryOptions(pin: string, stateCode: string | undefined, now: Date, rules: DeliveryRules): DeliveryOption[] {
  const dispatch = dispatchDate(now, rules)
  const zone = zoneFor(pin, stateCode, rules)
  const standard: DeliveryOption = {
    method: 'standard',
    fee: 0,
    arrives: addWorkingDays(dispatch, rules.standardDays[zone]),
  }
  if (!isExpressEligible(pin, rules)) return [standard]
  const express: DeliveryOption = { method: 'express', fee: rules.expressFee, arrives: addWorkingDays(dispatch, 1) }
  return [standard, express]
}
