'use server'

import { refresh, revalidateTag } from 'next/cache'
import type { AdminResult } from '@/lib/admin-result'
import type { Permission } from '@/server/admin/permissions'
import { cancelReturn, markExchanged, markPickedUp, markReceived, refundReturn, type ReceiveInput } from '@/server/admin/returns'
import { authorizeStaff, type StaffViewer } from '@/server/admin/session'

/*
 * The steps on a return's page in the office (src/app/(admin)/admin/(office)/returns/[number]).
 * Each checks who is signed in and their permission here, then again in src/server/admin/returns.ts,
 * which validates, changes the return in one transaction with its audit entry and stock movements,
 * and messages the customer. On success stock is revalidated where it moved and the pages that
 * read the return (the office's and the customer's account) are refreshed.
 */

type Step = (staff: StaffViewer, form: FormData) => Promise<AdminResult>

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
    result = await step(access.staff, form)
  } catch (error) {
    console.error('[admin/returns] a step failed', error)
    return { ok: false, message: 'That did not go through. Nothing was changed; please try again.' }
  }
  if (result.ok) {
    if (options.stock) revalidateTag('stock', 'max')
    refresh()
  }
  return result
}

/** Mark picked up (returns.process). Exchange sizes handed over at the visit leave stock. */
export async function markPickedUpAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('returns.process', form, (staff, data) => markPickedUp(staff, fieldsOf(data)), { stock: true })
}

/**
 * The receive form's fields as markReceived reads them: `lines` lists the return's line ids
 * ("12,13"); each line has `restock-12` (a ticked box sends "on") and `note-12`.
 */
function receiveInputOf(form: FormData): ReceiveInput {
  const ids = String(form.get('lines') ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)
  return {
    number: String(form.get('number') ?? ''),
    lines: ids.map((id) => ({
      id: Number(id),
      restock: form.get(`restock-${id}`) === 'on',
      note: String(form.get(`note-${id}`) ?? ''),
    })),
  }
}

/** Mark received: each piece restocked or not, with its condition (returns.process). */
export async function markReceivedAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('returns.process', form, (staff, data) => markReceived(staff, receiveInputOf(data)), { stock: true })
}

/** Refund a received return (refunds.issue: owners and managers). */
export async function refundReturnAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('refunds.issue', form, (staff, data) => refundReturn(staff, fieldsOf(data)))
}

/** Mark exchanged: close a received exchange (returns.process). */
export async function markExchangedAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('returns.process', form, (staff, data) => markExchanged(staff, fieldsOf(data)))
}

/** Cancel a return before pickup (returns.cancel: owners and managers). */
export async function cancelReturnAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('returns.cancel', form, (staff, data) => cancelReturn(staff, fieldsOf(data)))
}
