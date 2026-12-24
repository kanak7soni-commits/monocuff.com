import 'server-only'

import type { Metadata } from 'next'
import { eq, sql } from 'drizzle-orm'
import { variantTitle } from '@/lib/admin-products'
import { rowIdIn } from '@/lib/ids'
import { db } from '../db/client'
import { categories, fabrics, media, productColours, products, reviews, staff, variants } from '../db/schema'
import { customerName } from './customers'
import { discountName } from './discounts'
import type { Permission } from './permissions'
import { authorizeStaff } from './session'

/*
 * What the browser's tab says of a page about one thing: the name of the product, customer or fabric, so that several
 * open at once can be told apart and a screen reader says which was opened. Read by itself, because the tab's title is
 * written before the page is read, and only for staff who may see the page.
 */

type Name = string | null | undefined

/** By the number in the address ("/admin/fabrics/12"). */
const byNumber = (name: (id: number) => Promise<Name>) => async (ref: string) => {
  const id = rowIdIn(ref)
  return id === null ? null : name(id)
}

const SUBJECTS = {
  product: { may: 'products.view', name: async (slug) => (await db.select({ name: products.name }).from(products).where(eq(products.slug, decodeURIComponent(slug))))[0]?.name },
  size: {
    may: 'stock.view',
    name: byNumber(async (id) => {
      const [row] = await db
        .select({ product: products.name, size: variants.size, colour: productColours.name, colours: sql<number>`(select count(*) from ${productColours} c where c.product_id = ${variants.productId})::int` })
        .from(variants)
        .innerJoin(products, eq(products.id, variants.productId))
        .innerJoin(productColours, eq(productColours.id, variants.colourId))
        .where(eq(variants.id, id))
      return row && variantTitle(row.product, row.size, row.colours > 1 ? row.colour : null)
    }),
  },
  customer: { may: 'customers.view', name: customerName },
  category: { may: 'content.view', name: byNumber(async (id) => (await db.select({ name: categories.name }).from(categories).where(eq(categories.id, id)))[0]?.name) },
  fabric: { may: 'content.view', name: byNumber(async (id) => (await db.select({ name: fabrics.name }).from(fabrics).where(eq(fabrics.id, id)))[0]?.name) },
  photograph: { may: 'content.view', name: byNumber(async (id) => (await db.select({ name: media.name }).from(media).where(eq(media.id, id)))[0]?.name) },
  discount: { may: 'discounts.view', name: byNumber(discountName) },
  review: { may: 'reviews.view', name: byNumber(async (id) => (await db.select({ name: products.name }).from(reviews).innerJoin(products, eq(products.id, reviews.productId)).where(eq(reviews.id, id)))[0]?.name) },
  staff: { may: 'staff.manage', name: async (id) => (await db.select({ name: staff.name }).from(staff).where(eq(sql`${staff.id}::text`, id)))[0]?.name },
} satisfies Record<string, { may: Permission; name: (ref: string) => Promise<Name> }>

/** The title of a page about one `subject`, its name put into `words`; `otherwise` where there is none, or the visitor may not see it. */
export async function titleOf(subject: keyof typeof SUBJECTS, ref: string, otherwise: string, words = (name: string) => name): Promise<Metadata> {
  const { may, name } = SUBJECTS[subject]
  const found = (await authorizeStaff(may)).ok ? await name(ref) : null
  return { title: found ? words(found) : otherwise }
}
