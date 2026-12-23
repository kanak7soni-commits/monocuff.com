import 'server-only'

import { z } from 'zod'
import { invalid, refused, type AdminResult } from '@/lib/admin-result'
import { documentNumber } from '@/lib/invoice'
import { lockInvoiceCounter, setNextInvoiceNumber } from '../invoices'
import { getSettings } from '../site'
import { recordAction } from './audit'
import { can } from './permissions'
import type { Actor } from './refunds'
import { refusalFor } from './session'
import { transact } from './tx'

const nextSchema = z.object({
  next: z.coerce.number({ error: 'Enter the next number in digits.' }).int('Enter a whole number.').min(1, 'Enter 1 or higher.').max(999_999, 'Enter 999999 or lower.'),
  /** The next number and the financial year the page showed: the page always sends them. */
  seen: z.string().max(10).optional(),
  seenYear: z.string().max(10).optional(),
})

/**
 * Sets the next invoice number of this financial year (owners only): any number above the last one used,
 * so one typed wrong can be put right until an invoice has it. A page opened before 1 April cannot set the
 * new year's number, and one opened before a colleague moved the number on cannot take that back.
 */
export async function changeNextInvoiceNumber(actor: Actor, raw: unknown, now = new Date()): Promise<AdminResult> {
  if (!can(actor.role, 'settings.edit')) return refused(refusalFor('settings.edit'))
  const parsed = nextSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const { next, seen, seenYear } = parsed.data
  const { contact } = await getSettings()
  return transact(async (tx): Promise<AdminResult> => {
    const { year, last, used } = await lockInvoiceCounter(tx, now)
    if (seenYear !== undefined && seenYear !== year) {
      return { ok: false, conflict: true, message: `The financial year ${year} has begun since you opened this page, and its invoices start again from 1.` }
    }
    if (next <= used) return { ok: false, message: 'Please check the details.', fieldErrors: { next: `Number ${used} is already used. Enter ${used + 1} or higher.` } }
    if (next <= last && seen !== undefined && seen !== String(last + 1)) {
      return { ok: false, conflict: true, message: `The next invoice number has changed since you opened this page. It is now ${documentNumber(contact.invoice.prefix, year, last + 1)}.` }
    }
    await setNextInvoiceNumber(tx, year, next)
    const number = documentNumber(contact.invoice.prefix, year, next)
    await recordAction(tx, actor, 'invoice.number_changed', 'document', 'settings.contact', { from: last + 1, to: next })
    return { ok: true, message: `The next invoice will be ${number}.` }
  })
}
