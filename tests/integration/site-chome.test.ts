import { execFileSync } from 'node:child_process'
import { and, desc, eq, inArray } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { asBrowser, newBrowser, type Browser } from './setup'
import { discardDocumentDraftAction, publishDocumentAction, restoreDocumentAction, saveDocumentAction } from '@/app/actions/admin/site/documents'
import { removeStoryAction } from '@/app/actions/admin/site/stories'
import { emptyCollection, lookRowFor } from '@/content/collections'
import type { CollectionsDocument, HomeDocument } from '@/lib/site/content'
import { resolveFacts, startingFacts } from '@/lib/site/facts'
import { MEN_ONLY } from '@/lib/sides'
import { signInStaff } from '@/server/admin/auth'
import type { StaffRole } from '@/server/admin/permissions'
import { readDocument } from '@/server/admin/site/documents'
import { loadBandsEditor, loadCollectionEditor, loadCollectionsOverview, loadHomeEditor } from '@/server/admin/site/home-editors'
import { db } from '@/server/db/client'
import { contentRevisions, journalStories, products, rateLimitHits, siteDocuments, staffActions } from '@/server/db/schema'
import { getDocument } from '@/server/site'
import { homePicks } from '@/server/site/home'
import { shownProductSlugs, shownStories } from '@/server/site/shown'
import { startingDocument } from '@/server/site/starting-content'

/*
 * The home pages and the collection words from the database (Site, Home pages; Site, Collections),
 * against a real database: the documents through the office's actions per role (draft, publish,
 * discard, the conflict refusal, restore, the audit, the cache tags), the checks (a product or
 * story that does not exist, a chalk word not in the headline), the shop's reads (published words
 * with their facts; the picks shown and the stand-ins for those no longer shown, spec/SIDES.md
 * §5.4), and the editors' loads.
 */

const cache = vi.hoisted(() => ({ tags: [] as unknown[][], refreshed: 0 }))
vi.mock('next/cache', () => ({
  cacheLife: () => {},
  cacheTag: () => {},
  updateTag: (tag: string) => void cache.tags.push([tag, 'update']),
  revalidateTag: (...args: unknown[]) => void cache.tags.push(args),
  refresh: () => void cache.refreshed++,
}))

const PASSWORD = 'stitchford-office-2026'
const EMAIL: Record<StaffRole, string> = { owner: 'priya@stitchford.com', manager: 'arjun@stitchford.com', assistant: 'neha@stitchford.com' }
const office: Partial<Record<StaffRole, Browser>> = {}

beforeAll(async () => {
  execFileSync('sh', ['-c', 'npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts'], { env: process.env, stdio: 'pipe' })
  await db.delete(rateLimitHits)
  for (const role of ['owner', 'manager', 'assistant'] as const) {
    const browser = newBrowser()
    const signed = await asBrowser(browser, () => signInStaff(EMAIL[role], PASSWORD))
    if (!signed.ok) throw new Error(`could not sign in ${role}`)
    office[role] = browser
  }
}, 180_000)

afterAll(async () => {
  // Put the catalogue and the journal back as the seed left them.
  await db.update(products).set({ status: 'active' })
  await db.update(journalStories).set({ status: 'published' })
})

beforeEach(() => {
  cache.tags = []
  cache.refreshed = 0
})

const as = <T,>(role: StaffRole, run: () => Promise<T>): Promise<T> => asBrowser(office[role]!, run)
const tagsExpired = () => cache.tags.filter((t) => typeof t[1] === 'object').map((t) => t[0])

function form(fields: Record<string, string | number>): FormData {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.append(name, String(value))
  return data
}

async function versionOf(key: string): Promise<number> {
  const [row] = await db.select({ version: siteDocuments.version }).from(siteDocuments).where(eq(siteDocuments.key, key))
  return row!.version
}

async function lastAudit(key: string) {
  const [row] = await db.select().from(staffActions).where(and(eq(staffActions.entity, 'document'), eq(staffActions.entityId, key))).orderBy(desc(staffActions.id)).limit(1)
  return row
}

