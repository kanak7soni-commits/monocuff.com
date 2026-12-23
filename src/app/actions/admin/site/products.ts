'use server'

import { typedSearch } from '@/lib/search-words'
import { pickedProducts, searchShopProducts, type PickedProduct } from '@/server/admin/site/products'
import { authorizeStaff } from '@/server/admin/session'

/** Products in the shop matching `q` (name, fabric or address), for ProductPicker: twenty from place `from`, and how many there are. Everyone in the office. */
export async function pickerProductsAction(q: string, from = 0): Promise<{ ok: true; products: PickedProduct[]; total: number } | { ok: false; message: string }> {
  const access = await authorizeStaff('content.view')
  if (!access.ok) return { ok: false, message: access.message }
  return { ok: true, ...(await searchShopProducts(typedSearch(q), Number.isSafeInteger(from) && from > 0 ? from : 0)) }
}

/** The products at these addresses, for a list that knows some of its products only by address: one left out of the answer is not in the catalogue. Everyone in the office. */
export async function namedProductsAction(slugs: string[]): Promise<{ ok: true; products: PickedProduct[] } | { ok: false; message: string }> {
  const access = await authorizeStaff('content.view')
  if (!access.ok) return { ok: false, message: access.message }
  const asked = Array.isArray(slugs) ? slugs.filter((slug) => typeof slug === 'string' && slug.length <= 120).slice(0, 60) : []
  return { ok: true, products: await pickedProducts(asked) }
}
