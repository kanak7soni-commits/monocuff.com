import { execSync } from 'node:child_process'
import { beforeAll, describe, expect, it } from 'vitest'
import { getCategories, getFabrics, searchProducts } from '@/server/catalog'
import { PRODUCTS } from '@/server/data/catalogue'

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: process.env, stdio: 'pipe' })
})

const expected = (pick: (p: (typeof PRODUCTS)[number]) => boolean) => PRODUCTS.filter(pick).length

describe('catalogue counts', () => {
  it('counts each shirt type, and the women’s side has no categories', async () => {
    const men = await getCategories('men')
    expect(men.map((c) => c.slug)).toEqual(['oxford-shirts', 'linen-shirts', 'cuban-collar-shirts', 'formal-shirts', 'denim-shirts'])
    for (const category of men) {
      expect(category.count, category.slug).toBe(expected((p) => p.category === category.slug))
      expect(category.count, category.slug).toBeGreaterThan(0)
    }
    // The shop sells men only (STITCHFORD.md §3).
    expect(await getCategories('women')).toEqual([])
  })

  it('counts the pieces made in each fabric', async () => {
    const fabrics = await getFabrics()
    expect(fabrics.map((f) => f.slug).sort()).toEqual(['chambray', 'cotton-linen', 'cotton-poplin', 'denim', 'oxford-cotton'])
    for (const fabric of fabrics) {
      expect(fabric.count, fabric.slug).toBe(expected((p) => p.fabric === fabric.slug))
    }
  })

  it('finds pieces by colour name', async () => {
    const results = await searchProducts('rust')
    expect(results.map((r) => r.slug)).toEqual(['the-cuban-collar-shirt'])
  })

  it('lists the pieces named for the words first', async () => {
    // "Collar" is in most shirts' summaries ("a spread collar"), so they are found, after the two named for it.
    const results = (await searchProducts('collar')).map((r) => r.slug)
    expect(results).toContain('the-poplin-shirt')
    const named = PRODUCTS.filter((p) => /collar/i.test(p.name)).map((p) => p.slug)
    expect(named.length).toBeGreaterThan(1)
    expect(results.slice(0, named.length).sort()).toEqual(named.sort())
  })
})
