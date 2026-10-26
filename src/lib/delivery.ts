/**
 * Delivery promises by PIN code. Orders placed before the cut-off (1 pm IST) are dispatched
 * the same day; Sunday is not a dispatch or delivery day. Rules live in store.delivery so a
 * courier's serviceability feed can replace them later.
 */

import { store } from '@/theme/store'
import { addDays, istNoon, istParts } from './dates'

export type DeliveryZone = 'metro' | 'sameState' | 'rest' | 'remote'

export interface DeliveryOption {
  method: 'standard' | 'express'
  /** Paise. */
  fee: number
  arrives: Date
}

export function isExpressEligible(pin: string): boolean {
  return store.delivery.expressPrefixes.some((p) => pin.startsWith(p))
}

export function zoneFor(pin: string, stateCode: string | undefined): DeliveryZone {
  if (store.delivery.remotePrefixes.some((p) => pin.startsWith(p))) return 'remote'
  if (isExpressEligible(pin)) return 'metro'
  if (stateCode && stateCode === store.sellerStateCode) return 'sameState'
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
export function dispatchDate(now: Date): Date {
  const p = istParts(now)
  const today = istNoon(p.year, p.month, p.day)
  const afterCutoff = p.hour >= store.policies.expressCutoffHour
  return nextWorkingDay(afterCutoff || p.weekday === 0 ? addDays(today, 1) : today)
}

export function deliveryOptions(pin: string, stateCode: string | undefined, now: Date): DeliveryOption[] {
  const dispatch = dispatchDate(now)
  const zone = zoneFor(pin, stateCode)
  const standard: DeliveryOption = {
    method: 'standard',
    fee: 0,
    arrives: addWorkingDays(dispatch, store.delivery.standardDays[zone]),
  }
  if (!isExpressEligible(pin)) return [standard]
  const express: DeliveryOption = { method: 'express', fee: store.policies.expressFee, arrives: addWorkingDays(dispatch, 1) }
  return [standard, express]
}
