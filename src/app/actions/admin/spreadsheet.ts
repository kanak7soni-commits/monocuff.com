'use server'

import { refresh } from 'next/cache'
import { countLabel } from '@/lib/admin-format'
import { refused, type AdminFailure, type ProductOutcome } from '@/lib/admin-result'
import { FORM_KEY } from '@/lib/form-key'
import { SHEET_MAX_TEXT } from '@/lib/product-sheet'
import { can } from '@/server/admin/permissions'
import { authorizeStaff, refusalFor } from '@/server/admin/session'
import { expireCatalogue, revalidateStock } from '@/server/admin/shop-cache'
import { applySheet, planSheet, type SheetPlan } from '@/server/admin/spreadsheet'
import { sameAnswer } from '@/server/once'

/*
 * Prices and stock from an uploaded spreadsheet (/admin/products/spreadsheet), in two steps: the
 * file is read and every change it would make is shown; then the same file is sent again with the
 * key of the plan staff saw, and changed only while that plan still holds.
 */

export type SheetAnswer =
  | AdminFailure
  /** What the file would change; `message` when it is shown again because the shop changed meanwhile. */
  | { ok: true; step: 'plan'; plan: SheetPlan; message?: string }
  | { ok: true; step: 'done'; message: string; refused: ProductOutcome[] }

async function allowed() {
  const access = await authorizeStaff('products.price')
  if (!access.ok) return refused(access.message)
  return can(access.staff.role, 'stock.adjust') ? access : refused(refusalFor('stock.adjust'))
}

const tooLarge = () => refused('This file is too large. Please upload fewer products at a time.')

/** Reads a spreadsheet's text and answers with every change it would make. */
export async function checkSheetAction(text: unknown): Promise<SheetAnswer> {
  const access = await allowed()
  if (!access.ok) return access
  if (typeof text !== 'string') return refused('Please choose a file.')
  if (text.length > SHEET_MAX_TEXT) return tooLarge()
  const plan = await planSheet(text)
  return plan.ok ? { ok: true, step: 'plan', plan } : plan
}

/** Makes the changes staff have seen: `key` is the plan's, `form` the form's own (`useSendOnce`). */
export async function applySheetAction(text: unknown, key: unknown, form?: unknown): Promise<SheetAnswer> {
  const access = await allowed()
  if (!access.ok) return access
  if (typeof text !== 'string' || typeof key !== 'string') return refused('Please choose the file again.')
  if (text.length > SHEET_MAX_TEXT) return tooLarge()
  const answer = await sameAnswer({ [FORM_KEY]: form, text, key }, async (): Promise<SheetAnswer | { ok: false; plan: SheetPlan }> => {
    const plan = await planSheet(text)
    if (!plan.ok) return plan
    if (plan.key !== key) return { ok: false, plan }
    const refusals = await applySheet(access.staff, plan)
    const changed = plan.prices.length + plan.stock.length - refusals.length
    return { ok: true, step: 'done', message: `${countLabel(changed, 'change')} saved.`, refused: refusals }
  })
  if ('plan' in answer) return { ok: true, step: 'plan', plan: answer.plan, message: 'Prices or stock have changed in the shop since you checked the file. Please check the changes again.' }
  if (answer.ok) {
    expireCatalogue()
    revalidateStock()
    refresh()
  }
  return answer
}
