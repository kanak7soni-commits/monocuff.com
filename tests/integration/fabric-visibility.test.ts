import { execFileSync } from 'node:child_process'
import { desc, eq } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { asBrowser, newBrowser } from './setup'
import { generateMetadata } from '@/app/(shop)/fabrics/[slug]/page'
import sitemap from '@/app/sitemap'
import { updateCategoryAction } from '@/app/actions/admin/site/categories'
import { changeAddressAction } from '@/app/actions/admin/site/addresses'
import { saveDocumentAction } from '@/app/actions/admin/site/documents'
import { addFabricAction, setFabricHiddenAction, updateFabricAction } from '@/app/actions/admin/site/fabrics'
import { putWordBackAction } from '@/app/actions/admin/site/word-history'
import type { DocumentKey, DocumentValue } from '@/lib/site/documents'
import { addressShown } from '@/lib/site/home'
import { listActions } from '@/server/admin/audit'
import { subjectsOf } from '@/server/admin/audit-subjects'
import { signInStaff } from '@/server/admin/auth'
import { getOfficeCategory } from '@/server/admin/site/categories'
import { readDocument } from '@/server/admin/site/documents'
import { fabricFormValue, listOfficeFabrics } from '@/server/admin/site/fabrics'
import { historyOf } from '@/server/admin/site/word-history'
import { getFabrics, getProduct } from '@/server/catalog'
import { db } from '@/server/db/client'
import { categories, contentPages, contentRevisions, products, rateLimitHits, staffActions } from '@/server/db/schema'
import { readEditorialPaths } from '@/server/editorial-paths'
import { getPage, getSettings } from '@/server/site'
import { shownAddresses } from '@/server/site/shown'

/* A fabric shown or hidden, the Fabrics section as a whole, a fabric's own words, and what follows a page that is off the shop or renamed: every link to it. Against a real database. */

const cache = vi.hoisted(() => ({ tags: [] as string[] }))
// Next's own wait for the request, which there is none of here (the sitemap).
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => {} }))
vi.mock('next/cache', () => ({ cacheLife: () => {}, cacheTag: () => {}, updateTag: () => {}, revalidateTag: (tag: string) => cache.tags.push(tag), refresh: () => {}, io: async () => {} }))

const owner = newBrowser()
const assistant = newBrowser()

beforeAll(async () => {
  execFileSync('sh', ['-c', 'npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts'], { env: process.env, stdio: 'pipe' })
  await db.delete(rateLimitHits)
  for (const [browser, email, password] of [
    [owner, 'priya@stitchford.com', 'stitchford-office-2026'],
    [assistant, 'neha@stitchford.com', 'stitchford-office-2026'],
  ] as const) {
    const signed = await asBrowser(browser, () => signInStaff(email, password))
    if (!signed.ok) throw new Error(`could not sign in as ${email}`)
  }
}, 180_000)
beforeEach(() => void (cache.tags.length = 0))

function act<T>(action: (previous: unknown, form: FormData) => Promise<T>, fields: Record<string, string>, browser = owner): Promise<T> {
  const form = new FormData()
  for (const [name, value] of Object.entries(fields)) form.set(name, value)
  return asBrowser(browser, () => action(null, form))
}
const fabric = async (slug: string) => (await listOfficeFabrics()).find((f) => f.slug === slug)!
async function save<K extends DocumentKey>(key: K, change: (value: DocumentValue<K>) => DocumentValue<K>) {
  const { value, info } = await readDocument(key)
  return act(saveDocumentAction, { key, version: String(info.version), value: JSON.stringify(change(value)), intent: 'publish' })
}
const onShop = async () => (await getFabrics()).map((f) => f.slug)

