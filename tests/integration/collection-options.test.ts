import { execFileSync } from 'node:child_process'
import { and, desc, eq, sql } from 'drizzle-orm'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { asBrowser, newBrowser } from './setup'
import { generateMetadata } from '@/app/(shop)/[side]/[category]/page'
import { updateCategoryAction } from '@/app/actions/admin/site/categories'
import { renameCollectionAction } from '@/app/actions/admin/site/collections'
import { saveDocumentAction } from '@/app/actions/admin/site/documents'
import { putWordBackAction } from '@/app/actions/admin/site/word-history'
import { lookRowFor, showsSoldOutLast } from '@/content/collections'
import { EMPTY_QUERY, type ListingSort } from '@/lib/listing'
import { MEN_ONLY } from '@/lib/sides'
import type { CollectionsDocument } from '@/lib/site/content'
import { signInStaff } from '@/server/admin/auth'
import { getOfficeCategory } from '@/server/admin/site/categories'
import { listStandingCollections } from '@/server/admin/site/collections'
import { readDocument } from '@/server/admin/site/documents'
import { collectionsChanged, loadCollectionsOverview } from '@/server/admin/site/home-editors'
import { db } from '@/server/db/client'
import { categories, rateLimitHits, staffActions } from '@/server/db/schema'
import { listProducts, searchProducts } from '@/server/catalog'
import { getListingPage } from '@/server/listing'
import { getYouMayAlsoLike } from '@/server/related'
import { getDocument } from '@/server/site'
import { homePicks } from '@/server/site/home'

/*
 * What a collection's page gained in Site, Collections (its picture, search words, opening order and
 * the Shop the look controls, the shop's filters, sold-out items last) and the History of names and words, against a
 * real database.
 */

vi.mock('next/cache', () => ({ cacheLife: () => {}, cacheTag: () => {}, updateTag: () => {}, revalidateTag: () => {}, refresh: () => {}, io: async () => {} }))

const owner = newBrowser()

beforeAll(async () => {
  execFileSync('sh', ['-c', 'npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts'], { env: process.env, stdio: 'pipe' })
  await db.delete(rateLimitHits)
  const signed = await asBrowser(owner, () => signInStaff('priya@stitchford.com', 'stitchford-office-2026'))
  if (!signed.ok) throw new Error('could not sign in')
}, 180_000)

function act<T>(action: (previous: unknown, form: FormData) => Promise<T>, fields: Record<string, string>): Promise<T> {
  const form = new FormData()
  for (const [name, value] of Object.entries(fields)) form.set(name, value)
  return asBrowser(owner, () => action(null, form))
}

async function publish(change: (words: CollectionsDocument) => CollectionsDocument, intent = 'publish') {
  const { value, info } = await readDocument('collections')
  return act(saveDocumentAction, { key: 'collections', version: String(info.version), value: JSON.stringify(change(value)), intent })
}
const metadata = (category: string) => generateMetadata({ params: Promise.resolve({ side: 'men', category }) })

describe('a collection’s words for search engines and its picture', () => {
  it('shows the automatic words until the owner writes others, and again once they are cleared', async () => {
    const automatic = await metadata('linen-shirts')
    expect(automatic.title).toBe('Men’s linen shirts')
    const picture = { src: '/images/products/the-denim-shirt/indigo-collar.jpg', alt: 'A denim collar, close up', position: '30% 40%' }
    expect(
      await publish((words) => ({ ...words, search: { 'men/linen-shirts': { title: 'Linen shirts for summer', description: 'Light cotton-linen shirts.' } }, pictures: { 'men/linen-shirts': picture } })),
    ).toMatchObject({ ok: true })
    const own = await metadata('linen-shirts')
    expect(own).toMatchObject({ title: 'Linen shirts for summer', description: 'Light cotton-linen shirts.' })
    expect(JSON.stringify(own.openGraph)).toContain('indigo-collar.jpg')
    expect((await getDocument('collections')).pictures?.['men/linen-shirts']).toMatchObject(picture)
    // The other collections keep theirs.
    expect((await metadata('oxford-shirts')).title).toBe('Men’s Oxford shirts')
    expect(await publish((words) => ({ ...words, search: {}, pictures: {} }))).toMatchObject({ ok: true })
    expect(await metadata('linen-shirts')).toEqual(automatic)
  })

  it('refuses a title that is too long and a picture without a description, by the field', async () => {
    const refusal = await publish((words) => ({ ...words, search: { 'men/linen-shirts': { title: 'x'.repeat(70), description: undefined } }, pictures: { 'men/linen-shirts': { src: '/images/products/the-denim-shirt/indigo-collar.jpg', alt: '' } } }))
    expect(refusal).toMatchObject({ ok: false })
    expect(Object.keys('fieldErrors' in refusal ? refusal.fieldErrors! : {}).sort()).toEqual(['pictures.men/linen-shirts.alt', 'search.men/linen-shirts.title'])
  })
})

