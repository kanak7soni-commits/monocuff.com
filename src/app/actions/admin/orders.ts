'use server'

import { refresh, revalidateTag } from 'next/cache'
import { z } from 'zod'
import type { AdminResult } from '@/lib/admin-result'
import { checkPinAction, type PinCheckResult } from '@/app/actions/checkout'
import { FORM_KEY } from '@/lib/form-key'
import { textFields } from '@/lib/form-values'
import { MOST_AT_ONCE, numbersFrom } from '@/lib/office-orders'
import { typedSearch } from '@/lib/search-words'
import { createOrder, findCustomer, type FoundCustomer, type NewOrderResult } from '@/server/admin/new-order'
import { searchItems, type ItemsFound } from '@/server/admin/order-items'
import { addOrderNote, addTrackingEvent, cancelOrder, markDelivered, markPacked, releaseUnpaidOrder, shipOrder } from '@/server/admin/orders'
import { dispatchMany, markManyPacked, type DispatchResult, type DispatchRow, type TogetherResult } from '@/server/admin/orders-together'
import { recordCourierPayment, removeCourierPayment } from '@/server/admin/courier-money'
import { cancelItem, changeItemSize, correctOrder, holdOrder, markPaidAnotherWay, releaseHold, removeOrderNote } from '@/server/admin/order-changes'
import { changeParcel, markReturnedToUs, recordAttempt, removeTrackingUpdate, reportLost, undoDelivered, undoPacked } from '@/server/admin/order-parcels'
import { issueRefund, payRefund, withdrawRefund } from '@/server/admin/refunds'
import { sameAnswer } from '@/server/once'
import { seenOfEach } from '@/server/admin/seen-of-each'
import { authorizeStaff } from '@/server/admin/session'
import type { Permission } from '@/server/admin/permissions'
import type { StaffViewer } from '@/server/admin/session'

/*
 * The steps on an order's page in the office (src/app/(admin)/admin/(office)/orders/[number]).
 * Each checks who is signed in and their permission here, then again in the server function
 * (src/server/admin/orders.ts, order-parcels.ts, order-changes.ts, courier-money.ts, refunds.ts), which validates the form, makes the change in one
 * transaction with its audit entry, and messages the customer. On success the office page and the
 * shop are refreshed: stock that moved is revalidated, and refresh() re-renders the pages that read
 * the order (the customer's account and Track an order read it at request time).
 *
 * Every action has the ConfirmDialog's shape: (previous result, the form's fields) → result. A form sent
 * again after a lost connection is given the answer it had (src/server/once.ts).
 */

const dispatchRows = z.array(z.object({ number: z.string(), carrier: z.string(), awb: z.string(), arrives: z.string(), seen: z.string().optional(), seenParcel: z.string().optional(), code: z.string().optional() })).max(MOST_AT_ONCE)

type Step = (staff: StaffViewer, input: Record<string, string>) => Promise<AdminResult>

async function run(permission: Permission, form: FormData, step: Step, options: { stock?: boolean } = {}): Promise<AdminResult> {
  const access = await authorizeStaff(permission)
  if (!access.ok) return access
  let result: AdminResult
  try {
    result = await sameAnswer(form, () => step(access.staff, textFields(form)))
  } catch (error) {
    console.error('[admin/orders] a step failed', error)
    return { ok: false, message: 'Your changes could not be saved. Please try again.' }
  }
  if (result.ok) {
    if (options.stock) revalidateTag('stock', 'max')
    refresh()
  }
  return result
}

/** Mark packed (orders.fulfil). */
export async function markPackedAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('orders.fulfil', form, (staff, input) => markPacked(staff, input))
}

/** Mark shipped: carrier, AWB and delivery date (orders.fulfil). */
export async function shipOrderAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('orders.fulfil', form, (staff, input) => shipOrder(staff, input))
}

/** Add tracking update: in transit at a place, or out for delivery (orders.fulfil). */
export async function addTrackingAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('orders.fulfil', form, (staff, input) => addTrackingEvent(staff, input))
}

/** Mark delivered, with the day and time (orders.fulfil). */
export async function markDeliveredAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('orders.fulfil', form, (staff, input) => markDelivered(staff, input))
}

