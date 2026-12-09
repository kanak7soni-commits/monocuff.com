import { execSync } from 'node:child_process'
import { beforeAll, describe, expect, it } from 'vitest'
import { getCategories, getFabrics, searchProducts } from '@/server/catalog'
import { PRODUCTS } from '@/server/data/catalogue'

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: process.env, stdio: 'pipe' })
})

const expected = (pick: (p: (typeof PRODUCTS)[number]) => boolean) => PRODUCTS.filter(pick).length

describe('catalogue counts', () => {
  it('counts each side’s categories, including unisex pieces', async () => {
    const women = await getCategories('women')
    const coats = women.find((c) => c.slug === 'coats-jackets')
    expect(coats?.count).toBe(expected((p) => p.side === 'women' && p.category === 'coats-jackets'))
    const accessories = women.find((c) => c.slug === 'accessories')
    expect(accessories?.count).toBe(expected((p) => p.category === 'accessories' && p.side !== 'men'))

    const men = await getCategories('men')
    expect(men.find((c) => c.slug === 'coats-jackets')?.count).toBe(
      expected((p) => p.side === 'men' && p.category === 'coats-jackets'),
    )
    expect(men.map((c) => c.slug)).not.toContain('dresses')
  })

  it('counts the pieces made in each fabric', async () => {
    const fabrics = await getFabrics()
    expect(fabrics.length).toBeGreaterThan(0)
    for (const fabric of fabrics) {
      expect(fabric.count, fabric.slug).toBe(expected((p) => p.fabric === fabric.slug))
    }
  })

  it('finds pieces by colour name', async () => {
    const results = await searchProducts('chestnut')
    expect(results.map((r) => r.slug)).toEqual(['the-driving-gloves'])
  })

  it('lists the pieces named for the words first', async () => {
    // "Coat" is in the Roll-neck's summary ("to wear under a coat"), so it is found, after every coat.
    const results = (await searchProducts('coat')).map((r) => r.slug)
    expect(results).toContain('the-roll-neck')
    const named = PRODUCTS.filter((p) => /coat/i.test(p.name)).map((p) => p.slug)
    expect(named.length).toBeGreaterThan(1)
    expect(results.slice(0, named.length).sort()).toEqual(named.sort())
  })
})