describe('the opening order, the filters and Shop the look', () => {
  it('names the collections a draft changes', async () => {
    await publish((words) => ({ ...words, sorts: { 'men/sale': 'price-asc' }, filtersLeftOut: ['fabrics'] }), 'draft')
    expect((await loadCollectionsOverview()).waiting.sort()).toEqual(['men/sale', 'shared'])
    expect((await getDocument('collections')).sorts).toBeUndefined()
    await publish((words) => words)
    expect(await getDocument('collections')).toMatchObject({ sorts: { 'men/sale': 'price-asc' }, filtersLeftOut: ['fabrics'] })
    const { published } = await readDocument('collections')
    expect([...collectionsChanged(published, { ...published, sorts: {} })]).toEqual(['men/sale'])
  })

  it('keeps a hidden row whole, and does not hold back a save for it', async () => {
    expect(await publish((words) => ({ ...words, lookRows: words.lookRows.map((row) => ({ ...row, shown: false, after: 2 as const, image: { ...row.image, position: '10% 20%' }, productSlugs: ['a-product-since-removed'] })) }))).toMatchObject({ ok: true })
    expect(lookRowFor('men', 'denim-shirts', await getDocument('collections'))).toMatchObject({ shown: false, after: 2, title: 'Denim and chambray', image: { position: '10% 20%' } })
    expect(await publish((words) => ({ ...words, lookRows: words.lookRows.map((row) => ({ ...row, shown: undefined })) }))).toMatchObject({ ok: false })
  })
})

describe('sold-out items', () => {
  type Row = { slug: string }
  const slugs = (rows: readonly Row[]) => rows.map((row) => row.slug)
  /** What the shop shows first in each of its own lists, as a customer opens them. */
  async function lists() {
    const soldOutLast = showsSoldOutLast(await getDocument('collections'))
    const page = async (kind: 'category' | 'all' | 'new-in', slug: string, sort: ListingSort = 'recommended') => slugs((await getListingPage({ side: 'men', kind, slug, soldOutLast }, { ...EMPTY_QUERY, sort })).matches)
    return {
      oxford: await page('category', 'oxford-shirts'),
      cheapest: await page('category', 'oxford-shirts', 'price-asc'),
      all: await page('all', 'all'),
      newIn: await page('new-in', 'new-in'),
      search: slugs(await searchProducts('shirt', 100)),
      fabric: slugs(await listProducts({ fabric: 'oxford-cotton' })),
      home: slugs((await homePicks('men', { ...(await getDocument('home.men')), newIn: { shown: true, count: 3 } }, MEN_ONLY)).newIn),
    }
  }

  it('are last in every list the shop orders itself, and in place again with stock or once the owner turns it off', async () => {
    const before = await lists()
    // The first of New in, sold out in every size.
    const first = before.newIn[0]!
    const stock = (await db.execute(sql`select v.id, v.stock from variants v join products p on p.id = v.product_id where p.slug in (${first}, 'the-oxford-shirt')`)) as unknown as { id: number; stock: number }[]
    const sellOut = () => db.execute(sql`update variants v set stock = 0 from products p where p.id = v.product_id and p.slug in (${first}, 'the-oxford-shirt')`)
    const last = (list: string[]) => [...list.filter((slug) => slug !== first && slug !== 'the-oxford-shirt'), ...list.filter((slug) => slug === first || slug === 'the-oxford-shirt')]
    try {
      await sellOut()
      const now = await lists()
      for (const key of ['oxford', 'cheapest', 'all', 'newIn', 'search', 'fabric'] as const) expect(now[key], key).toEqual(last(before[key]))
      // A row that fills itself starts with what can be bought.
      expect(now.home).toEqual(now.newIn.slice(0, 3))
      expect(slugs((await getYouMayAlsoLike('the-linen-shirt')).items)).not.toContain('the-oxford-shirt')
      // Products chosen by hand keep the owner's order.
      expect(slugs(await listProducts({ slugs: [first, 'the-denim-shirt'] }))).toEqual([first, 'the-denim-shirt'])

      // One size back in stock is enough.
      await db.execute(sql`update variants set stock = 1 where id = ${stock[0]!.id}`)
      expect(new Set(slugs((await listProducts({ slugs: [first, 'the-oxford-shirt'] })).filter((card) => card.soldOut))).size).toBe(first === 'the-oxford-shirt' ? 0 : 1)
      await sellOut()

      expect(await publish((words) => ({ ...words, soldOutLast: false }))).toMatchObject({ ok: true })
      expect(await lists()).toEqual(before)
      const { published } = await readDocument('collections')
      expect([...collectionsChanged(published, { ...published, soldOutLast: undefined })]).toEqual(['shared'])
      expect(await publish((words) => ({ ...words, soldOutLast: undefined }))).toMatchObject({ ok: true })
      expect((await lists()).oxford).toEqual(last(before.oxford))
    } finally {
      for (const { id, stock: pieces } of stock) await db.execute(sql`update variants set stock = ${pieces} where id = ${id}`)
      await publish((words) => ({ ...words, soldOutLast: undefined }))
    }
    expect(await lists()).toEqual(before)
  })
})