/** Cancel order (orders.cancel: owners and managers). Puts its items back into stock. */
export async function cancelOrderAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  // The dialog lists the order's lines (`lines`, "12,13") and sends `restock-12` for each one ticked.
  const lines = form.get('lines')
  if (typeof lines === 'string') {
    form.set(
      'restock',
      lines
        .split(',')
        .filter((id) => form.get(`restock-${id}`) === 'on')
        .join(','),
    )
  }
  return run('orders.cancel', form, (staff, input) => cancelOrder(staff, input), { stock: true })
}

/** Release the items of an unpaid order (orders.cancel). */
export async function releaseUnpaidOrderAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('orders.cancel', form, (staff, input) => releaseUnpaidOrder(staff, input), { stock: true })
}

/** Add note (orders.note). */
export async function addNoteAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('orders.note', form, (staff, input) => addOrderNote(staff, input))
}

/** Issue refund (refunds.issue: owners and managers): full or partial, or one payment marked refund due. */
export async function issueRefundAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('refunds.issue', form, (staff, input) => issueRefund(staff, input))
}

/** Pay a refund recorded as to pay (refunds.issue). */
export async function payRefundAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('refunds.issue', form, (staff, input) => payRefund(staff, input))
}

/** Delivery attempt failed (orders.fulfil). */
export async function recordAttemptAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('orders.fulfil', form, (staff, input) => recordAttempt(staff, input))
}

/** Returned to us: the parcel is back (orders.fulfil). */
export async function markReturnedToUsAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('orders.fulfil', form, (staff, input) => markReturnedToUs(staff, input))
}

/** Lost by the courier: send again, or cancel and refund (orders.cancel). */
export async function reportLostAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('orders.cancel', form, (staff, input) => reportLost(staff, input), { stock: true })
}

/** Back to To pack (orders.fulfil). */
export async function undoPackedAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('orders.fulfil', form, (staff, input) => undoPacked(staff, input))
}

/** Change courier or AWB (orders.fulfil). */
export async function changeParcelAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('orders.fulfil', form, (staff, input) => changeParcel(staff, input))
}

/** Remove the latest tracking update (orders.fulfil). */
export async function removeTrackingAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('orders.fulfil', form, (staff, input) => removeTrackingUpdate(staff, input))
}

/** Undo Delivered within a day (orders.edit: owners and managers). */
export async function undoDeliveredAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('orders.edit', form, (staff, input) => undoDelivered(staff, input))
}

/** Hold (orders.fulfil). */
export async function holdOrderAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('orders.fulfil', form, (staff, input) => holdOrder(staff, input))
}

/** Release from hold (orders.fulfil). */
export async function releaseHoldAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('orders.fulfil', form, (staff, input) => releaseHold(staff, input))
}

/** Edit details, before the order is dispatched (orders.edit). */
export async function correctOrderAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('orders.edit', form, (staff, input) => correctOrder(staff, input))
}

/** Cancel an item, or some of its quantity, before the order is dispatched (orders.cancel). */
export async function cancelItemAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('orders.cancel', form, (staff, input) => cancelItem(staff, input), { stock: true })
}

/** Change the size of an item before the order is dispatched (orders.edit). */
export async function changeItemSizeAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('orders.edit', form, (staff, input) => changeItemSize(staff, input), { stock: true })
}

/** Paid another way: an unpaid order was paid outside the checkout (orders.edit). */
export async function markPaidAnotherWayAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('orders.edit', form, (staff, input) => markPaidAnotherWay(staff, input))
}

/** Remove a note: one’s own, or anyone’s for owners and managers (orders.note). */
export async function removeNoteAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('orders.note', form, (staff, input) => removeOrderNote(staff, input))
}

/** Withdraw a refund that has not been paid (refunds.issue). */
export async function withdrawRefundAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('refunds.issue', form, (staff, input) => withdrawRefund(staff, input))
}

/** Record the courier’s payment for the orders ticked (`order-SF-0401`), under Cash with the courier (orders.edit). */
export async function recordCourierPaymentAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  const ticked = [...form.keys()].filter((name) => name.startsWith('order-')).map((name) => name.slice('order-'.length))
  form.set('orders', ticked.join(','))
  return run('orders.edit', form, (staff, input) => recordCourierPayment(staff, input))
}

/** Remove a courier’s payment recorded by mistake (orders.edit). */
export async function removeCourierPaymentAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('orders.edit', form, (staff, input) => removeCourierPayment(staff, input))
}

/* ───────────────────────── Several at once ───────────────────────── */

const NOT_SAVED = 'Your changes could not be saved. Please try again.'

