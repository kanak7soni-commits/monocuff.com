import 'server-only'

import { asc, desc, eq, inArray } from 'drizzle-orm'
import { cache } from 'react'
import type { Paise } from '@/lib/money'
import type { SizeSystem } from '@/lib/sizes'
import { getProduct, type ImageData } from './catalog'
import { db } from './db/client'
import { addresses, products, variants } from './db/schema'
import { getSignedInUser } from './session'
import { getWishlist } from './wishlist'

/**
 * Request-time reads about the shopper for the product and wishlist pages: the PIN code of a
 * signed-in customer's saved address, and the wishlist with live stock. Each reads the session
 * cookie, so render whatever uses them inside a Suspense boundary.
 */

/** The PIN code of the signed-in customer's default (else most recent) address, or null. */
export async function getSavedPin(): Promise<string | null> {
  const user = await getSignedInUser()
  if (!user) return null
  const [row] = await db
    .select({ pin: addresses.pin })
    .from(addresses)
    .where(eq(addresses.userId, user.id))
    .orderBy(desc(addresses.isDefault), desc(addresses.createdAt))
    .limit(1)
  return row?.pin ?? null
}

export interface WishlistSize {
  size: string
  variantId: number
  /** Live stock in the colour saved. */
  stock: number
}

export interface WishlistPiece {
  productId: number
  slug: string
  href: string
  name: string
  fabricLine: string
  price: Paise
  compareAtPrice: Paise | null
  sizeSystem: SizeSystem
  /** The full-length photograph, as on the cards. */
  image: ImageData
  /** The colour saved with the piece, else the colour photographed. */
  colour: { id: number; name: string; hex: string }
  sizes: WishlistSize[]
  /** The size chosen on the wishlist (or when it was saved), if it is still made. */
  size: string | null
}

export interface WishlistView {
  signedIn: boolean
  /** Most recently saved first. */
  pieces: WishlistPiece[]
}

/**
 * The viewer's wishlist with what the Wishlist board shows for each piece: the photograph, price,
 * colour, and each size with its live stock, so a sold-out or low size reads as such.
 * Pieces no longer sold are left out. Read once per request, however many parts of a page ask.
 */
export const getWishlistView = cache(async (): Promise<WishlistView> => {
  const [entries, user] = await Promise.all([getWishlist(), getSignedInUser()])
  const signedIn = Boolean(user)
  if (entries.length === 0) return { signedIn, pieces: [] }

  const ids = entries.map((e) => e.productId)
  const [slugRows, stockRows] = await Promise.all([
    db.select({ id: products.id, slug: products.slug }).from(products).where(inArray(products.id, ids)),
    db
      .select({ id: variants.id, stock: variants.stock })
      .from(variants)
      .where(inArray(variants.productId, ids))
      .orderBy(asc(variants.id)),
  ])
  const stock = new Map(stockRows.map((r) => [r.id, Math.max(0, r.stock)]))
  const slugs = new Map(slugRows.map((r) => [r.id, r.slug]))

  const pieces = await Promise.all(
    entries.map(async (entry): Promise<WishlistPiece | null> => {
      const slug = slugs.get(entry.productId)
      const product = slug ? await getProduct(slug) : null
      if (!product) return null
      const colour = product.colours.find((c) => c.id === entry.colourId) ?? product.colours[0]
      const image = product.images.find((i) => i.role === 'main') ?? product.images[0]
      if (!colour || !image) return null
      const sizes = product.sizes.flatMap((size): WishlistSize[] => {
        const variant = product.variants.find((v) => v.colourId === colour.id && v.size === size)
        return variant ? [{ size, variantId: variant.id, stock: stock.get(variant.id) ?? 0 }] : []
      })
      return {
        productId: product.id,
        slug: product.slug,
        href: `/products/${product.slug}`,
        name: product.name,
        fabricLine: product.fabricLine,
        price: product.price,
        compareAtPrice: product.compareAtPrice,
        sizeSystem: product.sizeSystem,
        image: { src: image.src, width: image.width, height: image.height, alt: image.alt },
        colour,
        sizes,
        size: entry.size && sizes.some((s) => s.size === entry.size) ? entry.size : null,
      }
    }),
  )
  return { signedIn, pieces: pieces.filter((p): p is WishlistPiece => p !== null) }
})
