'use server'

import { refresh } from 'next/cache'
import { stockAdjustSchema } from '@/lib/admin-products'
import { invalid, type AdminResult } from '@/lib/admin-result'
import { authorizeStaff } from '@/server/admin/session'
import { revalidateStock } from '@/server/admin/shop-cache'
import { adjustStock } from '@/server/admin/stock'

/**
 * A stock adjustment from the Stock screen or a size's history (ADMIN.md, screen 6): pieces
 * received, damaged or lost, or the number counted on the shelf, with an optional note. Every
 * role may adjust stock (stock.adjust). Written to the stock ledger; a size that comes back into
 * stock sends its waiting Notify me requests their message. Answers with the stock after it.
 */
export async function adjustStockAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult<{ stock?: number; notified?: number }>> {
  const access = await authorizeStaff('stock.adjust')
  if (!access.ok) return { ok: false, message: access.message }
  const parsed = stockAdjustSchema.safeParse(Object.fromEntries(form))
  if (!parsed.success) return invalid(parsed.error, 'Please check the adjustment.')
  const result = await adjustStock(access.staff, parsed.data)
  if (result.ok) {
    revalidateStock()
    refresh()
  }
  return result
}
