import { execFileSync } from 'node:child_process'
import { and, desc, eq } from 'drizzle-orm'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { asBrowser, newBrowser } from './setup'
import { generateMetadata } from '@/app/(shop)/[side]/[category]/page'
import { updateCategoryAction } from '@/app/actions/admin/site/categories'
import { renameCollectionAction } from '@/app/actions/admin/site/collections'
import { saveDocumentAction } from '@/app/actions/admin/site/documents'
import { putWordBackAction } from '@/app/actions/admin/site/word-history'
import { lookRowFor } from '@/content/collections'
import type { CollectionsDocument } from '@/lib/site/content'
import { signInStaff } from '@/server/admin/auth'
import { getOfficeCategory } from '@/server/admin/site/categories'
import { listStandingCollections } from '@/server/admin/site/collections'
import { readDocument } from '@/server/admin/site/documents'
import { collectionsChanged, loadCollectionsOverview } from '@/server/admin/site/home-editors'
import { db } from '@/server/db/client'
import { categories, rateLimitHits, staffActions } from '@/server/db/schema'
import { getDocument } from '@/server/site'

/*
 * What a collection's page gained in Site, Collections (its picture, search words, opening order and
 * the Shop the look controls, the shop's filters) and the History of names and words, against a
 * real database.
 */

vi.mock('next/cache', () => ({ cacheLife: () => {}, cacheTag: () => {}, updateTag: () => {}, revalidateTag: () => {}, refresh: () => {} }))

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

describe('the History of names and words', () => {
  const entries = (entity: 'category' | 'collection') => db.select().from(staffActions).where(and(eq(staffActions.entity, entity), eq(staffActions.action, `${entity}.updated`))).orderBy(desc(staffActions.id))

  it('puts a category’s earlier name back, with its menu link, and leaves its other words', async () => {
    const [{ id } = { id: 0 }] = await db.select({ id: categories.id }).from(categories).where(eq(categories.slug, 'linen-shirts'))
    const save = (name: string, inSentence: string) => getOfficeCategory(id).then((row) => act(updateCategoryAction, { id: String(id), version: String(row!.version), name, inSentence, description: row!.description ?? '', searchWords: 'summer', itemName: '' }))
    expect(await save('Nehru jackets', 'Nehru jackets')).toMatchObject({ ok: true })
    expect((await metadata('linen-shirts')).title).toBe('Men’s Nehru jackets')
    const [entry] = await entries('category')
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