const save = (role: StaffRole, key: string, value: unknown, version: number, intent: 'draft' | 'publish') =>
  as(role, () => saveDocumentAction(null, form({ key, version, value: JSON.stringify(value), intent })))

describe('Site, Home page: a home page through the actions', () => {
  it('refuses an assistant; keeps a manager’s change as a draft off the shop; publishes it; audits and expires the page', async () => {
    const start = startingDocument('home.men')
    const changed: HomeDocument = { ...start, headline: { text: 'Shirts for the heat and for work', chalk: 'heat' }, intro: 'Our {{season}} shirts, sewn in Bengaluru.' }
    const v = await versionOf('home.men')

    const refused = await save('assistant', 'home.men', changed, v, 'draft')
    expect(refused).toMatchObject({ ok: false, message: 'Only managers and owners can do this.' })

    const draft = await save('manager', 'home.men', changed, v, 'draft')
    expect(draft).toMatchObject({ ok: true, version: v + 1 })
    expect(draft.message).toMatch(/draft saved/)
    expect(tagsExpired()).toEqual([])
    expect((await getDocument('home.men')).headline.text).toBe('Shirts for every occasion')
    expect((await lastAudit('home.men'))?.action).toBe('document.draft_saved')

    const published = await as('manager', () => publishDocumentAction(null, form({ key: 'home.men', version: v + 1 })))
    expect(published).toMatchObject({ ok: true, version: v + 2 })
    expect(tagsExpired()).toContain('site:doc:home.men')
    const shop = await getDocument('home.men')
    expect(shop.headline).toEqual({ text: 'Shirts for the heat and for work', chalk: 'heat' })
    // Facts are filled in on the shop.
    expect(shop.intro).toBe('Our Winter 2026 shirts, sewn in Bengaluru.')
    expect((await lastAudit('home.men'))?.action).toBe('document.published')
  })

  it('refuses a second save over a newer version, naming who saved', async () => {
    const v = await versionOf('home.men')
    const value = startingDocument('home.men')
    expect(await save('owner', 'home.men', { ...value, heroTitle: 'The Oxford Shirt, in sky.' }, v, 'draft')).toMatchObject({ ok: true })
    const late = await save('manager', 'home.men', { ...value, heroTitle: 'The Oxford Shirt.' }, v, 'draft')
    expect(late).toMatchObject({ ok: false, conflict: true })
    expect(late.message).toMatch(/^Priya Nair saved this at .+\. Open the latest version to see their changes\.$/)
  })

  it('discards a draft, leaving the shop as it was and the draft in the history', async () => {
    const v = await versionOf('home.men')
    const discarded = await as('manager', () => discardDocumentDraftAction(null, form({ key: 'home.men', version: v })))
    expect(discarded).toMatchObject({ ok: true })
    const after = await readDocument('home.men')
    expect(after.info.hasDraft).toBe(false)
    expect(after.value.heroTitle).toBe('A dark green shirt, worn untucked with jeans.')
    const kept = await db.select({ state: contentRevisions.state }).from(contentRevisions).where(and(eq(contentRevisions.kind, 'document'), eq(contentRevisions.ref, 'home.men')))
    expect(kept.map((r) => r.state)).toContain('draft')
  })

  it('restores an older version as the draft, to check and publish', async () => {
    const [first] = await db
      .select({ id: contentRevisions.id })
      .from(contentRevisions)
      .where(and(eq(contentRevisions.kind, 'document'), eq(contentRevisions.ref, 'home.men'), eq(contentRevisions.version, 1)))
    const v = await versionOf('home.men')
    const restored = await as('manager', () => restoreDocumentAction(null, form({ key: 'home.men', version: v, revision: first!.id })))
    expect(restored).toMatchObject({ ok: true, version: v + 1 })
    expect(restored.message).toMatch(/restored as a draft/)
    const document = await readDocument('home.men')
    expect(document.info.hasDraft).toBe(true)
    expect((document.value as HomeDocument).headline.text).toBe('Shirts for every occasion')
    // Still the published change on the shop until it is published.
    expect((await getDocument('home.men')).headline.text).toBe('Shirts for the heat and for work')
    expect(await as('owner', () => publishDocumentAction(null, form({ key: 'home.men', version: v + 1 })))).toMatchObject({ ok: true })
    expect((await getDocument('home.men')).headline.text).toBe('Shirts for every occasion')
  })

  it('refuses a product or a story that does not exist, and a chalk word not in the headline, each by its field', async () => {
    const v = await versionOf('home.men')
    const start = startingDocument('home.men')
    const result = await save('manager', 'home.men', { ...start, look: ['the-chambray-shirt', 'the-missing-shirt'], journal: ['caring-for-cotton-and-linen', 'no-such-story'], headline: { text: 'Shirts for every day', chalk: 'travel' } }, v, 'publish')
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.fieldErrors?.['headline.chalk']).toMatch(/headline’s words/)
    const again = await save('manager', 'home.men', { ...start, look: ['the-chambray-shirt', 'the-missing-shirt'], journal: ['caring-for-cotton-and-linen', 'no-such-story'] }, v, 'publish')
    expect(again.ok).toBe(false)
    if (again.ok) return
    expect(again.fieldErrors).toMatchObject({ 'look.1': 'This product is not in the shop. Choose a product from the list.', 'journal.1': 'This story is not published. Choose a story from the list.' })
    expect(await versionOf('home.men')).toBe(v)
  })

  it('keeps a story the band offers from being removed from the journal, saying where it is chosen', async () => {
    const v = await versionOf('home.men')
    expect(await save('manager', 'home.men', { ...startingDocument('home.men'), journal: ['oxford-poplin-or-linen'] }, v, 'publish')).toMatchObject({ ok: true })
    const [story] = await db.select({ id: journalStories.id, version: journalStories.version }).from(journalStories).where(eq(journalStories.slug, 'oxford-poplin-or-linen'))
    const removed = await as('manager', () => removeStoryAction(null, form({ id: story!.id, version: story!.version })))
    expect(removed.ok).toBe(false)
    expect(removed.message).toMatch(/Home page/)
    expect(await save('manager', 'home.men', startingDocument('home.men'), v + 1, 'publish')).toMatchObject({ ok: true })
  })
})