/** Mark the orders ticked on the list as packed (orders.fulfil). */
export async function markManyPackedAction(form: FormData): Promise<TogetherResult> {
  const access = await authorizeStaff('orders.fulfil')
  if (!access.ok) return access
  const seen = seenOfEach.safeParse(form.get('seen'))
  if (!seen.success) return { ok: false, message: 'Please reload the page and try again.' }
  try {
    const result = await sameAnswer(form, () => markManyPacked(access.staff, numbersFrom(String(form.get('orders') ?? '')) ?? [], seen.data))
    refresh()
    return result
  } catch (error) {
    console.error('[admin/orders] marking orders as packed failed', error)
    return { ok: false, message: NOT_SAVED }
  }
}

/** Dispatch the packed orders with an AWB on the dispatch table (orders.fulfil). `key` is the table's own (`useSendOnce`). */
export async function dispatchManyAction(rows: DispatchRow[], key?: unknown): Promise<DispatchResult> {
  const access = await authorizeStaff('orders.fulfil')
  if (!access.ok) return access
  const parsed = dispatchRows.safeParse(rows)
  if (!parsed.success) return { ok: false, message: NOT_SAVED }
  try {
    const result = await sameAnswer({ [FORM_KEY]: key, rows: parsed.data }, () => dispatchMany(access.staff, parsed.data))
    refresh()
    return result
  } catch (error) {
    console.error('[admin/orders] dispatching orders failed', error)
    return { ok: false, message: NOT_SAVED }
  }
}

/* ───────────────────────── New order ───────────────────────── */

const NOT_ANSWERED = 'This could not be loaded. Please try again.'

/** The customer with a mobile number, and what is known of their PIN code; null for a new customer (orders.edit). */
export async function findCustomerAction(mobile: string): Promise<{ ok: true; customer: FoundCustomer | null; place: PinCheckResult | null } | { ok: false; message: string }> {
  const access = await authorizeStaff('orders.edit')
  if (!access.ok) return access
  try {
    const found = await findCustomer(access.staff, mobile)
    if (!found.ok) return found
    const place = found.customer?.address ? await checkPinAction(found.customer.address.pin) : null
    return { ...found, place: place?.ok ? place : null }
  } catch (error) {
    console.error('[admin/orders] finding a customer failed', error)
    return { ok: false, message: NOT_ANSWERED }
  }
}

/** The sizes on sale that match what staff type (orders.edit). */
export async function searchItemsAction(typed: string): Promise<({ ok: true } & ItemsFound) | { ok: false; message: string }> {
  const access = await authorizeStaff('orders.edit')
  if (!access.ok) return access
  try {
    return { ok: true, ...(await searchItems(typedSearch(typed))) }
  } catch (error) {
    console.error('[admin/orders] searching items failed', error)
    return { ok: false, message: NOT_ANSWERED }
  }
}

/** What New order is told, a refusal with what is known of its PIN code now. */
export type NewOrderAnswer = NewOrderResult & { place?: PinCheckResult }

/**
 * Place the order New order shows (orders.edit). Refused, the form is given what the next try is counted with: the
 * shop's rules, its offers and the time (the page, read again) and the delivery to its PIN code. With those it was
 * opened with, a total that has changed since would be refused every time.
 */
export async function createOrderAction(_previous: NewOrderAnswer | null, form: FormData): Promise<NewOrderAnswer> {
  const access = await authorizeStaff('orders.edit')
  if (!access.ok) return access
  const f = textFields(form)
  const { fullName, pin, line1, line2, landmark, city, stateCode } = f
  try {
    const result = await createOrder(access.staff, {
      ...f,
      id: f[FORM_KEY],
      replaces: f.replaces || null,
      handedOver: f.handedOver === 'on',
      waiveFees: f.waiveFees === 'on',
      whatsappUpdates: f.whatsappUpdates === 'on',
      lines: JSON.parse(f.lines ?? '[]') as unknown,
      expectedTotal: Number(f.expectedTotal),
      address: { fullName, pin, line1, line2, landmark, city, stateCode },
    })
    refresh()
    if (!result.ok) {
      const place = f.pin ? await checkPinAction(f.pin) : null
      return place?.ok ? { ...result, place } : result
    }
    revalidateTag('stock', 'max')
    return result
  } catch (error) {
    console.error('[admin/orders] a new order failed', error)
    return { ok: false, message: 'The order could not be placed. Please try again.' }
  }
}
