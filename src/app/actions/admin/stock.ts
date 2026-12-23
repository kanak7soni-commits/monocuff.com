'use server'

import { refresh } from 'next/cache'
import { productStockFrom, stockAdjustSchema } from '@/lib/admin-products'
import { invalid, type AdminResult } from '@/lib/admin-result'
import { formValues } from '@/lib/form-values'
import { authorizeStaff } from '@/server/admin/session'
import { revalidateStock } from '@/server/admin/shop-cache'
import { adjustProductStock, adjustStock } from '@/server/admin/stock'

/**
 * A stock adjustment from the Stock screen or a size's history (ADMIN.md, screen 6): pieces
 * received, damaged or lost, or the number counted on the shelf, with an optional note. Every
 * role may adjust stock (stock.adjust). Written to the stock ledger; a size left in stock sends its
 * waiting Notify me requests their message. Answers with the stock after it. A refusal brings the
 * page's stock up to date too: a count overtaken by an order is then made again against what is there.
 */
export async function adjustStockAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult<{ stock?: number; notified?: number }>> {
  const access = await authorizeStaff('stock.adjust')
  if (!access.ok) return { ok: false, message: access.message }
  const sent = formValues(form)
  const parsed = stockAdjustSchema.safeParse(sent)
  if (!parsed.success) return invalid(parsed.error, 'Please check the highlighted fields.')
  const result = await adjustStock(access.staff, parsed.data, sent)
  if (result.ok) revalidateStock()
  refresh()
  return result
}

/**
 * Stock for a whole product at once (/admin/products/<slug>/stock): `product`, one `reason` and
 * `note`, and a `quantity.<variant id>` for each size to change. All saved together or none; a
 * refusal brings the page's stock up to date, as above.
 */
export async function adjustProductStockAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  const access = await authorizeStaff('stock.adjust')
  if (!access.ok) return { ok: false, message: access.message }
  const read = productStockFrom(form)
  if (!read.ok) return { ok: false, message: 'Please check the highlighted fields.', fieldErrors: read.errors }
  const result = await adjustProductStock(access.staff, String(form.get('product') ?? ''), read.input, formValues(form))
  if (result.ok) revalidateStock()
  refresh()
  return result
}
