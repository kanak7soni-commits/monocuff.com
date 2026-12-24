import { execFileSync } from 'node:child_process'
import { and, asc, eq } from 'drizzle-orm'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { asBrowser, newBrowser, type Browser } from './setup'
import {
  addCollectionAction,
  moveCollectionAction,
  moveProductAction,
  removeCollectionAction,
  renameCollectionAction,
  saveCollectionProductsAction,
  setCollectionHiddenAction,
} from '@/app/actions/admin/site/collections'
import { changeCollectionAddressAction } from '@/app/actions/admin/site/addresses'
import { addCategoryAction, setCategoryHiddenAction } from '@/app/actions/admin/site/categories'
import { publishDocumentAction, restoreDocumentAction, saveDocumentAction } from '@/app/actions/admin/site/documents'
import { putWordBackAction } from '@/app/actions/admin/site/word-history'
import sitemap from '@/app/sitemap'
import { collectionTitle } from '@/content/collections'
import { EMPTY_QUERY, parseListingQuery } from '@/lib/listing'
import { MEN_ONLY } from '@/lib/sides'
import type { CollectionsDocument } from '@/lib/site/content'
import { listActions } from '@/server/admin/audit'
import { subjectsOf } from '@/server/admin/audit-subjects'
import { signInStaff } from '@/server/admin/auth'
import { readDocument } from '@/server/admin/site/documents'
import { loadHomeEditor, officeCollections } from '@/server/admin/site/home-editors'
import { sitePathIndex } from '@/server/admin/site/paths'
import { listPickedCollections } from '@/server/admin/site/picked-collections'
import { historyOf } from '@/server/admin/site/word-history'
import { getCategories, listProducts } from '@/server/catalog'
import { db } from '@/server/db/client'
import { categories, collections, contentPages, contentRevisions, oldAddresses, products, rateLimitHits, staffActions } from '@/server/db/schema'
import { getCollection, getListingPage } from '@/server/listing'
import { readCollectionSlugs } from '@/server/listing-paths'
import { getSettings } from '@/server/site'
import { shownAddresses } from '@/server/site/shown'

/*
 * Hand-picked collections (Catalogue, Categories), against a real database: added, filled, ordered,
 * shown, hidden and removed, and what each of these changes on the shop.
 */

// Next's own wait for the request, which there is none of here (the sitemap).
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => {} }))
vi.mock('next/cache', () => ({ cacheLife: () => {}, cacheTag: () => {}, updateTag: () => {}, revalidateTag: () => {}, refresh: () => {}, io: async () => {} }))

const browsers: Record<'owner' | 'assistant', Browser> = { owner: newBrowser(), assistant: newBrowser() }

beforeAll(async () => {
  execFileSync('sh', ['-c', 'npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts'], { env: process.env, stdio: 'pipe' })
  await db.delete(rateLimitHits)
  for (const [role, email] of [['owner', 'priya@stitchford.com'], ['assistant', 'neha@stitchford.com']] as const) {
    const signed = await asBrowser(browsers[role], () => signInStaff(email, 'stitchford-office-2026'))
    if (!signed.ok) throw new Error(`could not sign in ${role}`)
  }
}, 180_000)

type Fields = Record<string, string | string[]>
function act<T>(action: (previous: unknown, form: FormData) => Promise<T>, fields: Fields, role: 'owner' | 'assistant' = 'owner'): Promise<T> {
  const form = new FormData()
  for (const [name, value] of Object.entries(fields)) for (const v of [value].flat()) form.append(name, v)
  return asBrowser(browsers[role], () => action(null, form))
}
const errorsOf = (result: object) => ('fieldErrors' in result ? (result.fieldErrors as Record<string, string>) : {})
const EDIT = { name: 'The Office Edit', slug: 'office-edit', introduction: 'Shirts for the working week.', addToMenu: 'on' }
const PRODUCTS = ['the-linen-shirt', 'the-oxford-shirt', 'the-denim-shirt']
const choose = (chosen: string[], was: string[]) => act(saveCollectionProductsAction, { slug: 'office-edit', product: chosen, was: was.join() })
const show = (hidden: boolean) => act(setCollectionHiddenAction, { slug: 'office-edit', hidden: String(hidden) })
const listed = async () => (await getListingPage((await getCollection('men', 'office-edit'))!, EMPTY_QUERY)).matches.map((item) => item.slug)