describe('Site, Home page: the bands both pages share', () => {
  it('saves a value stored with the gifting and atelier bands without them, and the shop never shows them (STITCHFORD.md §8)', async () => {
    const v = await versionOf('home.bands')
    const bands = startingDocument('home.bands')
    // As the earlier starting content stored it.
    const older = {
      ...bands,
      gifting: { on: true, title: 'Diwali gifts', line: '{{freeDeliveryPromise}}.', categoryLabel: 'Diwali gifts', note: 'Exchanged at no charge.' },
      atelier: { image: { src: '/images/editorial/linen-shirts-on-wooden-hangers.jpg', alt: 'Pale linen shirts on wooden hangers along a rail' }, caption: 'Before the chalk.', title: 'Finished by hand', intro: 'Every shirt is finished with care.', details: [], services: 'Fittings at our atelier.' },
    }
    await db.update(siteDocuments).set({ published: older }).where(eq(siteDocuments.key, 'home.bands'))
    expect(Object.keys(await getDocument('home.bands'))).toEqual(['making', 'services'])
    const { document } = await loadBandsEditor()
    expect(document.value).toStrictEqual(bands)
    expect(await save('manager', 'home.bands', document.value, v, 'publish')).toMatchObject({ ok: true })
    const [row] = await db.select({ published: siteDocuments.published }).from(siteDocuments).where(eq(siteDocuments.key, 'home.bands'))
    expect(row!.published).toStrictEqual(bands)
  })

  it('saves every word of the bands, the amounts and days following the policies, and refuses an amount in the house face', async () => {
    const v = await versionOf('home.bands')
    const bands = startingDocument('home.bands')
    const services = {
      ...bands.services!,
      sentence: 'Not sure of your size? Ask us and we will help you choose.',
      whatsappLink: 'Write to us on WhatsApp',
      delivery: { name: 'Delivery for all', text: '{{freeDeliveryPromise}}.' },
      returns: { name: 'Returns', text: 'You can return a shirt within {{returnDays}} days.' },
    }
    const making = { title: 'How we make them', facts: [{ title: 'Cotton only', text: 'Every shirt is woven cotton.' }] }
    // The title and the rows' names, and every word of the making band, are set in the house face, where amounts never go.
    const amount = await save('manager', 'home.bands', { ...bands, making: { ...making, facts: [{ title: 'From ₹699', text: 'Shirts from {{deliveryFee}}.' }] }, services: { ...services, title: 'Delivery from ₹79' } }, v, 'publish')
    expect(amount).toMatchObject({ ok: false })
    if (!amount.ok) {
      expect(amount.fieldErrors?.['services.title']).toMatch(/Prices cannot be used in this field/)
      expect(amount.fieldErrors?.['making.facts.0.title']).toMatch(/Prices cannot be used in this field/)
      expect(amount.fieldErrors?.['making.facts.0.text']).toMatch(/Prices cannot be used in this field/)
    }

    expect(await save('manager', 'home.bands', { ...bands, making, services }, v, 'publish')).toMatchObject({ ok: true })
    expect(tagsExpired()).toContain('site:doc:home.bands')
    const shop = await getDocument('home.bands')
    expect(shop.services).toStrictEqual({
      title: 'Delivery and returns',
      sentence: 'Not sure of your size? Ask us and we will help you choose.',
      whatsappLink: 'Write to us on WhatsApp',
      delivery: { name: 'Delivery for all', text: 'Free delivery on orders of ₹999 or more.' },
      returns: { name: 'Returns', text: 'You can return a shirt within 15 days.' },
    })
    expect(shop.making).toStrictEqual(making)
    expect(await save('manager', 'home.bands', bands, v + 1, 'publish')).toMatchObject({ ok: true })
    expect((await getDocument('home.bands')).services).toStrictEqual(resolveFacts(bands.services, startingFacts))
  })

  it('gives the editor the bands’ starting words for a value stored before they were editable, and the shop reads it as stored', async () => {
    const bands = startingDocument('home.bands')
    const { services, ...older } = bands
    await db.update(siteDocuments).set({ published: older }).where(eq(siteDocuments.key, 'home.bands'))
    const { document } = await loadBandsEditor()
    // The facts stay facts, so saving it keeps the amounts and days following the policies.
    expect(document.value.services).toStrictEqual(services)
    expect(document.value.services?.delivery.text).toContain('{{deliveryCharges}}')
    expect(document.value.services?.returns?.text).toContain('{{returnDays}}')
    // The shop has no stored words: HomeView shows the starting words in their place.
    expect((await getDocument('home.bands')).services).toBeUndefined()

    // Stored before the making band and the returns row: the editor starts from the starting words for both.
    const { returns, ...firstServices } = services!
    await db.update(siteDocuments).set({ published: { services: firstServices } }).where(eq(siteDocuments.key, 'home.bands'))
    const first = (await loadBandsEditor()).document.value
    expect(first.making).toStrictEqual(bands.making)
    expect(first.services?.returns).toStrictEqual(returns)
    expect((await getDocument('home.bands')).making).toBeUndefined()
    await db.update(siteDocuments).set({ published: bands }).where(eq(siteDocuments.key, 'home.bands'))
  })
})