describe('the History of names and words', () => {
  const entries = (entity: 'category' | 'collection') => db.select().from(staffActions).where(and(eq(staffActions.entity, entity), eq(staffActions.action, `${entity}.updated`))).orderBy(desc(staffActions.id))

  it('puts a category’s earlier name back, with its menu link, and leaves its other words', async () => {
    const [{ id } = { id: 0 }] = await db.select({ id: categories.id }).from(categories).where(eq(categories.slug, 'linen-shirts'))
    const save = (name: string, inSentence: string) => getOfficeCategory(id).then((row) => act(updateCategoryAction, { id: String(id), version: String(row!.version), name, inSentence, description: row!.description ?? '', searchWords: 'summer', itemName: '' }))
    const before = Date.now()
    expect(await save('Nehru jackets', 'Nehru jackets')).toMatchObject({ ok: true })
    expect((await metadata('linen-shirts')).title).toBe('Men’s Nehru jackets')
    const [entry] = await entries('category')
    // The menus' own screen says when they changed in the shop, and who changed them.
    expect((await readDocument('settings.menus')).info).toMatchObject({ publishedAt: expect.any(Date), publishedBy: 'Priya Nair' })
    expect((await readDocument('settings.menus')).info.publishedAt!.getTime()).toBeGreaterThanOrEqual(before)
    expect(entry!.detail).toMatchObject({ changed: { name: { from: 'Linen shirts', to: 'Nehru jackets' }, inSentence: { from: null, to: 'Nehru jackets' } } })
    const back = (field: string) => act(putWordBackAction, { entity: 'category', entityId: String(id), entry: String(entry!.id), field })
    expect(await back('name')).toMatchObject({ ok: true })
    expect(await getOfficeCategory(id)).toMatchObject({ name: 'Linen shirts', inSentence: 'Nehru jackets', searchWords: 'summer' })
    expect((await readDocument('settings.menus')).value.nav.men.find((link) => link.href === '/men/linen-shirts')?.label).toBe('Linen shirts')
    expect(await back('inSentence')).toMatchObject({ ok: true })
    expect(await getOfficeCategory(id)).toMatchObject({ name: 'Linen shirts', inSentence: null })
    // Only a field the entry changed, and only an entry of this category.
    expect(await back('description')).toMatchObject({ ok: false })
    expect(await act(putWordBackAction, { entity: 'category', entityId: String(id + 1), entry: String(entry!.id), field: 'name' })).toMatchObject({ ok: false })
  })

  it('puts back the name of New in', async () => {
    const sale = async () => (await listStandingCollections()).find((c) => c.slug === 'new-in')!
    await act(renameCollectionAction, { slug: 'new-in', name: 'Just arrived', version: String((await sale()).version) })
    const [entry] = await entries('collection')
    expect(await act(putWordBackAction, { entity: 'collection', entityId: '/men/new-in', entry: String(entry!.id), field: 'name' })).toMatchObject({ ok: true })
    expect((await sale()).name).toBe('New in')
  })
})
