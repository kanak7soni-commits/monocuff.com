'use server'

import { refresh, revalidateTag } from 'next/cache'
import type { AdminResult } from '@/lib/admin-result'
import { addOrderNote, addTrackingEvent, cancelOrder, markDelivered, markPacked, releaseUnpaidOrder, shipOrder } from '@/server/admin/orders'
import { issueRefund, payRefund } from '@/server/admin/refunds'
import { authorizeStaff } from '@/server/admin/session'
import type { Permission } from '@/server/admin/permissions'
import type { StaffViewer } from '@/server/admin/session'

/*
 * The steps on an order's page in the office (src/app/(admin)/admin/(office)/orders/[number]).
 * Each checks who is signed in and their permission here, then again in the server function
 * (src/server/admin/orders.ts, refunds.ts), which validates the form, makes the change in one
 * transaction with its audit entry, and messages the customer. On success the office page and the
 * shop are refreshed: stock that moved is revalidated, and refresh() re-renders the pages that read
 * the order (the customer's account and Track an order read it at request time).
 *
 * Every action has the ConfirmDialog's shape: (previous result, the form's fields) → result.
 */

type Step = (staff: StaffViewer, input: Record<string, string>) => Promise<AdminResult>

/** The form's text fields, by name (files and repeated names are not used by these forms). */
function fieldsOf(form: FormData): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [name, value] of form) if (typeof value === 'string' && !(name in out)) out[name] = value
  return out
}

async function run(permission: Permission, form: FormData, step: Step, options: { stock?: boolean } = {}): Promise<AdminResult> {
  const access = await authorizeStaff(permission)
  if (!access.ok) return access
  let result: AdminResult
  try {
    result = await step(access.staff, fieldsOf(form))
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
