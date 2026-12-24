'use server'

import { refresh } from 'next/cache'
import type { AdminResult } from '@/lib/admin-result'
import { formValues } from '@/lib/form-values'
import { sendMessageAgain, sendTestEmail, sendWaitingMessages, writeToCustomer } from '@/server/admin/messages'
import { authorizeStaff } from '@/server/admin/session'
import { sameAnswer } from '@/server/once'

/** Queue an email a member of staff has written to a customer. */
export async function writeToCustomerAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  const access = await authorizeStaff('messages.send')
  if (!access.ok) return access
  try {
    const result = await writeToCustomer(access.staff, formValues(form))
    if (result.ok) refresh()
    return result
  } catch (error) {
    console.error('[admin/messages] an email could not be queued', error)
    return { ok: false, message: 'The email could not be queued. Please try again.' }
  }
}

/** Sends one message to its customer now: one that failed, is waiting or was never sent, or a copy of one that was (`id`). */
export async function sendMessageAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  const access = await authorizeStaff('messages.send')
  if (!access.ok) return { ok: false, message: access.message }
  const result = await sameAnswer(form, () => sendMessageAgain(access.staff, String(form.get('id') ?? '')), { kept: 'The message has been sent.' })
  // A refusal changes what the list says of the message too, but may take it out of the list, and the dialog that says why with it: the list is read again as that closes (SendMessage).
  if (result.ok) refresh()
  return result
}

/** Sends a test email to the member of staff who presses it. */
export async function sendTestEmailAction(): Promise<AdminResult> {
  const access = await authorizeStaff('messages.send')
  if (!access.ok) return { ok: false, message: access.message }
  const result = await sendTestEmail(access.staff)
  refresh()
  return result
}

/** Tries every waiting message now. */
export async function sendWaitingAction(): Promise<AdminResult> {
  const access = await authorizeStaff('messages.send')
  if (!access.ok) return { ok: false, message: access.message }
  const result = await sendWaitingMessages(access.staff)
  refresh()
  return result
}