describe('the shop’s read of the home page: picks shown, and stand-ins for those that are not', () => {
  it('shows the starting picks', async () => {
    const picks = await homePicks('men', await getDocument('home.men'), MEN_ONLY)
    // The photograph shows no product on sale, so nothing is linked under it.
    expect(picks.look).toEqual([])
    expect(picks).not.toHaveProperty('gifts')
    expect(picks.feature).toEqual({ slug: 'the-linen-shirt', position: '50% 30%', standIn: false })
    expect(picks.primary).toEqual({ label: 'Shop new arrivals', href: '/men/new-in', standIn: false })
    expect(picks.secondary).toEqual({ label: 'Size guide', href: '/help/size-guide' })
    expect(picks.intro).toContain('Made in India, in sizes S to 3XL.')
    // No stories chosen: the newest for men or for everyone leads, then the next three.
    expect([picks.journal.lead?.slug, ...picks.journal.rows.map((s) => s.slug)]).toEqual(['how-a-shirt-should-fit', 'caring-for-cotton-and-linen', 'oxford-poplin-or-linen'])
  })

  it('replaces each pick no longer shown with its stand-in', async () => {
    await db.update(products).set({ status: 'archived' }).where(inArray(products.slug, ['the-chambray-shirt', 'the-linen-shirt', 'the-oxford-shirt']))
    await db.update(journalStories).set({ status: 'draft' }).where(eq(journalStories.slug, 'how-a-shirt-should-fit'))
    try {
      expect(await shownProductSlugs()).not.toContain('the-oxford-shirt')
      expect((await shownStories()).map((s) => s.slug)).not.toContain('how-a-shirt-should-fit')

      const home = {
        ...(await getDocument('home.men')),
        look: ['the-oxford-shirt', 'the-pinstripe-shirt'],
        primary: { label: 'Shop the Oxford Shirt', href: '/products/the-oxford-shirt' },
        secondary: { label: 'How a shirt is made', href: '/journal/how-a-shirt-should-fit' },
        journal: ['how-a-shirt-should-fit', 'caring-for-cotton-and-linen'],
      }
      const picks = await homePicks('men', home, MEN_ONLY)
      // The look leaves out the archived piece; the button stands in.
      expect(picks.look).toEqual(['the-pinstripe-shirt'])
      expect(picks.primary).toEqual({ label: 'Shop new arrivals', href: '/men/new-in', standIn: true })
      // The second link's story is off the journal: the button stands alone.
      expect(picks.secondary).toBeNull()
      // The newest piece shown in the first category with one, cropped at the centre.
      expect(picks.feature).toEqual({ slug: 'the-striped-oxford', standIn: true })
      // A chosen story taken off is skipped; the next one leads and the band is topped up.
      expect([picks.journal.lead?.slug, ...picks.journal.rows.map((s) => s.slug)]).toEqual(['caring-for-cotton-and-linen', 'oxford-poplin-or-linen'])

      // The office offers only the stories shown.
      const editor = await loadHomeEditor('men')
      expect(editor.stories.map((s) => s.slug)).not.toContain('how-a-shirt-should-fit')
    } finally {
      await db.update(products).set({ status: 'active' })
      await db.update(journalStories).set({ status: 'published' })
    }
  })

  it('takes the newest piece shown in the first category with one, and leaves the photograph out when no piece at all is shown', async () => {
    try {
      // The Oxford shirts and the Linen Shirt taken off: the Band-Collar Linen Shirt is the newest
      // piece in the first category that still holds one, Linen shirts, so it stands in beside the index.
      await db.update(products).set({ status: 'archived' }).where(inArray(products.slug, ['the-oxford-shirt', 'the-striped-oxford', 'the-linen-shirt']))
      const some = await homePicks('men', await getDocument('home.men'), MEN_ONLY)
      // The Oxford Shirt the picture shows is off sale too, so the picture links to no shirt.
      expect(some.look).toEqual([])
      expect(some.feature).toEqual({ slug: 'the-band-collar-linen', standIn: true })

      // Nothing at all on sale: the index takes the full width.
      await db.update(products).set({ status: 'archived' })
      const none = await homePicks('men', await getDocument('home.men'), MEN_ONLY)
      expect(none.feature).toBeNull()
    } finally {
      await db.update(products).set({ status: 'active' })
    }
  })
})

