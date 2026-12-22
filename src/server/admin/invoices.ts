import 'server-only'

import { z } from 'zod'
import { invalid, refused, type AdminResult } from '@/lib/admin-result'
import { documentNumber } from '@/lib/invoice'
import { invoiceCounter, setNextInvoiceNumber } from '../invoices'
import { getSettings } from '../site'
import { recordAction } from './audit'
import { can } from './permissions'
import type { Actor } from './refunds'
import { refusalFor } from './session'
import { transact } from './tx'

const nextSchema = z.object({
  next: z.coerce.number({ error: 'Enter the next number in digits.' }).int('Enter a whole number.').min(1, 'Enter 1 or higher.').max(999_999, 'Enter 999999 or lower.'),
})

/** Moves the next invoice number of this financial year on (owners only), never to one already used. */
export async function changeNextInvoiceNumber(actor: Actor, raw: unknown, now = new Date()): Promise<AdminResult> {
  if (!can(actor.role, 'settings.edit')) return refused(refusalFor('settings.edit'))
  const parsed = nextSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const { next } = parsed.data
  const { contact } = await getSettings()
  return transact(async (tx): Promise<AdminResult> => {
    const { year, last } = await invoiceCounter(now, tx)
    if (!(await setNextInvoiceNumber(tx, next, now))) {
      return { ok: false, message: 'Please check the details.', fieldErrors: { next: `Number ${last} is already used. Enter ${last + 1} or higher.` } }
    }
    const number = documentNumber(contact.invoice.prefix, year, next)
    await recordAction(tx, actor, 'invoice.number_changed', 'document', 'settings.contact', { from: last + 1, to: next })
    return { ok: true, message: `The next invoice will be ${number}.` }
  })
}