describe('a fabric shown or hidden', () => {
  it('leaves the shop with its page and links, and its products still name it', async () => {
    const { id } = await fabric('oxford-cotton')
    expect(await act(setFabricHiddenAction, { id: String(id), hidden: 'true' }, assistant)).toMatchObject({ ok: false })
    expect(await act(setFabricHiddenAction, { id: String(id), hidden: 'true' })).toMatchObject({ ok: true })
    expect(cache.tags).toContain('catalog')
    expect(await onShop()).not.toContain('oxford-cotton')
    expect(await readEditorialPaths()).not.toContain('/fabrics/oxford-cotton')
    expect(addressShown('/fabrics/oxford-cotton', await shownAddresses())).toBe(false)
    expect((await getProduct('the-oxford-shirt'))!.fabric).toMatchObject({ name: 'Oxford cotton' })
    expect((await sitemap()).some((entry) => entry.url.endsWith('/fabrics/oxford-cotton'))).toBe(false)
    expect(await act(setFabricHiddenAction, { id: String(id), hidden: 'false' })).toMatchObject({ ok: true })
    expect(await onShop()).toContain('oxford-cotton')
    expect(await readEditorialPaths()).toContain('/fabrics/oxford-cotton')
  })

  it('is said to be in the shop only when customers can see it', async () => {
    const add = async (slug: string, name: string) => {
      const value = { ...fabricFormValue(await fabric('oxford-cotton')), name, slug, hidden: false }
      return (await act(addFabricAction, { value: JSON.stringify(value) })).message
    }
    const shown = async (slug: string) => {
      const id = String((await fabric(slug)).id)
      await act(setFabricHiddenAction, { id, hidden: 'true' })
      return (await act(setFabricHiddenAction, { id, hidden: 'false' })).message
    }
    expect(await shown('chambray')).toBe('Chambray shown in the shop at /fabrics/chambray, with its links.')
    expect(await add('khadi', 'Khadi')).toBe('Khadi added. Its page is now visible at /fabrics/khadi.')
    // Every product in Cotton jersey is a T-shirt, and T-shirts are hidden.
    expect(await onShop()).not.toContain('cotton-jersey')
    expect(await shown('cotton-jersey')).toBe('Cotton jersey will appear in the shop when you show T-shirts, the category of its products.')

    expect(await save('fabrics.index', (value) => ({ ...value, shown: false }))).toMatchObject({ ok: true })
    try {
      expect(await shown('chambray')).toBe('Chambray will appear in the shop when you show the Fabrics section in Site, Fabrics page.')
      expect(await shown('cotton-jersey')).toBe('Cotton jersey will appear in the shop when you show the Fabrics section in Site, Fabrics page, and T-shirts, the category of its products.')
      expect(await add('mulmul', 'Mulmul')).toBe('Mulmul added. Its page will appear in the shop when you show the Fabrics section in Site, Fabrics page.')
    } finally {
      expect(await save('fabrics.index', (value) => ({ ...value, shown: true }))).toMatchObject({ ok: true })
    }
  })

  it('may start hidden, and takes its own words for search engines', async () => {
    const value = { ...fabricFormValue(await fabric('oxford-cotton')), name: 'Kota Doria', inSentence: 'Kota doria', knitted: true, slug: 'kota-doria', hidden: true }
    expect(await act(addFabricAction, { value: JSON.stringify(value) })).toMatchObject({ ok: true, message: 'Kota Doria added. The fabric is hidden until you show it.' })
    expect(await onShop()).not.toContain('kota-doria')
    const added = await fabric('kota-doria')
    await act(setFabricHiddenAction, { id: String(added.id), hidden: 'false' })
    const metadata = () => generateMetadata({ params: Promise.resolve({ slug: 'kota-doria' }) })
    expect(await metadata()).toMatchObject({ title: 'Kota Doria fabric guide', description: expect.stringContaining('Kota Doria, made in Ahmedabad') })
    expect((await getFabrics()).find((f) => f.slug === 'kota-doria')).toMatchObject({ inSentence: 'Kota doria', count: 0 })
    await act(updateFabricAction, { id: String(added.id), version: String(added.version), value: JSON.stringify({ ...value, searchTitle: 'Kota doria for summer', searchDescription: 'A light, open check.' }) })
    expect(await metadata()).toMatchObject({ title: 'Kota doria for summer', description: 'A light, open check.' })
  })

  it('keeps each name and text in its History, and puts one back', async () => {
    const before = await fabric('kota-doria')
    await act(updateFabricAction, { id: String(before.id), version: String(before.version), value: JSON.stringify({ ...fabricFormValue(before), name: 'Kota', weight: '60 g' }) })
    const [entry] = await db.select().from(staffActions).where(eq(staffActions.action, 'fabric.updated')).orderBy(desc(staffActions.id)).limit(1)
    expect(entry!.detail).toMatchObject({ changed: { name: { from: 'Kota Doria', to: 'Kota' }, weight: { from: before.weight, to: '60 g' } } })
    expect(await act(putWordBackAction, { entity: 'fabric', entityId: 'kota-doria', entry: String(entry!.id), field: 'name' })).toMatchObject({ ok: true })
    expect(await fabric('kota-doria')).toMatchObject({ name: 'Kota Doria', weight: '60 g', knitted: true })
  })

  it('has a History of its own, also at an address that another had before it', async () => {
    const value = { ...fabricFormValue(await fabric('oxford-cotton')), name: 'Handloom', slug: 'handloom', hidden: true }
    const actions = async (slug: string) => (await listActions(await historyOf('fabric', slug))).map((entry) => entry.action)
    expect(await act(addFabricAction, { value: JSON.stringify(value) })).toMatchObject({ ok: true })
    const { id, version } = await fabric('handloom')
    expect(await act(updateFabricAction, { id: String(id), version: String(version), value: JSON.stringify({ ...value, weight: '110 g' }) })).toMatchObject({ ok: true })
    expect(await act(changeAddressAction, { kind: 'fabric', id: String(id), version: String((await fabric('handloom')).version), slug: 'handloom-cotton' })).toMatchObject({ ok: true })
    expect(await act(addFabricAction, { value: JSON.stringify(value) })).toMatchObject({ ok: true })
    expect(await actions('handloom-cotton')).toEqual(['fabric.address_changed', 'fabric.updated', 'fabric.created'])
    expect(await actions('handloom')).toEqual(['fabric.created'])
    const [, updated] = await listActions(await historyOf('fabric', 'handloom-cotton'))
    expect(await subjectsOf([updated!])).toEqual([{ name: 'Handloom', href: `/admin/fabrics/${id}` }])
    expect(await act(putWordBackAction, { entity: 'fabric', entityId: 'handloom', entry: String(updated!.id), field: 'weight' })).toMatchObject({ ok: false })
  })

  it('asks to check its products when its name, origin or weight changes, as they state their own', async () => {
    const start = fabricFormValue(await fabric('oxford-cotton'))
    const change = async (slug: string, changes: object) => {
      const { id, version, ...row } = await fabric(slug)
      return act(updateFabricAction, { id: String(id), version: String(version), value: JSON.stringify({ ...fabricFormValue({ id, version, ...row }), ...changes }) })
    }
    const ask = 'Each product states its own fabric line and fabric details, so please check the 2 products in this fabric.'
    expect(await change('oxford-cotton', { name: 'Royal Oxford' })).toMatchObject({ ok: true, message: `Royal Oxford saved. ${ask}`, productsToCheck: 2 })
    expect(await change('oxford-cotton', { origin: 'Surat, Gujarat', weight: '150 g per square metre' })).toMatchObject({ message: `Royal Oxford saved. ${ask}`, productsToCheck: 2 })
    // Nothing its products say, or no product in it.
    const words = await change('oxford-cotton', { description: 'A soft Oxford weave in cotton, with more body than poplin.' })
    expect(words).toMatchObject({ ok: true, message: 'Royal Oxford saved.' })
    expect(words).not.toHaveProperty('productsToCheck')
    expect((await change('kota-doria', { weight: '65 g' })).message).toBe('Kota Doria saved.')
    // Putting it back changes them too.
    expect(await change('oxford-cotton', start)).toMatchObject({ ok: true, message: `Oxford cotton saved. ${ask}` })
    // A fabric of one product.
    const chambray = await fabric('chambray')
    expect(chambray.products).toHaveLength(1)
    expect((await change('chambray', { weight: '125 g per square metre' })).message).toBe('Chambray saved. The product in this fabric states its own fabric line and fabric details, so please check it.')
    expect(await change('chambray', { weight: chambray.weight })).toMatchObject({ ok: true })
  })
})

