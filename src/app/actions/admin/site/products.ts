'use server'

import { searchShopProducts, type PickedProduct } from '@/server/admin/site/products'
import { authorizeStaff } from '@/server/admin/session'

/** Products in the shop matching `q` (name, fabric or address), for ProductPicker: twenty from place `from`, and how many there are. Everyone in the office. */
export async function pickerProductsAction(q: string, from = 0): Promise<{ ok: true; products: PickedProduct[]; total: number } | { ok: false; message: string }> {
  const access = await authorizeStaff('content.view')
  if (!access.ok) return { ok: false, message: access.message }
  return { ok: true, ...(await searchShopProducts(typeof q === 'string' ? q.slice(0, 80) : '', Number.isSafeInteger(from) && from > 0 ? from : 0)) }
}
