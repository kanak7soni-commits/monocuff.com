'use server'

import { refresh, revalidateTag } from 'next/cache'
import type { AdminResult } from '@/lib/admin-result'
import { textFields } from '@/lib/form-values'
import type { Permission } from '@/server/admin/permissions'
import {
  addReturnNote,
  bookReturn,
  changePickup,
  changeReturnItem,
  closeReturn,
  customerSends,
  saveRefundAccount,
  sendBackRefused,
  sendNewSize,
  undoReceived,
  type BookReturnInput,
} from '@/server/admin/return-changes'
import { cancelReturn, markExchanged, markPickedUp, markReceived, refundReturn, reimburseCourier, type ReceiveInput } from '@/server/admin/returns'
import { authorizeStaff, type StaffViewer } from '@/server/admin/session'
import { sameAnswer } from '@/server/once'

/*
 * The steps on a return's page in the office (src/app/(admin)/admin/(office)/returns/[number]).
 * Each checks who is signed in and their permission here, then again in src/server/admin/returns.ts,
 * which validates, changes the return in one transaction with its audit entry and stock movements,
 * and messages the customer. On success stock is revalidated where it moved and the pages that
 * read the return (the office's and the customer's account) are refreshed. A form sent again after
 * a lost connection is given the answer it had (src/server/once.ts).
 */

type Step = (staff: StaffViewer, form: FormData) => Promise<AdminResult>

async function run(permission: Permission, form: FormData, step: Step, options: { stock?: boolean } = {}): Promise<AdminResult> {
  const access = await authorizeStaff(permission)
  if (!access.ok) return access
  let result: AdminResult
  try {
    result = await sameAnswer(form, () => step(access.staff, form))
  } catch (error) {
    console.error('[admin/returns] a step failed', error)
    return { ok: false, message: 'Your changes could not be saved. Please try again.' }
  }
  if (result.ok) {
    if (options.stock) revalidateTag('stock', 'max')
    refresh()
  }
  return result
}

/** Mark picked up (returns.process). Exchange sizes handed over at the visit leave stock. */
export async function markPickedUpAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('returns.process', form, (staff, data) => markPickedUp(staff, textFields(data)), { stock: true })
}

/**
 * The receive form's fields as markReceived reads them: `lines` lists the return's line ids
 * ("12,13"); each line has `received-12`, `restock-12` (how many go back into stock), `refused-12`
 * (a ticked box sends "on") with `refusal-12`, and `note-12`.
 */
function receiveInputOf(form: FormData): ReceiveInput {
  const fields = textFields(form)
  const text = (name: string) => fields[name] ?? ''
  return {
    number: text('number'),
    lines: lineIds(form).map((id) => ({
      id: Number(id),
      // An empty box is not a count of none.
      received: text(`received-${id}`).trim() || NaN,
      restock: text(`restock-${id}`) || '0',
      accepted: form.get(`refused-${id}`) !== 'on',
      refusal: text(`refusal-${id}`),
      note: text(`note-${id}`),
    })),
  }
}

const lineIds = (form: FormData) =>
  String(form.get('lines') ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)

/** Mark received: each item counted, accepted or refused, and restocked or not (returns.process). */
export async function markReceivedAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('returns.process', form, async (staff, data) => byLine(await markReceived(staff, receiveInputOf(data)), lineIds(data)), { stock: true })
}

/** A problem with "lines.0.refusal" belongs to the form's field "refusal-12". */
function byLine(result: AdminResult, ids: readonly string[]): AdminResult {
  if (result.ok || !result.fieldErrors) return result
  const named = Object.entries(result.fieldErrors).map(([path, problem]) => {
    const at = /^lines\.(\d+)\.(\w+)$/.exec(path)
    return [at ? `${at[2] === 'accepted' ? 'refused' : at[2]}-${ids[Number(at[1])]}` : path, problem]
  })
  return { ...result, fieldErrors: Object.fromEntries(named) }
}

/** Book a return for a customer (returns.process; against the policy, returns.cancel): `lines` lists the order lines chosen. */
export async function bookReturnAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult<{ returnNumber?: string }>> {
  const input = (data: FormData): BookReturnInput => {
    const fields = textFields(data)
    const of = (id: string) => (name: string) => fields[`${name}-${id}`] ?? ''
    return {
      ...(fields as unknown as Omit<BookReturnInput, 'lines'>),
      lines: lineIds(data).map((id) => {
        const text = of(id)
        return { orderLineId: Number(id), quantity: text('quantity'), reason: text('reason'), comment: text('comment'), outcome: text('outcome') }
      }),
    }
  }
  return run('returns.process', form, async (staff, data) => byLine(await bookReturn(staff, input(data)), lineIds(data)))
}

/** Change an item to a refund or another size (returns.process). */
export async function changeReturnItemAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('returns.process', form, (staff, data) => changeReturnItem(staff, textFields(data)))
}

/** Change pickup: day, address, courier and AWB (returns.process). */
export async function changePickupAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('returns.process', form, (staff, data) => changePickup(staff, textFields(data)))
}

/** The customer sends the parcel (returns.process). */
export async function customerSendsAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('returns.process', form, (staff, data) => customerSends(staff, textFields(data)))
}

/** Send the new size of an exchange (returns.process): it leaves stock. */
export async function sendNewSizeAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('returns.process', form, (staff, data) => sendNewSize(staff, textFields(data)), { stock: true })
}

/** Send refused items back to the customer (returns.process). */
export async function sendBackRefusedAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('returns.process', form, (staff, data) => sendBackRefused(staff, textFields(data)))
}

/** Undo Received, for a return marked by mistake (returns.process): what went back into stock leaves it again. With `again`, Check items again: it stays there. */
export async function undoReceivedAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('returns.process', form, (staff, data) => undoReceived(staff, textFields(data)), { stock: true })
}

/** Close a received return without a refund (returns.cancel: owners and managers). */
export async function closeReturnAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('returns.cancel', form, (staff, data) => closeReturn(staff, textFields(data)))
}

/** Keep the account a refund goes to (returns.process). */
export async function saveRefundAccountAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('returns.process', form, (staff, data) => saveRefundAccount(staff, textFields(data)))
}

/** An internal note on the return (orders.note). */
export async function addReturnNoteAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('orders.note', form, (staff, data) => addReturnNote(staff, textFields(data)))
}

/** Refund a received return (refunds.issue: owners and managers). */
export async function refundReturnAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('refunds.issue', form, (staff, data) => refundReturn(staff, textFields(data)))
}

/** Reimburse the courier charge of a parcel the customer sent (refunds.issue: owners and managers). */
export async function reimburseCourierAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('refunds.issue', form, (staff, data) => reimburseCourier(staff, textFields(data)))
}

/** Mark exchanged: close a received exchange (returns.process). */
export async function markExchangedAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('returns.process', form, (staff, data) => markExchanged(staff, textFields(data)))
}

/** Cancel a return before pickup (returns.cancel: owners and managers). */
export async function cancelReturnAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('returns.cancel', form, (staff, data) => cancelReturn(staff, textFields(data)))
}
