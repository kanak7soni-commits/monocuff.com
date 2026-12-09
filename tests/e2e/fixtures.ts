/**
 * Catalogue additions the end-to-end specs need on top of the seed: fourteen men's shirts (more
 * than one page of a collection) and two reduced pieces (the Sale collections). They are added
 * before the test build as well as before the tests, so the prerendered pages and the database
 * agree for every spec.
 *
 * Run directly: DATABASE_URL=… npx tsx tests/e2e/fixtures.ts
 */
import postgres from 'postgres'

export const SHIRTS = 14
export const REDUCED: Record<string, number> = { 'the-swing-trench': 55_000_00, 'the-moss-crew': 18_500_00 }

export async function addListingFixtures(db: postgres.Sql) {
  for (const [slug, was] of Object.entries(REDUCED)) {
    await db`update products set compare_at_price = ${was} where slug = ${slug} and compare_at_price is distinct from ${was}`
  }
  const [existing] = await db<{ count: number }[]>`select count(*)::int as count from products where slug like 'the-oxford-shirt-%'`
  if (existing?.count === SHIRTS) return
  await db`delete from products where slug like 'the-oxford-shirt-%'`
  const [category] = await db<{ id: number }[]>`select id from categories where side = 'men' and slug = 'shirts'`
  const [image] = await db<{ src: string; width: number; height: number }[]>`
    select i.src, i.width, i.height from product_images i join products p on p.id = i.product_id
    where p.slug = 'the-merino-crew' and i.role = 'main'`
  for (let n = 1; n <= SHIRTS; n++) {
    const number = String(n).padStart(2, '0')
    const colour = n % 2 ? { name: 'Blue', hex: '#9DB2CF' } : { name: 'White', hex: '#F2F1EC' }
    const [product] = await db<{ id: number }[]>`
      insert into products (slug, name, fabric_line, side, category_id, price, gst_rule, hsn, size_system, summary, details, sort)
      values (${`the-oxford-shirt-${number}`}, ${`The Oxford Shirt ${number}`}, 'in cotton oxford', 'men', ${category!.id},
        ${(9_000 + n * 250) * 100}, ${db.json({ kind: 'apparel' })}, '6205', 'men-letter',
        'A button-down shirt in cotton oxford.',
        ${db.json({ composition: '100% cotton.', care: [], countryOfOrigin: 'Portugal', styleCode: `9${number}-01`, description: ['A button-down shirt in cotton oxford.'] })},
        ${100 + n})
      returning id`
    const [row] = await db<{ id: number }[]>`
      insert into product_colours (product_id, name, hex, sort) values (${product!.id}, ${colour.name}, ${colour.hex}, 0) returning id`
    await db`
      insert into product_images (product_id, colour_id, role, src, width, height, alt, sort)
      values (${product!.id}, ${row!.id}, 'main', ${image!.src}, ${image!.width}, ${image!.height},
        ${`A man in a ${colour.name.toLowerCase()} cotton oxford shirt against a pale wall`}, 0)`
    for (const [index, size] of ['S', 'M', 'L', 'XL'].entries()) {
      await db`
        insert into variants (product_id, colour_id, size, sku, stock, sort)
        values (${product!.id}, ${row!.id}, ${size}, ${`9${number}-01-${size}`}, 4, ${index})`
    }
  }
}

/**
 * The second Playwright job of spec/SIDES.md §23.3 (tests/e2e/sides-build.spec.ts): with
 * E2E_SIDES_STORED=women the shop is stored with Men off before the build and before the tests, so
 * the build is made with Men off; the spec then turns Men on in the office. Unset, nothing changes.
 */
export async function storeSidesForBuild(db: postgres.Sql) {
  const stored = process.env.E2E_SIDES_STORED
  if (stored !== 'women' && stored !== 'men') return
  const sides = { women: stored === 'women', men: stored === 'men' }
  await db`
    insert into site_documents (key, published) values ('settings.sides', ${db.json(sides)})
    on conflict (key) do update set published = excluded.published`
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  await addListingFixtures(db)
  await storeSidesForBuild(db)
  await db.end()
}
