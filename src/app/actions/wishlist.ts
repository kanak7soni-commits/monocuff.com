'use server'

import { refresh } from 'next/cache'
import { isRowId } from '@/lib/ids'
import { LONGEST_SIZE } from '@/lib/sizes'
import { addToWishlist, setWishlistSize, toggleWishlistChange } from '@/server/wishlist'

/**
 * Returns true when the product is now in the wishlist. Nothing changed (a piece no longer on sale,
 * on a page drawn before its side was turned off) leaves the page as it is, so the heart can say why
 * (SIDES.md §18.4) instead of the page being drawn again as a missing one.
 */
export async function toggleWishlistAction(productId: number): Promise<boolean> {
  if (!isRowId(productId)) return false
  const { saved, changed } = await toggleWishlistChange(productId)
  if (changed) refresh()
  return saved
}

export async function setWishlistSizeAction(productId: number, size: string | null): Promise<void> {
  if (!isRowId(productId) || (size !== null && (typeof size !== 'string' || size.length > LONGEST_SIZE))) return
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
  if (!isRowId(productId)) return false
  const colourId = isRowId(options?.colourId) ? options.colourId : null
  const size = typeof options?.size === 'string' && options.size.length <= LONGEST_SIZE ? options.size : null
  if (!(await addToWishlist(productId, { colourId, size }))) return false
  refresh()
  return true
}
