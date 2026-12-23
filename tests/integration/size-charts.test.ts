import { execFileSync } from 'node:child_process'
import { eq } from 'drizzle-orm'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { asBrowser, newBrowser, type Browser } from './setup'
import { createProductAction } from '@/app/actions/admin/products'
import { updateCategoryAction } from '@/app/actions/admin/site/categories'
import { restoreDocumentAction, saveDocumentAction } from '@/app/actions/admin/site/documents'
import type { AddedChart } from '@/lib/size-chart'
import { signInStaff } from '@/server/admin/auth'
import { productFormOptions } from '@/server/admin/products'
import { documentHistory, readDocument } from '@/server/admin/site/documents'
import { getProduct } from '@/server/catalog'
import { db } from '@/server/db/client'
import { categories, products, rateLimitHits } from '@/server/db/schema'
import { getPage, getSizeCharts } from '@/server/site'

/*
 * The size charts the owner adds (Catalogue, Size guide), against a real database: chosen on a
 * category and by its new products, shown on the size guide page while one of them is on the shop,
 * and kept while anything uses them.
 */

vi.mock('next/cache', () => ({ cacheLife: () => {}, cacheTag: () => {}, updateTag: () => {}, revalidateTag: () => {}, refresh: () => {}, io: async () => {} }))

let owner: Browser

beforeAll(async () => {
  execFileSync('sh', ['-c', 'npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts'], { env: process.env, stdio: 'pipe' })
  await db.delete(rateLimitHits)
  owner = newBrowser()
  const signed = await asBrowser(owner, () => signInStaff('priya@stitchford.com', 'stitchford-office-2026'))
  if (!signed.ok) throw new Error('could not sign in')
}, 240_000)

function act<T>(action: (previous: unknown, form: FormData) => Promise<T>, fields: Record<string, string>): Promise<T> {
  const form = new FormData()
  for (const [name, value] of Object.entries(fields)) form.set(name, value)
  return asBrowser(owner, () => action(null, form))
}

const kurtas: AddedChart = {
  key: 'chart:kurta001',
  name: 'Kurta sizes',
  drawing: 'shirt',
  columns: [
    { label: 'Fits chest', unit: 'cm' },
    { label: 'Length', unit: 'cm' },
  ],
  sizes: [
    { size: 'S', values: [[93, 97], 100] },
    { size: 'M', values: [[98, 102], 102] },
  ],
}

async function saveCharts(added: AddedChart[] | undefined) {
  const { value, info } = await readDocument('size-charts')
  return act(saveDocumentAction, { key: 'size-charts', version: String(info.version), value: JSON.stringify({ ...value, added }) })
}
const linen = async () => (await db.select().from(categories).where(eq(categories.slug, 'linen-shirts')))[0]!
async function chooseForCategory(sizeSystem: string) {
  const row = await linen()
  return act(updateCategoryAction, { id: String(row.id), version: String(row.version), name: row.name, description: row.description ?? '', searchWords: '', itemName: 'Kurta', sizeSystem, gstKind: 'apparel', hsn: '62052000' })
}
const headings = async () => (await getPage('/help/size-guide'))!.blocks.flatMap((b) => (b.type === 'h2' ? [b.text] : []))

describe('a size chart for another garment', () => {
  it('is chosen on a category and gives its new products their sizes', async () => {
    expect(await chooseForCategory(kurtas.key)).toMatchObject({ ok: false, fieldErrors: { sizeSystem: 'Choose a size system.' } })
    expect(await saveCharts([kurtas])).toMatchObject({ ok: true })
    expect((await getSizeCharts()).added).toEqual([kurtas])

    expect(await chooseForCategory(kurtas.key)).toMatchObject({ ok: true })
    const options = await productFormOptions()
    expect(options.sizeSystems.at(-1)).toEqual({ value: kurtas.key, label: 'Kurta sizes' })
    expect(options.chartSizes[kurtas.key]).toEqual(['S', 'M'])
    expect(options.categories.find((c) => c.name === 'Linen shirts')).toMatchObject({ sizeSystem: kurtas.key })

    const row = await linen()
    const added = await act((_previous, form) => createProductAction(null, form), { name: 'The Long Kurta', categoryId: String(row.id), slug: 'the-long-kurta', price: '1,999', colourName: 'Sky', colourHex: '#bfd3e6', sizeSystem: kurtas.key, sizes: 'S, M' })
    expect(added).toMatchObject({ ok: true })
    expect((await db.select({ system: products.sizeSystem }).from(products).where(eq(products.slug, 'the-long-kurta')))[0]).toEqual({ system: kurtas.key })
  })

  it('is on the size guide page only while a product on the shop uses it', async () => {
    expect(await headings()).not.toContain('Kurta sizes')
    await db.update(products).set({ sizeSystem: kurtas.key }).where(eq(products.slug, 'the-linen-shirt'))
    expect(await headings()).toContain('Kurta sizes')
    expect(await getProduct('the-linen-shirt')).toMatchObject({ sizeSystem: kurtas.key, itemName: 'Kurta' })
    await db.update(categories).set({ hidden: true }).where(eq(categories.slug, 'linen-shirts'))
    expect(await headings()).not.toContain('Kurta sizes')
    await db.update(categories).set({ hidden: false }).where(eq(categories.slug, 'linen-shirts'))
  })

  it('cannot be removed, nor taken away by an earlier version, while it is in use', async () => {
    expect(await saveCharts(undefined)).toMatchObject({ ok: false, message: 'Kurta sizes cannot be removed while it is used by 2 products and the category Linen shirts. Choose another size system there first. Your changes have not been saved.' })
    const [first] = (await documentHistory('size-charts')).sort((a, b) => a.version - b.version)
    const { info } = await readDocument('size-charts')
    const restore = () => act(restoreDocumentAction, { key: 'size-charts', version: String(info.version), revisionId: String(first!.id), revision: String(first!.id) })
    expect(await restore()).toMatchObject({ ok: false, message: expect.stringContaining('This version cannot be restored. Kurta sizes cannot be removed') })
    expect((await getSizeCharts()).added).toHaveLength(1)

    await db.update(products).set({ sizeSystem: 'shirt' }).where(eq(products.sizeSystem, kurtas.key))
    expect(await chooseForCategory('shirt')).toMatchObject({ ok: true })
    expect(await saveCharts(undefined)).toMatchObject({ ok: true })
    expect((await getSizeCharts()).added).toBeUndefined()
  })
})
