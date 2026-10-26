'use server'

import { refresh } from 'next/cache'
import { addToBag, getCart, moveLineToWishlist, removeLine, setGiftOptions, setLineQuantity, type BagResult, type CartView } from '@/server/cart'

/** Bag mutations. Each returns the updated bag so the drawer can redraw without a reload. */

/** The current bag, for opening the drawer from the header. */
export async function getCartAction(): Promise<CartView> {
  return getCart()
}

export async function addToBagAction(variantId: number, quantity = 1): Promise<BagResult> {
  const result = await addToBag(variantId, quantity)
  if (result.ok) refresh()
  return result
}

export async function setQuantityAction(lineId: number, quantity: number): Promise<BagResult> {
  const result = await setLineQuantity(lineId, quantity)
  if (result.ok) refresh()
  return result
}

export async function removeLineAction(lineId: number): Promise<BagResult> {
  const result = await removeLine(lineId)
  if (result.ok) refresh()
  return result
}

export async function moveToWishlistAction(lineId: number): Promise<BagResult> {
  const result = await moveLineToWishlist(lineId)
  if (result.ok) refresh()
  return result
}

export async function setGiftAction(giftWrap: boolean, giftNote: string | null): Promise<BagResult> {
  return setGiftOptions(giftWrap, giftNote)
}
