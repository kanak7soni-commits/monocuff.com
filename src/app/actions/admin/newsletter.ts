'use server'

import { refresh } from 'next/cache'
import { z } from 'zod'
import { refused, type AdminResult } from '@/lib/admin-result'
import { formValues } from '@/lib/form-values'
import { addSubscriber, recordLeavers, removeSubscriber } from '@/server/admin/newsletter'
import { authorizeStaff } from '@/server/admin/session'
import { sameAnswer } from '@/server/once'

const emailField = z.string().trim().toLowerCase().max(254).email()

/** Removes one subscriber (`email`), asked first on Shop, Newsletter. Owners and managers (newsletter.manage). The answer names the address, so it is not kept with the form as the others are (src/server/once.ts). */
export async function removeSubscriberAction(_previous: unknown, form: FormData): Promise<AdminResult> {
  const access = await authorizeStaff('newsletter.manage')
  if (!access.ok) return access
  const email = emailField.safeParse(form.get('email'))
  if (!email.success) return refused('This page is out of date. Please reload it and try again.')
  const result = await removeSubscriber(access.staff, email.data)
  if (result.ok) refresh()
  return result
}

/** Adds a person who asked to receive the newsletter (`email`, `agreed`). */
export async function addSubscriberAction(_previous: unknown, form: FormData): Promise<AdminResult> {
  const access = await authorizeStaff('newsletter.manage')
  if (!access.ok) return access
  const result = await sameAnswer(form, () => addSubscriber(access.staff, formValues(form)), { kept: 'The subscriber has been added to the newsletter list.' })
  if (result.ok) refresh()
  return result
}

/** Marks one or more addresses as unsubscribed (`emails`), keeping the date. */
export async function recordLeaversAction(_previous: unknown, form: FormData): Promise<AdminResult> {
  const access = await authorizeStaff('newsletter.manage')
  if (!access.ok) return access
  const result = await sameAnswer(form, () => recordLeavers(access.staff, String(form.get('emails') ?? '')))
  if (result.ok) refresh()
  return result
}
