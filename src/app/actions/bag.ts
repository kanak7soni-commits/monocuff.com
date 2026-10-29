'use server'

import { refresh } from 'next/cache'
import { isRowId } from '@/lib/ids'
import { addToBag, getCart, moveLineToWishlist, removeLine, setGiftOptions, setLineQuantity, type BagResult, type CartView } from '@/server/cart'

/**
 * Bag mutations. Each returns the updated bag so the drawer can redraw without a reload. The
 * arguments come from the browser, so each is checked before it reaches the database.
 */

const GONE: BagResult = { ok: false, message: 'That item is no longer in your bag.' }

/** The current bag, for opening the drawer from the header. */
export async function getCartAction(): Promise<CartView> {
  return getCart()
}

export async function addToBagAction(variantId: number, quantity = 1): Promise<BagResult> {
  if (!isRowId(variantId)) return { ok: false, message: 'This item is no longer available.' }
  const result = await addToBag(variantId, quantity)
  if (result.ok) refresh()
  return result
}

export async function setQuantityAction(lineId: number, quantity: number): Promise<BagResult> {
  if (!isRowId(lineId)) return GONE
  const result = await setLineQuantity(lineId, quantity)
  if (result.ok) refresh()
  return result
}

export async function removeLineAction(lineId: number): Promise<BagResult> {
  if (!isRowId(lineId)) return GONE
  const result = await removeLine(lineId)
  if (result.ok) refresh()
  return result
}

export async function moveToWishlistAction(lineId: number): Promise<BagResult> {
  if (!isRowId(lineId)) return GONE
  const result = await moveLineToWishlist(lineId)
  if (result.ok) refresh()
  return result
}

export async function setGiftAction(giftWrap: boolean, giftNote: string | null): Promise<BagResult> {
  if (typeof giftWrap !== 'boolean' || (giftNote !== null && typeof giftNote !== 'string')) {
    return { ok: false, message: 'We could not save your gift options. Please try again.' }
  }
  return setGiftOptions(giftWrap, giftNote)
}