describe('Site, Collections: the collection words through the actions', () => {
  it('saves an introduction and a look row as a draft, publishes them, and lists what waits', async () => {
    const v = await versionOf('collections')
    const words = startingDocument('collections')
    const changed: CollectionsDocument = {
      ...words,
      introductions: { ...words.introductions, 'men/linen-shirts': 'Cotton-linen for the heat of {{season}}.' },
      lookRows: [
        ...words.lookRows,
        {
          side: 'men',
          slug: 'cuban-collar-shirts',
          eyebrow: '{{season}}',
          title: 'Open collars for the weekend',
          caption: 'The Cuban Collar Shirt.',
          productSlugs: ['the-cuban-collar-shirt'],
          image: { src: '/images/products/the-cuban-collar-shirt/rust-front.jpg', alt: 'The Cuban Collar Shirt in rust, laid flat, seen from the front' },
        },
      ],
    }
    expect(await save('assistant', 'collections', changed, v, 'draft')).toMatchObject({ ok: false })
    expect(await save('manager', 'collections', changed, v, 'draft')).toMatchObject({ ok: true })
    const overview = await loadCollectionsOverview()
    expect(overview.waiting.sort()).toEqual(['men/cuban-collar-shirts', 'men/linen-shirts'])
    // The shop keeps the published introduction until the draft is published.
    expect((await getDocument('collections')).introductions['men/linen-shirts']).toMatch(/^Lightweight shirts in a breathable cotton-linen blend/)

    const editor = await loadCollectionEditor('men', 'cuban-collar-shirts')
    expect(editor?.waiting.map((w) => w.label)).toEqual(['Linen shirts'])
    expect(await loadCollectionEditor('men', 'no-such-collection')).toBeNull()

    expect(await as('manager', () => publishDocumentAction(null, form({ key: 'collections', version: v + 1 })))).toMatchObject({ ok: true })
    expect(tagsExpired()).toContain('site:doc:collections')
    const shop = await getDocument('collections')
    expect(shop.introductions['men/linen-shirts']).toBe('Cotton-linen for the heat of Winter 2026.')
    expect(lookRowFor('men', 'category', 'cuban-collar-shirts', shop)?.eyebrow).toBe('Winter 2026')
    expect((await lastAudit('collections'))?.action).toBe('document.published')
  })

  it('refuses a look row piece that is not in the shop, a second row for a collection, and an empty piece list', async () => {
    const v = await versionOf('collections')
    const words = (await readDocument('collections')).value
    const row = words.lookRows[0]!
    const result = await save('manager', 'collections', { ...words, lookRows: [{ ...row, productSlugs: ['the-missing-shirt'] }, row] }, v, 'draft')
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.fieldErrors?.['lookRows.1.slug']).toBe('This collection already has a Shop the look section.')
    const missing = await save('manager', 'collections', { ...words, lookRows: [{ ...row, productSlugs: ['the-missing-shirt'] }] }, v, 'draft')
    if (missing.ok) throw new Error('saved a piece not in the shop')
    expect(missing.fieldErrors?.['lookRows.0.productSlugs.0']).toBe('This product is not in the shop. Choose a product from the list.')
    const none = await save('manager', 'collections', { ...words, lookRows: [{ ...row, productSlugs: [] }] }, v, 'draft')
    if (none.ok) throw new Error('saved a row without pieces')
    expect(none.fieldErrors?.['lookRows.0.productSlugs']).toBe('Choose at least one product.')
  })

  it('changes the empty-collection words the shop shows, and restores the starting words', async () => {
    const v = await versionOf('collections')
    const words = (await readDocument('collections')).value
    const empty = { ...words.empty!, categoryOneSide: { ...words.empty!.categoryOneSide, men: { before: 'We are still making', after: '.' } } }
    expect(await save('manager', 'collections', { ...words, empty }, v, 'publish')).toMatchObject({ ok: true })
    const shop = await getDocument('collections')
    const linen = { side: 'men' as const, kind: 'category' as const, name: 'Linen shirts' }
    expect(emptyCollection(linen, shop, MEN_ONLY).text).toBe('We are still making linen shirts.')

    const [first] = await db
      .select({ id: contentRevisions.id })
      .from(contentRevisions)
      .where(and(eq(contentRevisions.kind, 'document'), eq(contentRevisions.ref, 'collections'), eq(contentRevisions.version, 1)))
    const restored = await as('owner', () => restoreDocumentAction(null, form({ key: 'collections', version: v + 1, revision: first!.id })))
    expect(restored).toMatchObject({ ok: true })
    expect(await as('owner', () => publishDocumentAction(null, form({ key: 'collections', version: v + 2 })))).toMatchObject({ ok: true })
    expect(emptyCollection(linen, await getDocument('collections'), MEN_ONLY).text).toBe('There are currently no linen shirts available. Please check back soon, or explore our other collections.')
  })
})
