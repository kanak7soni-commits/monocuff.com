import { asc, eq } from 'drizzle-orm'
import { db } from '@/server/db/client'
import { categories, fabrics, journalStories, productColours, productImages, products, variants } from '@/server/db/schema'

/**
 * Rows a database from the two-sided shop this one was built from may still hold (design/STITCHFORD.md
 * §3): a women's category, a cloth only women's pieces used, a women's piece in them with its
 * photographs and stock, and a story for women. The men-only shop keeps them readable (after-sales,
 * stored content) but must never list, sell, link or offer them. The piece is the Poplin Shirt's row
 * under another address, so it carries every field a product needs.
 */
export async function addOlderWomenRows() {
  const [category] = await db.insert(categories).values({ side: 'women', slug: 'dresses', name: 'Dresses', sort: 0 }).returning({ id: categories.id })
  const [fabric] = await db
    .insert(fabrics)
    .values({
      slug: 'washed-silk',
      name: 'Washed silk',
      origin: 'Como, Italy',
      description: 'A silk crepe de chine washed for a soft, matt handle.',
      swatchImage: '/images/fabrics/cotton-poplin.jpg',
      swatchAlt: 'Washed silk, close up',
      usedFor: 'Dresses',
      sort: 99,
    })
    .returning({ id: fabrics.id })
  const [source] = await db.select().from(products).where(eq(products.slug, 'the-poplin-shirt'))
  const [product] = await db
    .insert(products)
    .values({
      ...source!,
      id: undefined,
      createdAt: undefined,
      updatedAt: undefined,
      slug: 'the-wrap-dress',
      name: 'The Wrap Dress',
      fabricLine: 'in washed silk',
      summary: 'A wrap dress in washed silk that ties at the waist.',
      side: 'women',
      categoryId: category!.id,
      fabricId: fabric!.id,
      isNew: true,
    })
    .returning({ id: products.id, price: products.price })
  const [colour] = await db.insert(productColours).values({ productId: product!.id, name: 'Ink', hex: '#22273A' }).returning({ id: productColours.id })
  const sizes = await db
    .insert(variants)
    .values(['S', 'M', 'L'].map((size, sort) => ({ productId: product!.id, colourId: colour!.id, size, sku: `WD-100-01-${size}`, stock: 4, sort })))
    .returning({ id: variants.id, size: variants.size })
  await db.insert(productImages).values({
    productId: product!.id,
    colourId: colour!.id,
    role: 'main',
    src: '/images/products/the-wrap-dress/ink-front.jpg',
    width: 1600,
    height: 2000,
    alt: 'The Wrap Dress in ink, seen from the front',
    sort: 0,
  })
  const [story] = await db.select().from(journalStories).orderBy(asc(journalStories.id)).limit(1)
  const published = story!.published as Record<string, unknown>
  await db.insert(journalStories).values({
    slug: 'packing-for-a-city-break',
    status: 'published',
    storyDate: '2026-11-20',
    published: { ...published, title: 'Packing for a city break', date: '2026-11-20', side: 'women', productSlugs: ['the-wrap-dress'] },
  })
  return {
    categoryId: category!.id,
    fabricId: fabric!.id,
    productId: product!.id,
    price: product!.price,
    variantId: (size: 'S' | 'M' | 'L') => sizes.find((v) => v.size === size)!.id,
  }
}
