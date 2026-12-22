/**
 * Delivery promises by PIN code. Standard orders are dispatched on the next working day; express orders
 * (offered only while express is switched on, STITCHFORD.md §5) are dispatched the same day when placed before
 * the express cut-off (1 pm IST to start with) and arrive the next working day. Sunday is not a
 * dispatch or delivery day. The rules are the store's live settings (Settings, Delivery and Policies
 * in the office), passed in as `ShopRules` (src/lib/shop-rules.ts), so a courier's serviceability
 * feed can replace them later. What delivery costs is worked out by totals() (src/lib/pricing.ts).
 */

import { addDays, istNoon, istParts } from './dates'
import type { DeliveryMethod } from './pricing'
import type { DeliveryZone, ShopRules } from './shop-rules'

export type { DeliveryZone }

type ZoneRules = Pick<ShopRules, 'expressPrefixes' | 'remotePrefixes' | 'sellerStateCode'>
type DeliveryRules = ZoneRules & Pick<ShopRules, 'expressOn' | 'expressCutoffHour' | 'standardDays'>

export interface DeliveryOption {
  method: DeliveryMethod
  arrives: Date
}

/** The PIN code is in a city the express prefixes cover (Settings, Delivery), whether or not express is switched on. */
export function isExpressEligible(pin: string, rules: Pick<ShopRules, 'expressPrefixes'>): boolean {
  return rules.expressPrefixes.some((p) => pin.startsWith(p))
}

/** Express delivery is offered at this PIN code now: it is switched on and the PIN code is in an express city. */
export function expressOffered(pin: string, rules: Pick<ShopRules, 'expressOn' | 'expressPrefixes'>): boolean {
  return rules.expressOn && isExpressEligible(pin, rules)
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

/**
 * The day the order is dispatched. Standard: the next working day after the order. Express: the same
 * day when it is placed before the express cut-off on a working day, otherwise the next working day.
 */
export function dispatchDate(now: Date, rules: Pick<ShopRules, 'expressCutoffHour'>, method: DeliveryMethod = 'standard'): Date {
  const p = istParts(now)
  const today = istNoon(p.year, p.month, p.day)
  const sameDay = method === 'express' && p.weekday !== 0 && p.hour < rules.expressCutoffHour
  return nextWorkingDay(sameDay ? today : addDays(today, 1))
}

/** The ways an order can be delivered to this PIN code now, each with its date: standard always, express where it is offered. */
export function deliveryOptions(pin: string, stateCode: string | undefined, now: Date, rules: DeliveryRules): DeliveryOption[] {
  const zone = zoneFor(pin, stateCode, rules)
  const standard: DeliveryOption = {
    method: 'standard',
    arrives: addWorkingDays(dispatchDate(now, rules, 'standard'), rules.standardDays[zone]),
  }
  if (!expressOffered(pin, rules)) return [standard]
  const express: DeliveryOption = { method: 'express', arrives: addWorkingDays(dispatchDate(now, rules, 'express'), 1) }
  return [standard, express]
}
