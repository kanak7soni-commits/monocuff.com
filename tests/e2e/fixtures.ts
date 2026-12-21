/**
 * Catalogue additions the end-to-end specs need on top of the seed: fourteen more Oxford shirts
 * (more than one page of a collection: the seed has two shirts in each type) and one more reduced
 * shirt beside the Chambray Shirt (the Sale collection). They are added before the test build as
 * well as before the tests, so the prerendered pages and the database agree for every spec.
 *
 * The added shirts are named "The Everyday Oxford 01" to "14", in blue or white, sizes S to XL with
 * four of each, at ₹675 to ₹1,000: the seeded shirts stay the dearest in the collection. Each has
 * one photograph. Three carry what the starting shirts do not: 01 a Complete the look of three and
 * 02 of two (the rails' layouts), and 04 a second colour, grey, with no photograph of its own.
 * An empty category, Overshirts, shows a collection with nothing in it yet.
 *
 * Run directly: DATABASE_URL=… npx tsx tests/e2e/fixtures.ts
 */
import postgres from 'postgres'

/** The shirts added to Oxford shirts, and the collection's count with the two seeded ones. */
export const SHIRTS = 14
export const OXFORD_SHIRTS = SHIRTS + 2
/** The pieces chosen to wear with two of the added shirts (Catalogue, Products: Complete the look). */
export const LOOKS: Record<string, string[]> = {
  'the-everyday-oxford-01': ['the-denim-shirt', 'the-linen-shirt', 'the-chambray-shirt'],
  'the-everyday-oxford-02': ['the-cuban-collar-shirt', 'the-pinstripe-shirt'],
}
/** Shirts put on sale here, with the price they were (the seed reduces the Chambray Shirt). */
export const REDUCED: Record<string, number> = { 'the-pinstripe-shirt': 999_00 }

/** A shirt type the office has added before any shirt is in it. */
export const EMPTY_CATEGORY = { slug: 'overshirts', name: 'Overshirts' }

export async function addListingFixtures(db: postgres.Sql) {
  await db`
    insert into categories (side, slug, name, sort)
    select 'men', ${EMPTY_CATEGORY.slug}, ${EMPTY_CATEGORY.name}, 9
    where not exists (select 1 from categories where side = 'men' and slug = ${EMPTY_CATEGORY.slug})`
  for (const [slug, was] of Object.entries(REDUCED)) {
    // Offered at the earlier price until a week ago, so the reduction may be announced (src/lib/prior-price.ts).
    const [reduced] = await db<{ id: number; price: number }[]>`
      update products set compare_at_price = ${was}, prior_price = ${was}, reduced_since = now() - interval '7 days'
      where slug = ${slug} and compare_at_price is distinct from ${was} returning id, price`
    if (!reduced) continue
    await db`delete from product_prices where product_id = ${reduced.id}`
    await db`
      insert into product_prices (product_id, price, prior_price, starts_at, ends_at) values
        (${reduced.id}, ${was}, null, now() - interval '90 days', now() - interval '7 days'),
        (${reduced.id}, ${reduced.price}, ${was}, now() - interval '7 days', null)`
  }
  const [existing] = await db<{ count: number }[]>`select count(*)::int as count from products where slug like 'the-everyday-oxford-%'`
  if (existing?.count === SHIRTS) return
  await db`delete from products where slug like 'the-everyday-oxford-%'`
  const [category] = await db<{ id: number }[]>`select id from categories where side = 'men' and slug = 'oxford-shirts'`
  for (let n = 1; n <= SHIRTS; n++) {
    const number = String(n).padStart(2, '0')
    const slug = `the-everyday-oxford-${number}`
    const colour = n % 2 ? { name: 'Blue', hex: '#9DB2CF', photo: 'sky' } : { name: 'White', hex: '#F2F1EC', photo: 'white' }
    const details = {
      composition: '100% cotton, 140 g per square metre',
      care: [],
      countryOfOrigin: 'India',
      styleCode: `EV-6${number}`,
      description: ['A button-down shirt in Oxford cotton.'],
      ...(LOOKS[slug] ? { completeTheLook: LOOKS[slug] } : {}),
    }
    const [product] = await db<{ id: number }[]>`
      insert into products (slug, name, fabric_line, side, category_id, price, gst_rule, hsn, size_system, summary, details, sort)
      values (${slug}, ${`The Everyday Oxford ${number}`}, 'in Oxford cotton', 'men', ${category!.id},
        ${(650 + n * 25) * 100}, ${db.json({ kind: 'apparel' })}, '62052000', 'shirt',
        'A button-down shirt in Oxford cotton.', ${db.json(details)}, ${100 + n})
      returning id`
    await db`insert into product_prices (product_id, price, starts_at) values (${product!.id}, ${(650 + n * 25) * 100}, now() - interval '90 days')`
    const [row] = await db<{ id: number }[]>`
      insert into product_colours (product_id, name, hex, sort) values (${product!.id}, ${colour.name}, ${colour.hex}, 0) returning id`
    await db`
      insert into product_images (product_id, colour_id, role, src, width, height, alt, sort)
      values (${product!.id}, ${row!.id}, 'main', ${`/images/products/the-oxford-shirt/${colour.photo}-front.jpg`}, 1600, 2000,
        ${`The Everyday Oxford in ${colour.name.toLowerCase()}, laid flat, seen from the front`}, 0)`
    for (const [index, size] of ['S', 'M', 'L', 'XL'].entries()) {
      await db`
        insert into variants (product_id, colour_id, size, sku, stock, sort)
        values (${product!.id}, ${row!.id}, ${size}, ${`EV-6${number}-01-${size}`}, 4, ${index})`
    }
    if (n === 4) {
      // A colour photographed only in the first colour's photograph, two of each size left.
      const [grey] = await db<{ id: number }[]>`
        insert into product_colours (product_id, name, hex, sort) values (${product!.id}, 'Grey', '#B9BDC2', 1) returning id`
      for (const [index, size] of ['S', 'M', 'L', 'XL'].entries()) {
        await db`
          insert into variants (product_id, colour_id, size, sku, stock, sort)
          values (${product!.id}, ${grey!.id}, ${size}, ${`EV-6${number}-02-${size}`}, 2, ${index})`
      }
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  await addListingFixtures(db)
  await db.end()
}
