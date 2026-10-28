'use server'

import { refresh } from 'next/cache'
import { addToWishlist, setWishlistSize, toggleWishlist } from '@/server/wishlist'

/** Returns true when the product is now in the wishlist. */
export async function toggleWishlistAction(productId: number): Promise<boolean> {
  const saved = await toggleWishlist(productId)
  refresh()
  return saved
}

export async function setWishlistSizeAction(productId: number, size: string | null): Promise<void> {
  await setWishlistSize(productId, size)
}

/**
 * Puts a piece back in the wishlist with the colour and size it had (the wishlist's Undo), in
 * one step, so the page redrawn by the refresh already shows it as it was. Returns true once it
 * is in the wishlist again.
 */
export async function restoreWishlistAction(
  productId: number,
  options: { colourId?: number | null; size?: string | null } = {},
): Promise<boolean> {
  const id = (value: unknown) => (Number.isSafeInteger(value) && (value as number) > 0 ? (value as number) : null)
  const product = id(productId)
  if (!product) return false
  const size = typeof options.size === 'string' && options.size.length <= 8 ? options.size : null
  await addToWishlist(product, { colourId: id(options.colourId), size })
  refresh()
  return true
}
