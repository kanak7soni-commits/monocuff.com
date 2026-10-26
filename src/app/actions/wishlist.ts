'use server'

import { refresh } from 'next/cache'
import { setWishlistSize, toggleWishlist } from '@/server/wishlist'

/** Returns true when the product is now in the wishlist. */
export async function toggleWishlistAction(productId: number): Promise<boolean> {
  const saved = await toggleWishlist(productId)
  refresh()
  return saved
}

export async function setWishlistSizeAction(productId: number, size: string | null): Promise<void> {
  await setWishlistSize(productId, size)
}