describe('the Fabrics section', () => {
  it('goes from the shop as a whole, with every link to it, and comes back as it was', async () => {
    const shown = await onShop()
    const links = async () => JSON.stringify((await getSettings()).menus).includes('/fabrics')
    expect(await links()).toBe(true)
    expect(await save('fabrics.index', (value) => ({ ...value, shown: false }))).toMatchObject({ ok: true })
    expect(cache.tags).toContain('catalog')
    expect(await onShop()).toEqual([])
    expect((await readEditorialPaths()).filter((path) => path.startsWith('/fabrics'))).toEqual([])
    expect(await links()).toBe(false)
    expect((await sitemap()).some((entry) => entry.url.includes('/fabrics'))).toBe(false)
    expect(await save('fabrics.index', (value) => ({ ...value, shown: true }))).toMatchObject({ ok: true })
    expect(await onShop()).toEqual(shown)
    expect(await links()).toBe(true)
  })
})

describe('the links of the shop', () => {
  it('leaves out a link to a product not published, its words staying', async () => {
    const page = async () => JSON.stringify(await getPage('/help/delivery'))
    const [row] = await db.select().from(contentPages).where(eq(contentPages.href, '/help/delivery'))
    const original = row!.published as { intro?: string }
    await db.update(contentPages).set({ published: { ...original, intro: 'See [the shirt](/products/the-oxford-shirt) first.' } }).where(eq(contentPages.id, row!.id))
    expect(await page()).toContain('[the shirt](/products/the-oxford-shirt)')
    await db.update(products).set({ status: 'archived' }).where(eq(products.slug, 'the-oxford-shirt'))
    try {
      expect(await page()).toContain('See the shirt first.')
      expect(addressShown('/products/the-oxford-shirt', await shownAddresses())).toBe(false)
    } finally {
      await db.update(products).set({ status: 'active' }).where(eq(products.slug, 'the-oxford-shirt'))
      await db.update(contentPages).set({ published: original }).where(eq(contentPages.id, row!.id))
    }
  })

  it('lists New in and Sale in the sitemap only while they hold products, and no filtered view', async () => {
    const urls = async () => (await sitemap()).map((entry) => new URL(entry.url)).map((url) => url.pathname + url.search)
    expect(await urls()).toEqual(expect.arrayContaining(['/men/new-in', '/men/sale']))
    const reduced = await db.select({ id: products.id, priorPrice: products.priorPrice }).from(products).where(eq(products.slug, 'the-chambray-shirt'))
    await db.update(products).set({ priorPrice: null }).where(eq(products.id, reduced[0]!.id))
    try {
      expect(await urls()).not.toContain('/men/sale')
    } finally {
      await db.update(products).set({ priorPrice: reduced[0]!.priorPrice }).where(eq(products.id, reduced[0]!.id))
    }
    expect((await urls()).filter((url) => url.includes('?'))).toEqual([])
  })

  it('renames every link that read a category’s old name, and names the places', async () => {
    const [{ id } = { id: 0 }] = await db.select({ id: categories.id }).from(categories).where(eq(categories.slug, 'linen-shirts'))
    const [page] = await db.select().from(contentPages).where(eq(contentPages.href, '/help/delivery'))
    const original = page!.published as { title: string; intro?: string }
    await db.update(contentPages).set({ published: { ...original, intro: 'Our [Linen shirts](/men/linen-shirts) and [linen](/men/linen-shirts).' } }).where(eq(contentPages.id, page!.id))
    const rename = async (name: string) => {
      const row = (await getOfficeCategory(id))!
      return act(updateCategoryAction, { id: String(id), version: String(row.version), name, description: row.description ?? '' })
    }
    const saved = await rename('Summer linen')
    expect(saved).toMatchObject({ ok: true, message: `Summer linen saved. Links named “Linen shirts” were also renamed in Menus and footer and ${original.title} (page).` })
    const [after] = await db.select().from(contentPages).where(eq(contentPages.id, page!.id))
    expect((after!.published as { intro: string }).intro).toBe('Our [Summer linen](/men/linen-shirts) and [linen](/men/linen-shirts).')
    expect(after!.version).toBe(page!.version + 1)
    expect(await db.select().from(contentRevisions).where(eq(contentRevisions.ref, String(page!.id)))).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'page', version: after!.version, state: 'published' })]))
    expect((await getSettings()).menus.nav.men.find((link) => link.href === '/men/linen-shirts')?.label).toBe('Summer linen')
    await rename('Linen shirts')
    await db.update(contentPages).set({ published: original }).where(eq(contentPages.id, page!.id))
  })
})
