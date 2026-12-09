'use server'

import { searchShopProducts, type PickedProduct } from '@/server/admin/site/products'
import { authorizeStaff } from '@/server/admin/session'

/** Products in the shop matching `q` (name, fabric or address), for ProductPicker: at most 20. Everyone in the office. */
export async function pickerProductsAction(q: string): Promise<{ ok: true; products: PickedProduct[] } | { ok: false; message: string }> {
  const access = await authorizeStaff('content.view')
  if (!access.ok) return { ok: false, message: access.message }
  return { ok: true, products: await searchShopProducts(typeof q === 'string' ? q.slice(0, 80) : '') }
}
