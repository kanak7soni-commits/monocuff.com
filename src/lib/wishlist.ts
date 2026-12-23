/**
 * What tells one entry of the wishlist from another: the product and the colour it is shown in, since each
 * colour of a product is saved on its own. The hearts, the wishlist page and the bag's wishlist go by it. Pure.
 */
export function wishlistKey({ productId, colourId }: { productId: number; colourId: number | null }): string {
  return `${productId}-${colourId ?? ''}`
}
