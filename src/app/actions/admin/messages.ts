'use server'

import { refresh } from 'next/cache'
import type { AdminResult } from '@/lib/admin-result'
import { sendMessageAgain, sendTestEmail, sendWaitingMessages } from '@/server/admin/messages'
import { authorizeStaff } from '@/server/admin/session'

/** Sends one message to its customer now: one that failed, is waiting or was never sent, or a copy of one that was (`id`). */
export async function sendMessageAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  const access = await authorizeStaff('messages.send')
  if (!access.ok) return { ok: false, message: access.message }
  const result = await sendMessageAgain(access.staff, String(form.get('id') ?? ''))
  // A refusal changes what the list says of the message too.
  refresh()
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
