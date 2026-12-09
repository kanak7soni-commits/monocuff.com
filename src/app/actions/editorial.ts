'use server'

import { getVariantStock, MAX_PRODUCTS_PER_READ } from '@/server/editorial'

export type LookStockResult = { ok: true; stock: Record<number, number> } | { ok: false; message: string }

/**
 * Live stock by variant id for the pieces in "Shop the look" and "Shop the story", read when the
 * panel opens so the size buttons show what can be bought now.
 */
export async function lookStockAction(productIds: number[]): Promise<LookStockResult> {
  if (!Array.isArray(productIds) || productIds.length === 0 || productIds.length > MAX_PRODUCTS_PER_READ) {
    return { ok: false, message: 'We could not check the sizes just now. Please try again.' }
  }
  if (!productIds.every((id) => Number.isInteger(id) && id > 0)) {
    return { ok: false, message: 'We could not check the sizes just now. Please try again.' }
  }
  try {
    return { ok: true, stock: await getVariantStock(productIds) }
  } catch {
    return { ok: false, message: 'We could not check the sizes just now. Please try again.' }
  }
}
