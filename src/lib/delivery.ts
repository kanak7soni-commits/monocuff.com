/**
 * Delivery promises by PIN code. Standard orders are dispatched after the working days it takes to
 * prepare them (to start with one: the next working day); express orders (offered only while express is
 * switched on, STITCHFORD.md §5) are dispatched the same day when placed before the express cut-off
 * (1 pm IST to start with) and arrive on the courier's next day. Working days and holidays are counted
 * in src/lib/working-days.ts. The rules are the store's live settings (Settings, Delivery and Policies
 * in the office), passed in as `ShopRules` (src/lib/shop-rules.ts), so a courier's serviceability
 * feed can replace them later. What delivery costs is worked out by totals() (src/lib/pricing.ts).
 */

import { istNoon, istParts } from './dates'
import { allInState } from './pin-states'
import type { DeliveryMethod } from './pricing'
import type { DeliveryZone, ShopRules } from './shop-rules'
import { addWorkingDays, isWorkingDay, type WorkingCalendar } from './working-days'

export type { DeliveryZone }

type ZoneRules = Pick<ShopRules, 'expressPrefixes' | 'remotePrefixes' | 'sellerStateCode'>
type DispatchRules = WorkingCalendar & Pick<ShopRules, 'expressCutoffHour' | 'prepareDays' | 'dispatchCutoffHour'>
type DeliveryRules = ZoneRules & DispatchRules & Pick<ShopRules, 'expressOn' | 'standardDays'>

export interface DeliveryOption {
  method: DeliveryMethod
  arrives: Date
  /** Placed now, it is dispatched today: its cut-off has not passed. */
  sameDay: boolean
}

/** Whether a PIN code is in a list of PIN codes and first digits. */
export function pinListed(pin: string, list: readonly string[]): boolean {
  return list.some((start) => pin.startsWith(start))
}

/** The PIN code is in a city the express prefixes cover (Settings, Delivery), whether or not express is switched on. */
export function isExpressEligible(pin: string, rules: Pick<ShopRules, 'expressPrefixes'>): boolean {
  return pinListed(pin, rules.expressPrefixes)
}

/** Express delivery is offered at this PIN code now: it is switched on and the PIN code is in an express city. */
export function expressOffered(pin: string, rules: Pick<ShopRules, 'expressOn' | 'expressPrefixes'>): boolean {
  return rules.expressOn && isExpressEligible(pin, rules)
}

export function zoneFor(pin: string, stateCode: string | undefined, rules: ZoneRules): DeliveryZone {
  if (pinListed(pin, rules.remotePrefixes)) return 'remote'
  if (isExpressEligible(pin, rules)) return 'metro'
  if (stateCode && stateCode === rules.sellerStateCode) return 'sameState'
  return 'rest'
}

/**
 * The working days of standard delivery in every zone that holds a PIN code. The home state has days of its own only while
 * some of it is neither an express city nor a remote area (`zoneFor`): Delhi lies in Delhi NCR, and Assam is remote. The
 * express cities and the remote areas have theirs while there are any (Settings, Delivery).
 */
export function daysByZone({ standardDays, expressPrefixes, remotePrefixes, sellerStateCode }: ZoneRules & Pick<ShopRules, 'standardDays'>): Partial<Record<DeliveryZone, number>> {
  const { metro, sameState, rest, remote } = standardDays
  return {
    ...(expressPrefixes.length ? { metro } : {}),
    ...(allInState([...expressPrefixes, ...remotePrefixes], sellerStateCode) ? {} : { sameState }),
    rest,
    ...(remotePrefixes.length ? { remote } : {}),
  }
}

/** Whether standard delivery to this PIN code is charged the remote fee (when the store has one). */
export function isRemote(pin: string, rules: Pick<ShopRules, 'remotePrefixes'>): boolean {
  return pinListed(pin, rules.remotePrefixes)
}

/** Whether an order placed now is dispatched today: on a dispatch day, before the cut-off hour. */
function dispatchedToday(now: Date, rules: DispatchRules, method: DeliveryMethod): boolean {
  if (method === 'standard' && rules.prepareDays > 0) return false
  const cutoff = method === 'express' ? rules.expressCutoffHour : rules.dispatchCutoffHour
  return isWorkingDay(now, 'shop', rules) && istParts(now).hour < cutoff
}

/**
 * The day the order is dispatched. Standard: after the working days it takes to prepare. Express, and
 * standard when it takes none: the same day when placed before its cut-off on a dispatch day,
 * otherwise the next dispatch day.
 */
export function dispatchDate(now: Date, rules: DispatchRules, method: DeliveryMethod = 'standard'): Date {
  if (dispatchedToday(now, rules, method)) {
    const p = istParts(now)
    return istNoon(p.year, p.month, p.day)
  }
  return addWorkingDays(now, method === 'standard' ? Math.max(1, rules.prepareDays) : 1, 'shop', rules)
}

/** The ways an order can be delivered to this PIN code now, each with its date: standard always, express where it is offered. */
export function deliveryOptions(pin: string, stateCode: string | undefined, now: Date, rules: DeliveryRules): DeliveryOption[] {
  const option = (method: DeliveryMethod, days: number): DeliveryOption => ({
    method,
    arrives: addWorkingDays(dispatchDate(now, rules, method), days, 'courier', rules),
    sameDay: dispatchedToday(now, rules, method),
  })
  const standard = option('standard', rules.standardDays[zoneFor(pin, stateCode, rules)])
  return expressOffered(pin, rules) ? [standard, option('express', 1)] : [standard]
}
