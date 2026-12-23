import 'server-only'

import { and, asc, desc, eq, inArray } from 'drizzle-orm'
import { cache } from 'react'
import type { Paise } from '@/lib/money'
import { productHref } from '@/lib/product-address'
import { nameInColour } from '@/lib/product-display'
import { leadPhotographs } from '@/lib/product-photos'
import { indianSize } from '@/lib/size-chart'
import { getProduct, type ImageData, type ProductData } from './catalog'
import { db } from './db/client'
import { addresses, productColours, productImages, products, variants } from './db/schema'
import { photographOffered } from './off-shop'
import { getSignedInUser, getViewer } from './session'
import { getSizeCharts } from './site'
import { getWishlistEntries } from './wishlist'

/**
 * Request-time reads about the shopper for the product and wishlist pages: the PIN code of a
 * signed-in customer's saved address, and the wishlist with live stock. Each reads the session
 * cookie, so render whatever uses them inside a Suspense boundary.
 */

/** The PIN code of a customer's default (else most recent) address, or null. */
export async function savedPinOf(userId: string): Promise<string | null> {
  const [row] = await db
    .select({ pin: addresses.pin })
    .from(addresses)
    .where(eq(addresses.userId, userId))
    .orderBy(desc(addresses.isDefault), desc(addresses.createdAt))
    .limit(1)
  return row?.pin ?? null
}

/** The same of the signed-in customer; null for anyone else. */
export async function getSavedPin(): Promise<string | null> {
  const viewer = await getViewer()
  return viewer?.userId ? savedPinOf(viewer.userId) : null
}

export interface WishlistSize {
  size: string
  /** Its Indian size in the live size chart, the chest in inches; null when the chart does not have it. */
  indian: number | null
  variantId: number
  /** Live stock in the colour saved. */
  stock: number
}

export interface WishlistPiece {
  productId: number
  slug: string
  href: string
  name: string
  /** "The Oxford Shirt in Pink": its name with its colour, when it comes in more than one, to tell two of its colours apart. */
  title: string
  fabricLine: string
  price: Paise
  priorPrice: Paise | null
  /** The full-length photograph, as on the cards. */
  image: ImageData
  /** The colour it is saved and shown in. */
  colour: { id: number; name: string; hex: string }
  sizes: WishlistSize[]
  /** The size chosen on the wishlist (or when it was saved), if it is still made. */
  size: string | null
  sizeSystem: ProductData['sizeSystem']
}

/** A saved piece that cannot be ordered at all (spec/SIDES.md §14): shown apart, with Remove only. */
export interface UnavailablePiece {
  productId: number
  /** The colour saved with the piece; null when it has been deleted since. */
  colourId: number | null
  name: string
  /** As a piece on sale is named: "The Oxford Shirt in Pink". */
  title: string
  fabricLine: string
  colourName: string | null
  /** The full-length photograph, shown small. */
  image: ImageData
}

export interface WishlistView {
  signedIn: boolean
  /** The pieces on sale, most recently saved first: what the grid, the count and the header show. */
  pieces: WishlistPiece[]
  /** Pieces saved that are no longer available (a product archived, a side turned off), kept until removed. */
  unavailable: UnavailablePiece[]
}

/**
 * The viewer's wishlist, one piece for each colour of a product saved, with what the Wishlist board shows
 * for it: the photograph, price, colour, and each size with its live stock, so a sold-out or low size reads
 * as such. Pieces no longer sold are listed apart. Read once per request, however many parts of a page ask.
 */
