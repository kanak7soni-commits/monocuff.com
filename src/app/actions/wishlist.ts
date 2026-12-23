'use server'

import { refresh } from 'next/cache'
import { isRowId } from '@/lib/ids'
import { NO_LONGER_AVAILABLE } from '@/lib/no-longer-available'
import { LONGEST_SIZE } from '@/lib/sizes'
import { addToWishlist, removeFromWishlist, setWishlistSize, type WishlistChoice } from '@/server/wishlist'

/** What the wishlist holds after a press: the product in that colour, or not (with the size it had, for Undo); or why it could not be saved. */
export type WishlistResult = { ok: true; saved: true } | { ok: true; saved: false; size: string | null } | { ok: false; message: string }

const colourIn = (colourId: unknown) => (isRowId(colourId) ? colourId : null)
const isSize = (size: unknown): size is string => typeof size === 'string' && size.length <= LONGEST_SIZE

/**
 * Saves a product in the colour it is shown in and the size chosen, or takes it out: whichever is asked for,
 * and nothing when it already is so, since the page may have been drawn before another tab changed the
 * wishlist. A piece no longer on sale (on a page drawn before its side was turned off) is refused and the
 * page left as it is, so the heart can say why (SIDES.md §18.4) instead of the page being drawn again as a
 * missing one.
 */
export async function setWishlistAction(productId: number, choice: WishlistChoice, wanted: boolean): Promise<WishlistResult> {
  if (!isRowId(productId)) return { ok: false, message: NO_LONGER_AVAILABLE }
  const colourId = colourIn(choice?.colourId)
  if (!wanted) {
    const size = await removeFromWishlist(productId, colourId)
    refresh()
    return { ok: true, saved: false, size }
  }
  if (!(await addToWishlist(productId, { colourId, size: isSize(choice?.size) ? choice.size : null }))) return { ok: false, message: NO_LONGER_AVAILABLE }
  refresh()
  return { ok: true, saved: true }
}

export async function setWishlistSizeAction(productId: number, colourId: number, size: string | null): Promise<void> {
  if (!isRowId(productId) || !isRowId(colourId) || (size !== null && !isSize(size))) return
  await setWishlistSize(productId, colourId, size)
}
