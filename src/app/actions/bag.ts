'use server'

import { refresh } from 'next/cache'
import { isRowId } from '@/lib/ids'
import { NO_LONGER_AVAILABLE } from '@/lib/no-longer-available'
import { addToBag, enterCode, getCart, LINE_GONE, moveLineToWishlist, moveSavedToBag, removeCode, removeLine, setLineQuantity, type BagResult, type CartView } from '@/server/cart'
import { clientAddress, takeRate, waitPhrase } from '@/server/rate-limit'
import { getViewer } from '@/server/session'

/**
 * Bag mutations. Each returns the updated bag so the drawer can redraw without a reload. The
 * arguments come from the browser, so each is checked before it reaches the database.
 */

const GONE: BagResult = { ok: false, message: LINE_GONE }

/** The current bag, for opening the drawer from the header. */
export async function getCartAction(): Promise<CartView> {
  return getCart()
}

export async function addToBagAction(variantId: number, quantity = 1): Promise<BagResult> {
  if (!isRowId(variantId)) return { ok: false, message: NO_LONGER_AVAILABLE }
  const result = await addToBag(variantId, quantity)
  if (result.ok) refresh()
  return result
}

/** Moves an item saved in the wishlist to the bag, in one step: neither lost nor added twice when the connection fails halfway. */
export async function moveToBagAction(variantId: number, productId: number, colourId: number): Promise<BagResult> {
  if (!isRowId(variantId) || !isRowId(productId) || !isRowId(colourId)) return { ok: false, message: NO_LONGER_AVAILABLE }
  const result = await moveSavedToBag(variantId, productId, colourId)
  // Refused with the bag, it had left the wishlist: the page is drawn again without it.
  if (result.cart) refresh()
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

const HOUR = 3600

/** Applies a discount code (STITCHFORD.md §6). Attempts are limited, so codes cannot be guessed by trying them. */
export async function enterCodeAction(typed: unknown): Promise<BagResult> {
  const [viewer, address] = await Promise.all([getViewer(), clientAddress()])
  const allowed = await takeRate([
    { bucket: 'discount:session', key: viewer?.sessionId ?? null, max: 20, windowSeconds: HOUR },
    { bucket: 'discount:address', key: address, max: 60, windowSeconds: HOUR },
  ])
  if (!allowed.ok) return { ok: false, message: `Too many attempts. Please try again in ${waitPhrase(allowed.retryInSeconds)}.` }
  const result = await enterCode(typeof typed === 'string' ? typed.slice(0, 100) : '')
  if (result.ok) refresh()
  return result
}

export async function removeCodeAction(): Promise<BagResult> {
  const result = await removeCode()
  if (result.ok) refresh()
  return result
}