export const getWishlistView = cache(async (): Promise<WishlistView> => {
  const [all, user] = await Promise.all([getWishlistEntries(), getSignedInUser()])
  const signedIn = Boolean(user)
  const entries = all.filter((entry) => entry.sellable)
  const unavailable = await unavailablePieces(all.filter((entry) => !entry.sellable))
  if (entries.length === 0) return { signedIn, pieces: [], unavailable }

  const ids = entries.map((e) => e.productId)
  const [slugRows, stockRows, imageRows, charts] = await Promise.all([
    db.select({ id: products.id, slug: products.slug }).from(products).where(inArray(products.id, ids)),
    db
      .select({ id: variants.id, stock: variants.stock })
      .from(variants)
      .where(inArray(variants.productId, ids))
      .orderBy(asc(variants.id)),
    db.select().from(productImages).where(and(inArray(productImages.productId, ids), photographOffered)).orderBy(asc(productImages.sort)),
    getSizeCharts(),
  ])
  const stock = new Map(stockRows.map((r) => [r.id, Math.max(0, r.stock)]))
  const slugs = new Map(slugRows.map((r) => [r.id, r.slug]))

  const pieces = await Promise.all(
    entries.map(async (entry): Promise<WishlistPiece | null> => {
      const slug = slugs.get(entry.productId)
      const product = slug ? await getProduct(slug) : null
      if (!product) return null
      const colour = product.colours.find((c) => c.id === entry.colourId)
      // The colour saved, in its own photograph: photographs belong to their colour (STITCHFORD.md §4.5).
      const image =
        leadPhotographs(
          imageRows.filter((i) => i.productId === product.id),
          product.colours.map((c) => c.id),
          colour?.id,
        ).main ?? product.images[0]
      if (!colour || !image) return null
      const sizes = product.sizes.flatMap((size): WishlistSize[] => {
        const variant = product.variants.find((v) => v.colourId === colour.id && v.size === size)
        return variant ? [{ size, indian: indianSize(product.sizeSystem, size, charts), variantId: variant.id, stock: stock.get(variant.id) ?? 0 }] : []
      })
      return {
        productId: product.id,
        slug: product.slug,
        href: productHref(product.slug, colour === product.colours[0] ? null : colour),
        name: product.name,
        title: nameInColour(product.name, colour.name, product.colours.length),
        fabricLine: product.fabricLine,
        price: product.price,
        priorPrice: product.priorPrice,
        image: { src: image.src, width: image.width, height: image.height, alt: image.alt, ...(image.position ? { position: image.position } : {}) },
        colour,
        sizes,
        size: entry.size && sizes.some((s) => s.size === entry.size) ? entry.size : null,
        sizeSystem: product.sizeSystem,
      }
    }),
  )
  return { signedIn, pieces: pieces.filter((p): p is WishlistPiece => p !== null), unavailable }
})

/** The saved pieces no longer available, in the order saved, with the name, fabric, colour and photograph the group shows. */
async function unavailablePieces(entries: readonly { productId: number; colourId: number | null }[]): Promise<UnavailablePiece[]> {
  if (!entries.length) return []
  const ids = entries.map((e) => e.productId)
  const [rows, images, colours] = await Promise.all([
    db.select({ id: products.id, name: products.name, fabricLine: products.fabricLine }).from(products).where(inArray(products.id, ids)),
    db.select().from(productImages).where(inArray(productImages.productId, ids)).orderBy(asc(productImages.sort)),
    db
      .select({ id: productColours.id, productId: productColours.productId, name: productColours.name })
      .from(productColours)
      .where(inArray(productColours.productId, ids))
      .orderBy(asc(productColours.sort), asc(productColours.id)),
  ])
  return entries.flatMap((entry): UnavailablePiece[] => {
    const product = rows.find((r) => r.id === entry.productId)
    const own = images.filter((i) => i.productId === entry.productId)
    const itsColours = colours.filter((c) => c.productId === entry.productId)
    const image = leadPhotographs(own, itsColours.map((c) => c.id), entry.colourId).main ?? own[0]
    if (!product || !image) return []
    const colourName = itsColours.find((c) => c.id === entry.colourId)?.name ?? null
    return [
      {
        productId: product.id,
        colourId: entry.colourId,
        name: product.name,
        title: nameInColour(product.name, colourName, itsColours.length),
        fabricLine: product.fabricLine,
        colourName,
        image: { src: image.src, width: image.width, height: image.height, alt: image.alt, ...(image.position ? { position: image.position } : {}) },
      },
    ]
  })
}
