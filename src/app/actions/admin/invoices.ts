'use server'

import { refresh } from 'next/cache'
import type { AdminResult } from '@/lib/admin-result'
import { changeNextInvoiceNumber } from '@/server/admin/invoices'
import { authorizeStaff } from '@/server/admin/session'
import { sameAnswer } from '@/server/once'

/** Settings, Contact and legal: the next invoice number (settings.edit: owners). */
export async function changeNextInvoiceAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  const access = await authorizeStaff('settings.edit')
  if (!access.ok) return access
  try {
    const result = await sameAnswer(form, () => changeNextInvoiceNumber(access.staff, { next: form.get('next'), seen: form.get('seen') ?? '', seenYear: form.get('seenYear') ?? '' }))
    if (result.ok) refresh()
    return result
  } catch (error) {
    console.error('[admin/invoices] the next number could not be changed', error)
    return { ok: false, message: 'Your changes could not be saved. Please try again.' }
  }
}
