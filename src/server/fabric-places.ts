import 'server-only'

import { eq } from 'drizzle-orm'
import type { Side } from '@/theme/store'
import { db } from './db/client'
import { categories, fabrics, products } from './db/schema'
import { readStoredDocument } from './site/stored'

/** Where a fabric stands on the shop: the side that all its products belong to, and whether it is off the shop. */
export interface FabricPlace {
  slug: string
  /** The one side its active products are for (Oxford cotton: men); null for both sides, a unisex piece or no products. */
  side: Side | null
  /** Whether it is off the shop: hidden itself, with the whole Fabrics section, or because it has active products and every one of them is in a hidden category. */
  offShop: boolean
}

/** Whether the shop has a Fabrics section (Site, Fabrics page): off, /fabrics, every fabric's page and their links leave the shop. */
export async function fabricsSectionShown(): Promise<boolean> {
  return (await readStoredDocument('fabrics.index')).shown
}

/**
 * Every fabric with its place on the shop (SIDES.md §9, STITCHFORD.md §4.6): a fabric used only by a
 * side that is off, or only by products of categories hidden in Catalogue, Categories, leaves the
 * shop with them; one with no products at all stays. So does one the owner hides, or all of them with
 * the section. The catalogue's own reads follow the same rule
 * (`listFabrics` in ./catalog.ts). Read without 'use cache': src/proxy.ts needs it before any page
 * renders (./editorial-paths.ts).
 */
export async function readFabricPlaces(): Promise<FabricPlace[]> {
  const [section, rows, made] = await Promise.all([
    fabricsSectionShown(),
    db.select({ id: fabrics.id, slug: fabrics.slug, hidden: fabrics.hidden }).from(fabrics),
    db
      .selectDistinct({ fabricId: products.fabricId, side: products.side, hidden: categories.hidden })
      .from(products)
      .innerJoin(categories, eq(categories.id, products.categoryId))
      .where(eq(products.status, 'active')),
  ])
  return rows.map((row) => {
    const own = made.filter((m) => m.fabricId === row.id)
    const shown = own.filter((m) => !m.hidden)
    // The side of what is on the shop; a fabric whose products are all hidden is off whatever their side.
    const sides = [...new Set((shown.length ? shown : own).map((m) => m.side))]
    const only = sides.length === 1 ? sides[0]! : null
    return { slug: row.slug, side: only === 'women' || only === 'men' ? only : null, offShop: !section || row.hidden || (own.length > 0 && shown.length === 0) }
  })
}