describe('a hand-picked collection', () => {
  it('is added hidden, with its introduction, its menu link waiting, and nothing on the shop yet', async () => {
    const before = await readCollectionSlugs()
    expect(await act(addCollectionAction, EDIT)).toMatchObject({ ok: true, slug: 'office-edit', message: 'The Office Edit added. It is hidden until you show it. Its menu link will appear when you show it.' })
    expect(await listPickedCollections()).toMatchObject([{ slug: 'office-edit', name: 'The Office Edit', hidden: true, chosen: 0, products: 0, path: '/men/office-edit' }])
    expect((await readDocument('collections')).published.introductions['men/office-edit']).toBe(EDIT.introduction)
    expect(await readCollectionSlugs()).toEqual(before)
    expect(await getCollection('men', 'office-edit')).toBeNull()
    expect((await getSettings()).menus.nav.men.some((link) => link.href === '/men/office-edit')).toBe(false)
    // Links to it are accepted, and wait with it.
    expect((await sitePathIndex()).paths).toContain('/men/office-edit')
    expect((await officeCollections()).find((c) => c.slug === 'office-edit')).toMatchObject({ kind: 'picked', key: 'men/office-edit', hidden: true })
  })

  it('refuses an address in use, by a category, New in or another collection, and a category the address of a collection', async () => {
    expect(errorsOf(await act(addCollectionAction, { ...EDIT, slug: 'linen-shirts' })).slug).toContain('There is already a page at /men/linen-shirts.')
    expect(errorsOf(await act(addCollectionAction, { ...EDIT, slug: 'new-in' })).slug).toContain('reserved for New in')
    expect(errorsOf(await act(addCollectionAction, EDIT)).slug).toContain('already a page')
    expect(errorsOf(await act(addCategoryAction, { name: 'Office', slug: 'office-edit' })).slug).toContain('already a page')
    expect(errorsOf(await act(addCollectionAction, { ...EDIT, name: '', slug: 'other' })).name).toBeTruthy()
    // The form has no Add link: a link in the introduction is typed.
    expect(errorsOf(await act(addCollectionAction, { ...EDIT, slug: 'other', introduction: 'See [our size guide](size guide).' })).introduction).toBe(
      '“[our size guide](size guide)” is not recognised as a link. Write a link as [words](address), with no spaces in the address.',
    )
    expect(await act(addCollectionAction, { ...EDIT, slug: 'other' }, 'assistant')).toMatchObject({ ok: false })
  })

  it('holds the products chosen, in their order, and is then listed wherever categories are', async () => {
    expect(await choose(PRODUCTS, [])).toMatchObject({ ok: true })
    expect(await show(false)).toMatchObject({ ok: true, message: 'The Office Edit shown in the shop at /men/office-edit, with its menu links.' })
    expect(await listed()).toEqual(PRODUCTS)
    expect((await listProducts({ side: 'men', category: 'office-edit' })).map((p) => p.slug)).toEqual(PRODUCTS)
    expect((await getCategories('men', MEN_ONLY)).at(-1)).toMatchObject({ slug: 'office-edit', name: 'The Office Edit', count: 3, picked: true })
    expect((await readCollectionSlugs()).men).toContain('office-edit')
    expect((await getSettings()).menus.nav.men.some((link) => link.href === '/men/office-edit')).toBe(true)
    expect([...(await shownAddresses()).collections!]).toContain('/men/office-edit')
    expect((await sitemap()).some((entry) => entry.url.endsWith('/men/office-edit'))).toBe(true)
    expect((await loadHomeEditor('men')).categories.at(-1)).toMatchObject({ slug: 'office-edit', products: 3 })
    expect(collectionTitle((await getCollection('men', 'office-edit'))!)).toBe('The Office Edit')
    // Products of several categories: it offers the Category filter.
    const page = await getListingPage((await getCollection('men', 'office-edit'))!, parseListingQuery({ category: 'linen-shirts' }))
    expect(page.facets.categories.map((option) => option.value).sort()).toEqual(['denim-shirts', 'linen-shirts', 'oxford-shirts'])
    expect(page.matches.map((item) => item.slug)).toEqual(['the-linen-shirt'])
  })

  it('refuses a list opened before another person’s change, and orders of its products by the shop’s own', async () => {
    expect(await choose(['the-oxford-shirt'], [])).toMatchObject({ ok: false, message: expect.stringContaining('changed since you opened this page') })
    const next = [PRODUCTS[2]!, PRODUCTS[0]!, PRODUCTS[1]!]
    expect(await choose(next, PRODUCTS)).toMatchObject({ ok: true })
    expect(await listed()).toEqual(next)
    const order = await db.select({ slug: products.slug, sort: products.sort }).from(products).orderBy(asc(products.id))
    expect(await act(moveProductAction, { slug: 'office-edit', product: 'the-oxford-shirt', direction: 'first' })).toMatchObject({ ok: false })
    expect(await db.select({ slug: products.slug, sort: products.sort }).from(products).orderBy(asc(products.id))).toEqual(order)
  })

  it('leaves out a product that is a draft or in a hidden category, which keeps its place', async () => {
    const [linen] = await db.select({ id: categories.id }).from(categories).where(eq(categories.slug, 'linen-shirts'))
    await act(setCategoryHiddenAction, { id: String(linen!.id), hidden: 'true' })
    expect(await listed()).toEqual(['the-denim-shirt', 'the-oxford-shirt'])
    expect((await getCategories('men', MEN_ONLY)).at(-1)).toMatchObject({ slug: 'office-edit', count: 2 })
    expect(await listPickedCollections()).toMatchObject([{ chosen: 3, products: 2 }])
    await act(setCategoryHiddenAction, { id: String(linen!.id), hidden: 'false' })
    expect(await listed()).toEqual(['the-denim-shirt', 'the-linen-shirt', 'the-oxford-shirt'])
  })

  it('is renamed with its menu link, moved among the others and hidden again', async () => {
    const { version } = (await listPickedCollections())[0]!
    expect(await act(renameCollectionAction, { slug: 'office-edit', name: 'Office Wear', inSentence: 'Office Wear', version: String(version) })).toMatchObject({ ok: true })
    expect((await getSettings()).menus.nav.men.find((link) => link.href === '/men/office-edit')?.label).toBe('Office Wear')
    expect(await getCollection('men', 'office-edit')).toMatchObject({ name: 'Office Wear', inSentence: 'Office Wear' })
    await act(addCollectionAction, { name: 'Gifts', slug: 'gifts' })
    expect(await act(moveCollectionAction, { slug: 'gifts', direction: 'up' })).toMatchObject({ ok: true, message: 'Gifts moved to position 1 of 2.' })
    expect((await listPickedCollections()).map((c) => c.slug)).toEqual(['gifts', 'office-edit'])
    // Gifts was added without a menu link.
    expect(await act(setCollectionHiddenAction, { slug: 'gifts', hidden: 'false' })).toMatchObject({
      ok: true,
      message: 'Gifts shown in the shop at /men/gifts. It has no menu link of its own yet. To add one, open Site, Menus and footer.',
    })
    await act(setCollectionHiddenAction, { slug: 'gifts', hidden: 'true' })
    await show(true)
    expect(await getCollection('men', 'office-edit')).toBeNull()
    expect(await listProducts({ side: 'men', category: 'office-edit' })).toEqual([])
  })

  it('is given another address, with its menu link, words and history following, and back', async () => {
    const version = async (slug: string) => String((await listPickedCollections()).find((c) => c.slug === slug)!.version)
    const change = async (from: string, to: string, role: 'owner' | 'assistant' = 'owner') => act(changeCollectionAddressAction, { collection: from, slug: to, version: await version(from) }, role)
    expect(errorsOf(await change('office-edit', 'linen-shirts')).slug).toContain('There is already a page at /men/linen-shirts.')
    expect(errorsOf(await change('office-edit', 'gifts')).slug).toContain('already a page')
    expect(errorsOf(await change('office-edit', 'sale')).slug).toContain('reserved for Sale')
    expect(errorsOf(await change('office-edit', 'office-edit')).slug).toContain('address it has now')
    expect(await change('office-edit', 'office-wear', 'assistant')).toMatchObject({ ok: false })
    expect(await act(changeCollectionAddressAction, { collection: 'office-edit', slug: 'office-wear', version: '1' })).toMatchObject({ ok: false, conflict: true })
    expect(await act(changeCollectionAddressAction, { collection: 'new-in', slug: 'arrivals', version: '1' })).toMatchObject({ ok: false })

    await show(false)
    expect(await change('office-edit', 'office-wear')).toMatchObject({ ok: true, slug: 'office-wear', message: expect.stringMatching(/^The web address is now \/men\/office-wear\. .+ Visitors who open \/men\/office-edit are sent to the new address\.$/) })
    expect((await readCollectionSlugs()).men).toContain('office-wear')
    expect((await readCollectionSlugs()).men).not.toContain('office-edit')
    expect((await getSettings()).menus.nav.men.find((link) => link.href === '/men/office-wear')?.label).toBe('Office Wear')
    expect((await readDocument('collections')).published.introductions['men/office-wear']).toBe(EDIT.introduction)
    expect((await listProducts({ side: 'men', category: 'office-wear' })).map((p) => p.slug)).toEqual(['the-denim-shirt', 'the-linen-shirt', 'the-oxford-shirt'])
    expect(await db.select({ target: oldAddresses.target, reason: oldAddresses.reason }).from(oldAddresses).where(eq(oldAddresses.path, '/men/office-edit'))).toEqual([{ target: '/men/office-wear', reason: 'moved' }])
    // Its History holds what was done at both addresses, and names it by the one it has now.
    const history = await listActions(await historyOf('collection', '/men/office-wear'))
    expect([history[0]!.entityId, history.at(-1)!.action, history.at(-1)!.entityId]).toEqual(['/men/office-wear', 'collection.created', '/men/office-edit'])
    expect(new Set((await subjectsOf(history)).map((subject) => subject?.href))).toEqual(new Set(['/admin/site/collections/men/office-wear']))
    const [entry] = await db.select().from(staffActions).where(eq(staffActions.action, 'collection.address_changed'))
    expect(await subjectsOf([{ ...entry!, detail: entry!.detail as Record<string, unknown> }])).toEqual([{ name: 'Office Wear', href: '/admin/site/collections/men/office-wear' }])

    expect(await change('office-wear', 'office-edit')).toMatchObject({ ok: true, slug: 'office-edit' })
    expect(await db.select({ path: oldAddresses.path, target: oldAddresses.target }).from(oldAddresses)).toEqual([{ path: '/men/office-wear', target: '/men/office-edit' }])
    await show(true)
  })

  it('takes no words typed on a screen that was opened before its address changed, and says so', async () => {
    const opened = await readDocument('collections')
    const write = (slug: string, text: string, intent: string) =>
      act(saveDocumentAction, { key: 'collections', version: String(opened.info.version), value: JSON.stringify({ ...opened.value, introductions: { ...opened.value.introductions, [`men/${slug}`]: text } }), intent })
    const { version } = (await listPickedCollections()).find((c) => c.slug === 'gifts')!
    expect(await act(changeCollectionAddressAction, { collection: 'gifts', slug: 'presents', version: String(version) })).toMatchObject({ ok: true })
    // Gifts had no words that would have followed it, so the screen still holds their latest version.
    expect((await readDocument('collections')).info.version).toBe(opened.info.version)
    for (const intent of ['draft', 'publish']) {
      expect(await write('gifts', 'Shirts to give, wrapped by hand.', intent)).toEqual({
        ok: false,
        message:
          'This collection has been removed, or its web address has been changed, since you opened this screen. Your changes have not been saved. Copy any text you want to keep, then open the collection again from Collections.',
      })
    }
    expect((await readDocument('collections')).value.introductions).not.toHaveProperty('men/gifts')
    // At its address of now, and for Sale, which has no row among the categories and collections, they are taken.
    expect(await write('presents', 'Shirts to give, wrapped by hand.', 'draft')).toMatchObject({ ok: true })
    const { value, info } = await readDocument('collections')
    expect(await act(saveDocumentAction, { key: 'collections', version: String(info.version), value: JSON.stringify({ ...value, introductions: { ...value.introductions, 'men/sale': 'Our last pieces of the season.' } }), intent: 'publish' })).toMatchObject({ ok: true })
    expect((await readDocument('collections')).published.introductions).toMatchObject({ 'men/presents': 'Shirts to give, wrapped by hand.', 'men/sale': 'Our last pieces of the season.' })
  })

  it('is removed with its words and menu links, unless a page links to it', async () => {
    const { version } = (await listPickedCollections()).find((c) => c.slug === 'office-edit')!
    const [page] = await db.select({ id: contentPages.id, draft: contentPages.draft }).from(contentPages).limit(1)
    await db.update(contentPages).set({ draft: { title: 'Test', blocks: [{ type: 'paragraph', text: 'See [the edit](/men/office-edit).' }] } as never }).where(eq(contentPages.id, page!.id))
    expect(await act(removeCollectionAction, { slug: 'office-edit', version: String(version) })).toMatchObject({ ok: false, message: expect.stringContaining('cannot be removed while') })
    await db.update(contentPages).set({ draft: page!.draft }).where(eq(contentPages.id, page!.id))
    expect(await act(removeCollectionAction, { slug: 'office-edit', version: String(version) })).toMatchObject({ ok: true })
    expect(await db.select().from(collections).where(eq(collections.slug, 'office-edit'))).toEqual([])
    expect((await readDocument('collections')).published.introductions).not.toHaveProperty('men/office-edit')
    expect((await readDocument('settings.menus')).value.nav.men.some((link) => link.href === '/men/office-edit')).toBe(false)
    expect((await db.select().from(staffActions).where(eq(staffActions.entityId, '/men/office-edit'))).map((entry) => entry.action)).toEqual(
      expect.arrayContaining(['collection.created', 'collection.products_changed', 'collection.shown', 'collection.updated', 'collection.hidden', 'collection.removed']),
    )
  })

  it('starts with the words given to it alone, although an earlier version brought back those of a removed one at its address', async () => {
    const restore = async (intent: 'draft' | 'publish') => {
      const versions = await db.select().from(contentRevisions).where(and(eq(contentRevisions.kind, 'document'), eq(contentRevisions.ref, 'collections')))
      const kept = versions.find((version) => 'men/office-edit' in (version.snapshot as CollectionsDocument).introductions)!
      expect(await act(restoreDocumentAction, { key: 'collections', version: String((await readDocument('collections')).info.version), revision: String(kept.id) })).toMatchObject({ ok: true })
      if (intent === 'publish') expect(await act(publishDocumentAction, { key: 'collections', version: String((await readDocument('collections')).info.version) })).toMatchObject({ ok: true })
      const { value, published } = await readDocument('collections')
      expect((intent === 'publish' ? published : value).introductions['men/office-edit']).toBe(EDIT.introduction)
    }
    const add = async (introduction: string) => {
      expect(await act(addCollectionAction, { name: 'The Office Edit', slug: 'office-edit', introduction })).toMatchObject({ ok: true })
      const { value, published } = await readDocument('collections')
      return [published.introductions['men/office-edit'], value.introductions['men/office-edit']]
    }
    await restore('publish')
    expect(await add('')).toEqual([undefined, undefined])
    const { version } = (await listPickedCollections()).find((c) => c.slug === 'office-edit')!
    expect(await act(removeCollectionAction, { slug: 'office-edit', version: String(version) })).toMatchObject({ ok: true })
    await restore('draft')
    expect(await add('Shirts for a new office.')).toEqual(['Shirts for a new office.', 'Shirts for a new office.'])
  })

  it('has a History of its own, also at an address that another had before it', async () => {
    const version = async (slug: string) => String((await listPickedCollections()).find((c) => c.slug === slug)!.version)
    const history = async (slug: string) => listActions(await historyOf('collection', `/men/${slug}`))
    const actions = async (slug: string) => (await history(slug)).map((entry) => entry.action)
    expect(await act(addCollectionAction, { name: 'Summer edit', slug: 'summer-edit' })).toMatchObject({ ok: true })
    expect(await act(renameCollectionAction, { slug: 'summer-edit', name: 'Resort edit', inSentence: 'Resort edit', version: await version('summer-edit') })).toMatchObject({ ok: true })
    expect(await act(changeCollectionAddressAction, { collection: 'summer-edit', slug: 'resort-edit', version: await version('summer-edit') })).toMatchObject({ ok: true })
    expect(await act(addCollectionAction, { name: 'Summer edit', slug: 'summer-edit' })).toMatchObject({ ok: true })
    expect(await actions('resort-edit')).toEqual(['collection.address_changed', 'collection.updated', 'collection.created'])
    expect(await actions('summer-edit')).toEqual(['collection.created'])

    // Restore puts a name back on the collection that had it, and in History each entry names the one it is about.
    const [, renamed] = await history('resort-edit')
    const restore = (slug: string) => act(putWordBackAction, { entity: 'collection', entityId: `/men/${slug}`, entry: String(renamed!.id), field: 'name' })
    expect(await restore('summer-edit')).toMatchObject({ ok: false })
    expect(await subjectsOf([renamed!, ...(await history('summer-edit'))])).toEqual([
      { name: 'Resort edit', href: '/admin/site/collections/men/resort-edit' },
      { name: 'Summer edit', href: '/admin/site/collections/men/summer-edit' },
    ])
    expect(await restore('resort-edit')).toMatchObject({ ok: true })
    expect((await listPickedCollections()).find((c) => c.slug === 'resort-edit')).toMatchObject({ name: 'Summer edit' })

    // One kept without its number, as they were at first, is found by the address.
    await db.update(staffActions).set({ detail: { name: 'Summer edit' } }).where(eq(staffActions.id, (await history('summer-edit'))[0]!.id))
    expect(await actions('summer-edit')).toEqual(['collection.created'])
  })
})
