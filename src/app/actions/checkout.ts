'use server'

import { refresh } from 'next/cache'
import { formatWeekdayDate } from '@/lib/dates'
import { deliveryOptions } from '@/lib/delivery'
import { isOrderNumber } from '@/lib/ids'
import { opensIn } from '@/lib/site/shop-status'
import { placeOrder, retryPayment, type PlaceOrderResult } from '@/server/orders'
import { lookupPinCode } from '@/server/pincode'
import { getShopStatus } from '@/server/shop-status'
import { getShopRules } from '@/server/site'

export interface PinCheckResult {
  ok: boolean
  pin: string
  city?: string
  stateCode?: string
  stateName?: string
  /** "Thursday 29 October" */
  standardArrives?: string
  /** Present when next-day express delivery is offered at this PIN code (switched on, and an express city). */
  express?: { arrives: string; fee: number }
  message?: string
}

/** PIN code lookup for the address form and the product page delivery check. */
export async function checkPinAction(pin: string): Promise<PinCheckResult> {
  if (typeof pin !== 'string' || pin.length > 12) return { ok: false, pin: '', message: 'We could not find this PIN code. Please check it and try again.' }
  const info = lookupPinCode(pin)
  if (!info) return { ok: false, pin, message: 'We could not find this PIN code. Please check it and try again.' }
  const [rules, status] = await Promise.all([getShopRules(), getShopStatus()])
  // While the shop is not taking orders until a set time, the dates count from that time.
  const now = new Date()
  const orderedAt = new Date(now.getTime() + (opensIn(status, now) ?? 0))
  const [standard, express] = deliveryOptions(info.pin, info.state.code, orderedAt, rules)
  return {
    ok: true,
    pin: info.pin,
    city: info.city,
    stateCode: info.state.code,
    stateName: info.state.name,
    standardArrives: standard ? formatWeekdayDate(standard.arrives) : undefined,
    express: express ? { arrives: formatWeekdayDate(express.arrives), fee: rules.expressFee } : undefined,
  }
}

export async function placeOrderAction(input: unknown): Promise<PlaceOrderResult> {
  const result = await placeOrder(input)
  // A piece that became unavailable while paying, the bag or the total changed since checkout was
  // shown: the page is drawn again with the new summary and total on Pay (spec/SIDES.md §13.3); with
  // nothing left it stays, saying so, with Back to bag. An order refused because the shop is not taking
  // orders, or no longer takes this payment method, draws the page again with what it offers now.
  if (result.ok || result.changed || result.notTaking || result.fieldErrors?.payment || (result.unavailable && result.unavailable.total !== null)) refresh()
  return result
}

/** `expectedTotal`: what the page showed for cash on delivery, its fee included. */
export async function retryPaymentAction(orderNumber: string, payment: unknown, expectedTotal?: number): Promise<PlaceOrderResult> {
  if (!isOrderNumber(orderNumber)) return { ok: false, message: 'This order can no longer be paid for. Please review your bag and place a new order.' }
  const result = await retryPayment(orderNumber, payment, expectedTotal)
  if (!result.ok && (result.notTaking || result.changed || result.fieldErrors?.payment)) refresh()
  return result
}
