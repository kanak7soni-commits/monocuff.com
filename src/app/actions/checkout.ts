'use server'

import { refresh } from 'next/cache'
import { formatWeekdayDate } from '@/lib/dates'
import { deliveryOptions, isRemote, pinListed } from '@/lib/delivery'
import { isOrderNumber } from '@/lib/ids'
import { opensIn, statusAt } from '@/lib/site/shop-status'
import { placeOrder, retryPayment, type PlaceOrderResult } from '@/server/orders'
import { lookupPinCode } from '@/server/pincode'
import { getShopStatus } from '@/server/shop-status'
import { getSettings } from '@/server/site'
import { shopRules } from '@/lib/shop-rules'
import { istDay } from '@/lib/working-days'

export interface PinCheckResult {
  ok: boolean
  pin: string
  city?: string
  stateCode?: string
  stateName?: string
  /** The shop does not deliver here (Settings, Delivery): its sentence. The town and state are still given, for a billing address. */
  notServed?: string
  /** A remote PIN code, where standard delivery costs the remote fee when the store has one. */
  remote?: boolean
  /**
   * "Thursday 29 October", and the same day as "2026-10-29", which checkout sends with the order.
   * Absent while the shop is not taking orders and no time is set for it to open again.
   */
  standardArrives?: string
  standardDay?: string
  /**
   * Present when next-day express delivery is offered at this PIN code (switched on, and an express
   * city). `sameDay`: ordered now, it is dispatched today, so the cut-off is stated.
   */
  express?: { arrives: string; day: string; fee: number; sameDay: boolean }
  message?: string
}

/** PIN code lookup for the address form and the product page delivery check. */
export async function checkPinAction(pin: string): Promise<PinCheckResult> {
  if (typeof pin !== 'string' || pin.length > 12) return { ok: false, pin: '', message: 'We could not find this PIN code. Please check it and try again.' }
  const info = await lookupPinCode(pin)
  if (!info) return { ok: false, pin, message: 'We could not find this PIN code. Please check it and try again.' }
  const place = { ok: true, pin: info.pin, city: info.city, stateCode: info.state.code, stateName: info.state.name }
  const [settings, drawn] = await Promise.all([getSettings(), getShopStatus()])
  const rules = shopRules(settings)
  if (pinListed(info.pin, rules.notServed)) return { ...place, notServed: settings.delivery.notServedMessage }
  const remote = isRemote(info.pin, rules)
  // While the shop is not taking orders until a set time, the dates count from that time; with no
  // time set there is no date to promise.
  const now = new Date()
  const status = statusAt(drawn, now)
  const wait = opensIn(status, now)
  if (status.mode !== 'open' && wait === null) return { ...place, remote }
  const [standard, express] = deliveryOptions(info.pin, info.state.code, new Date(now.getTime() + (wait ?? 0)), rules)
  return {
    ...place,
    remote,
    standardArrives: standard ? formatWeekdayDate(standard.arrives) : undefined,
    standardDay: standard ? istDay(standard.arrives) : undefined,
    express: express ? { arrives: formatWeekdayDate(express.arrives), day: istDay(express.arrives), fee: rules.expressFee, sameDay: express.sameDay } : undefined,
  }
}

export async function placeOrderAction(input: unknown): Promise<PlaceOrderResult> {
  const result = await placeOrder(input)
  // A piece that became unavailable while paying, the bag or the total changed since checkout was
  // shown: the page is drawn again with the new summary and total on Pay (spec/SIDES.md §13.3); with
  // nothing left it stays, saying so, with Back to bag. An order refused because the shop is not taking
  // orders, or no longer takes this payment method, draws the page again with what it offers now.
  if (result.ok || result.changed || result.notTaking || result.overLimit || result.signIn || result.fieldErrors?.payment || (result.unavailable && result.unavailable.total !== null)) refresh()
  return result
}

/** `expectedTotal`: what the page showed for cash on delivery, its fee included. */
export async function retryPaymentAction(orderNumber: string, payment: unknown, expectedTotal?: number): Promise<PlaceOrderResult> {
  if (!isOrderNumber(orderNumber)) return { ok: false, message: 'This order can no longer be paid for. Please review your bag and place a new order.' }
  const result = await retryPayment(orderNumber, payment, expectedTotal)
  if (!result.ok && (result.notTaking || result.changed || result.fieldErrors?.payment)) refresh()
  return result
}
