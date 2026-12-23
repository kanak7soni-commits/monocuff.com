import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { asBrowser, newBrowser, type Browser } from './setup'
import { discardDocumentDraftAction, publishDocumentAction, restoreDocumentAction, saveDocumentAction } from '@/app/actions/admin/site/documents'
import { removeStoryAction } from '@/app/actions/admin/site/stories'
import { emptyCollection, lookRowFor } from '@/content/collections'
import { stringsIn } from '@/lib/site/checks'
import type { CollectionsDocument, HomeDocument, HomeSection } from '@/lib/site/content'
import { resolveFacts, startingFacts } from '@/lib/site/facts'
import { homeWithDefaults } from '@/lib/site/home-defaults'
import { MEN_ONLY } from '@/lib/sides'
import { signInStaff } from '@/server/admin/auth'
import type { StaffRole } from '@/server/admin/permissions'
import { readDocument } from '@/server/admin/site/documents'
import { loadCollectionEditor, loadCollectionsOverview, loadHomeEditor } from '@/server/admin/site/home-editors'
import { factUsage, photographUsage, whereLinked, whereStoryChosen } from '@/server/admin/site/usage'
import { listProducts } from '@/server/catalog'
import { db } from '@/server/db/client'
import { categories, contentRevisions, journalStories, productPrices, products, rateLimitHits, siteDocuments, staff, staffActions } from '@/server/db/schema'
import { getDocument } from '@/server/site'
import { followStartingContent } from '@/server/site/follow'
import { homePicks } from '@/server/site/home'
import { shownProductSlugs, shownStories } from '@/server/site/shown'
import { startingDocument } from '@/server/site/starting-content'
import { store } from '@/theme/store'

/*
 * The home page and the collection words from the database (Site, Home page; Site, Collections),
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
  io: async () => {},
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
    expect(result.fieldErrors?.['headline.chalk']).toMatch(/^The underlined word must match a word/)
    const again = await save('manager', 'home.men', { ...start, look: ['the-chambray-shirt', 'the-missing-shirt'], journal: ['caring-for-cotton-and-linen', 'no-such-story'] }, v, 'publish')
    expect(again.ok).toBe(false)
    if (again.ok) return
    expect(again.fieldErrors).toMatchObject({ 'look.1': 'This product is not in the catalogue. Choose another product.', 'journal.1': 'This story is not in the journal. Choose another story.' })
    expect(await versionOf('home.men')).toBe(v)
  })

  it('keeps an unfinished draft of the page, and publishes it only once it is finished', async () => {
    const v = await versionOf('home.men')
    const start = startingDocument('home.men')
    const unfinished = { ...start, headline: { text: '', chalk: 'day' }, sections: [{ type: 'words', shown: true, heading: '', button: false, place: 'left', ground: 'page' }] }
    expect(await save('manager', 'home.men', unfinished, v, 'draft')).toMatchObject({ ok: true, message: 'Home page draft saved. Some details are still needed before it can be published.' })
    expect((await readDocument('home.men')).value).toEqual(unfinished)
    expect((await getDocument('home.men')).headline.text).toBe(start.headline.text)
    const refused = await as('manager', () => publishDocumentAction(null, form({ key: 'home.men', version: v + 1 })))
    expect(refused).toMatchObject({ ok: false, fieldErrors: { 'headline.text': 'Enter the headline.', 'sections.0.heading': 'Enter the heading.' } })
    expect(await as('manager', () => discardDocumentDraftAction(null, form({ key: 'home.men', version: v + 1 })))).toMatchObject({ ok: true })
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

/** Services as home.bands held it: a delivery and a returns row, with the size assistance words beside them. */
const earlierServices = (title: string) => {
  const { rows, assistance } = startingDocument('home.men').services!
  const [delivery, returns] = rows.map(({ name, text }) => ({ name, text }))
  return { title, sentence: assistance.text, whatsappLink: assistance.whatsappLink, delivery: delivery!, returns: returns! }
}

/** The words of Why choose us and Services. */
const BANDS = (() => {
  const { making, services } = startingDocument('home.men')
  return { making: making!, services: services! }
})()

/** The starting home page as stored before it held these parts. */
const homeWithout = (...parts: string[]) => Object.fromEntries(Object.entries(startingDocument('home.men')).filter(([part]) => !parts.includes(part)))

describe('Site, Home page: Why choose us and Services, once a document of their own (home.bands)', () => {
  // A live database from before the home page held them: the page without them, the bands beside it.
  const homeBefore = homeWithout('making', 'services')
  const changed = { making: { ...BANDS.making, title: 'Why shop with us' }, services: earlierServices('At your service') }

  async function storeAsBefore({ bandsDraft = null, homeDraft = null }: { bandsDraft?: unknown; homeDraft?: unknown } = {}) {
    await db.update(siteDocuments).set({ published: homeBefore, draft: homeDraft }).where(eq(siteDocuments.key, 'home.men'))
    await db.insert(siteDocuments).values({ key: 'home.bands', published: changed, draft: bandsDraft }).onConflictDoUpdate({ target: siteDocuments.key, set: { published: changed, draft: bandsDraft } })
  }

  const moveAcross = async () => {
    for (const statement of readFileSync('drizzle/0018_home_page.sql', 'utf8').split('--> statement-breakpoint')) await db.execute(sql.raw(statement))
  }
  const homeRow = async () => (await db.select().from(siteDocuments).where(eq(siteDocuments.key, 'home.men')))[0]!

  afterAll(async () => {
    await db.delete(siteDocuments).where(eq(siteDocuments.key, 'home.bands'))
    await db.update(siteDocuments).set({ published: startingDocument('home.men'), draft: null }).where(eq(siteDocuments.key, 'home.men'))
  })

  it('reads them from there until the home page is saved, on the shop and in the editor, and saving takes them over', async () => {
    await storeAsBefore()
    expect((await getDocument('home.men')).services?.title).toBe('At your service')
    const { document } = await loadHomeEditor('men')
    expect(document.value.making?.title).toBe('Why shop with us')
    expect(document.value.services).toEqual({ ...BANDS.services, title: 'At your service' })
    const v = await versionOf('home.men')
    expect(await save('manager', 'home.men', { ...document.value, services: { ...document.value.services!, title: 'Our promises' } }, v, 'publish')).toMatchObject({ ok: true })
    const row = await homeRow()
    expect(row.published).toMatchObject({ making: changed.making, services: { title: 'Our promises' } })
    expect((await getDocument('home.men')).services?.title).toBe('Our promises')
  })

  it('keeps them as they are now when a version from before is restored', async () => {
    await db.update(siteDocuments).set({ published: { ...startingDocument('home.men'), ...changed }, draft: null }).where(eq(siteDocuments.key, 'home.men'))
    const v = await versionOf('home.men')
    const [older] = await db.insert(contentRevisions).values({ kind: 'document', ref: 'home.men', version: 0, snapshot: { ...homeBefore, heroTitle: 'As it was.' }, state: 'published' }).returning({ id: contentRevisions.id })
    const restored = await as('manager', () => restoreDocumentAction(null, form({ key: 'home.men', version: v, revision: older!.id })))
    const { value } = await readDocument('home.men')
    const now = { making: changed.making, services: { ...BANDS.services, title: 'At your service' } }
    expect(value).toMatchObject({ heroTitle: 'As it was.', ...now })
    // The answer the editor goes on from holds them too.
    expect(restored).toMatchObject({ ok: true, value: now })
    await db.delete(contentRevisions).where(eq(contentRevisions.id, older!.id))
  })

  it('are moved across, published and drafts, by drizzle/0018_home_page.sql, which run twice changes nothing', async () => {
    const waiting = { ...changed, making: { ...BANDS.making, title: 'Waiting in a draft' } }
    await storeAsBefore({ bandsDraft: waiting })
    await moveAcross()
    const row = await homeRow()
    expect(row.published).toEqual({ ...homeBefore, ...changed })
    // The bands' draft becomes the page's, with the rest of the page as published.
    expect(row.draft).toEqual({ ...homeBefore, ...waiting })
    await moveAcross()
    expect(await homeRow()).toEqual(row)

    await storeAsBefore({ homeDraft: { ...homeBefore, heroTitle: 'Another caption.' } })
    await moveAcross()
    expect((await homeRow()).draft).toEqual({ ...homeBefore, heroTitle: 'Another caption.', ...changed })

    await storeAsBefore()
    await moveAcross()
    expect((await homeRow()).draft).toBeNull()
  })

  it('are in the preview of a draft moved across as in its editor, though the draft is as it was stored', async () => {
    await storeAsBefore({ homeDraft: { ...homeBefore, heroTitle: 'Another caption.' } })
    await moveAcross()
    const draft = (await homeRow()).draft as HomeDocument
    expect(draft.services?.rows).toBeUndefined()
    const { sections } = await homePicks('men', homeWithDefaults(draft), MEN_ONLY)
    expect(sections.find((s) => s.type === 'services')).toMatchObject({ title: 'At your service', rows: BANDS.services.rows.map(({ name }) => ({ name })) })
  })

  it('stay the owner’s where the owner had edited them: the next deployment leaves the home page as it is', async () => {
    const asLoaded = { version: 1, updatedBy: null, publishedBy: null }
    const [priya] = await db.select({ id: staff.id }).from(staff).where(eq(staff.email, EMAIL.owner))
    // Nobody had edited either: the page takes the starting words of the version being deployed.
    await storeAsBefore()
    await db.update(siteDocuments).set(asLoaded).where(inArray(siteDocuments.key, ['home.men', 'home.bands']))
    await moveAcross()
    await followStartingContent(db as unknown as Parameters<typeof followStartingContent>[0])
    expect((await homeRow()).published).toEqual(startingDocument('home.men'))

    // The owner had edited the earlier document only.
    await storeAsBefore()
    await db.update(siteDocuments).set(asLoaded).where(eq(siteDocuments.key, 'home.men'))
    await db.update(siteDocuments).set({ version: 2, updatedBy: priya!.id, publishedBy: priya!.id }).where(eq(siteDocuments.key, 'home.bands'))
    await moveAcross()
    await followStartingContent(db as unknown as Parameters<typeof followStartingContent>[0])
    expect(await homeRow()).toMatchObject({ published: { ...homeBefore, ...changed }, version: 1, updatedBy: priya!.id, publishedBy: priya!.id })
  })

  it('takes the photograph shown now where the page still has one of an earlier version, whose files are gone', async () => {
    const start = startingDocument('home.men')
    const cuff = { src: '/images/drawings/shirt-cuff.svg', position: '50% 86%' }
    const earlier = { ...start, intro: 'Our own words.', hero: { ...cuff, alt: 'A shirt cuff' }, phoneHero: cuff, heroTitle: 'A shirt cuff, closed with one button.' }
    const own = { src: '/images/editorial/fastening-a-shirt-cuff.jpg', alt: 'Hands fastening a cuff', position: '40% 50%' }
    await db.update(siteDocuments).set({ published: earlier, draft: { ...start, hero: own, phoneHero: cuff } }).where(eq(siteDocuments.key, 'home.men'))
    for (const run of [1, 2]) {
      await moveAcross()
      const row = await homeRow()
      expect(row.published, `run ${run}`).toEqual({ ...earlier, hero: start.hero, phoneHero: start.phoneHero, heroTitle: start.heroTitle })
      // Another photograph chosen for computers serves phones too.
      expect(row.draft).toEqual({ ...start, hero: own, phoneHero: { src: own.src, position: own.position } })
    }
  })

  it('states no usage from the row they left', async () => {
    await storeAsBefore({ bandsDraft: { ...changed, making: { ...BANDS.making, title: 'In {{telephone}}' } } })
    expect((await factUsage()).get('telephone')?.map((p) => p.officeHref) ?? []).not.toContain('/admin/site/home')
  })
})

describe('Site, Home page: every word of Why choose us and Services', () => {
  it('is saved, amounts in any of them, the amounts and days following the policies', async () => {
    const v = await versionOf('home.men')
    const services = {
      ...BANDS.services,
      title: 'Delivery from {{deliveryFee}}',
      rows: [
        { name: 'Returns', text: 'You can return a shirt within {{returnDays}} days.' },
        { name: 'Delivery for all', text: '{{freeDeliveryPromise}}.', href: '/help/delivery' },
      ],
      assistance: { shown: true, text: 'Not sure of your size? Ask us and we will help you choose.', whatsappLink: 'Write to us on WhatsApp' },
    }
    const making = { title: 'Shirts from ₹699', facts: [{ title: 'Cotton only', text: 'Every shirt is woven cotton.' }] }
    expect(await save('manager', 'home.men', { ...startingDocument('home.men'), making, services }, v, 'publish')).toMatchObject({ ok: true })
    const shop = await getDocument('home.men')
    expect(shop.services).toEqual({
      title: 'Delivery from ₹79',
      rows: [
        { name: 'Returns', text: 'You can return a shirt within 15 days.' },
        { name: 'Delivery for all', text: 'Free delivery on orders of ₹999 or more.', href: '/help/delivery' },
      ],
      assistance: services.assistance,
    })
    expect(shop.making).toStrictEqual(making)
    expect(await save('manager', 'home.men', startingDocument('home.men'), v + 1, 'publish')).toMatchObject({ ok: true })
    expect((await getDocument('home.men')).services).toStrictEqual(resolveFacts(BANDS.services, startingFacts))
  })

  it('opens in the editor with the starting words where a stored value has none', async () => {
    const { returns, ...firstServices } = earlierServices(BANDS.services.title)
    await db.update(siteDocuments).set({ published: { ...homeWithout('making'), services: firstServices } }).where(eq(siteDocuments.key, 'home.men'))
    const { document } = await loadHomeEditor('men')
    expect(document.value.making).toStrictEqual(BANDS.making)
    // The facts stay facts, so saving it keeps the days following the policies.
    expect(document.value.services).toEqual(BANDS.services)
    expect(returns.text).toContain('{{returnsAndExchanges}}')
    // The shop has no stored words for them: HomeView shows the starting words in their place.
    expect((await getDocument('home.men')).making).toBeUndefined()
    await db.update(siteDocuments).set({ published: startingDocument('home.men') }).where(eq(siteDocuments.key, 'home.men'))
  })
})

describe('Site, Home page: its sections', () => {
  const picks = async () => homePicks('men', await getDocument('home.men'), MEN_ONLY)
  const words = { type: 'words' as const, shown: true, heading: 'Diwali at Stitchford', text: 'New linen for the festive season.', button: true, place: 'left' as const, ground: 'dark' as const }
  const row = { type: 'items' as const, shown: true, heading: 'For the festive season', text: undefined, from: 'picked' as const, products: ['the-linen-shirt', 'the-oxford-shirt', 'the-chambray-shirt'], count: 3 as const }

  async function publishSections(sections: HomeSection[]) {
    const saved = await save('manager', 'home.men', { ...startingDocument('home.men'), sections }, await versionOf('home.men'), 'publish')
    expect(saved).toMatchObject({ ok: true })
  }

  afterAll(async () => {
    await db.update(siteDocuments).set({ published: startingDocument('home.men'), draft: null }).where(eq(siteDocuments.key, 'home.men'))
  })

  it('show in the shop’s own order until they are changed, then in the owner’s, the hidden ones left out', async () => {
    expect((await picks()).sections.map((s) => s.type)).toEqual(['categories', 'fabric', 'making', 'services', 'journal'])
    await publishSections([
      { type: 'journal', shown: true },
      { type: 'fabric', shown: false },
      { type: 'categories', shown: true },
      { type: 'making', shown: true },
      { type: 'services', shown: false },
    ])
    expect((await picks()).sections.map((s) => s.type)).toEqual(['journal', 'categories', 'making'])
  })

  it('may be unfinished while they are hidden: the rest is published, the shop draws none of them, and they are asked for once they are shown', async () => {
    const start = startingDocument('home.men')
    const added = [
      { ...words, shown: false, heading: '', text: 'Our festive hours are {{hoours}}.', primary: { label: 'Shop now', href: '' }, photo: { src: '', alt: '' } },
      { ...row, shown: false, heading: '', products: [] },
    ]
    const own = ['categories', 'making', 'journal'].map((type) => ({ type, shown: false }))
    const page = {
      ...start,
      headline: { text: 'Shirts for the festive season', chalk: 'festive' },
      sections: [...added, ...own],
      categoryFeature: { slug: '', show: 'photo', photo: { src: '', alt: '' } },
      making: { title: '', facts: [{ title: '', text: '' }], beside: 'photo' },
      journal: ['no-such-story'],
    }
    const v = await versionOf('home.men')
    expect(await save('manager', 'home.men', page, v, 'publish')).toMatchObject({ ok: true })
    expect((await getDocument('home.men')).headline.text).toBe('Shirts for the festive season')
    expect((await picks()).sections.map((s) => s.type)).toEqual(['fabric', 'services'])
    // The editor opens with them as they were written, and the lists of what is used where still read the page.
    const { value } = (await loadHomeEditor('men')).document
    expect(value.sections?.slice(0, page.sections.length)).toEqual(page.sections)
    expect(value.making).toEqual(page.making)
    expect((await photographUsage()).get(start.hero.src)?.map((place) => place.label)).toContain('Home page')
    const shown = await save('manager', 'home.men', { ...page, sections: page.sections.map((section) => ({ ...section, shown: true })) }, v + 1, 'publish')
    expect(shown).toMatchObject({
      ok: false,
      fieldErrors: { 'sections.0.heading': 'Enter the heading.', 'sections.1.products': 'Choose 3 to 6 products.', 'categoryFeature.photo.src': 'Choose a photograph.', 'making.title': 'Enter the title.' },
    })
    expect(await versionOf('home.men')).toBe(v + 1)
  })

  it('leave out a link to somewhere not shown, and draw the rest of the words', async () => {
    await publishSections([{ ...words, primary: { label: 'Shop the Linen Shirt', href: '/products/the-linen-shirt' }, secondary: { label: 'Size guide', href: '/help/size-guide' } }])
    await db.update(products).set({ status: 'archived' }).where(eq(products.slug, 'the-linen-shirt'))
    const [band] = (await picks()).sections
    expect(band).toMatchObject({ type: 'words', heading: 'Diwali at Stitchford', primary: null, secondary: { href: '/help/size-guide' }, credit: null })
    await db.update(products).set({ status: 'active' }).where(eq(products.slug, 'the-linen-shirt'))
    expect((await picks()).sections[0]).toMatchObject({ primary: { label: 'Shop the Linen Shirt' } })
  })

  it('leave out a link to a fabric that left the shop with a hidden category', async () => {
    const jersey = { label: 'Cotton jersey', href: '/fabrics/cotton-jersey' }
    await publishSections([{ ...words, primary: jersey, secondary: { label: 'Our linen', href: '/fabrics/cotton-linen' } }])
    // T-shirts are hidden until the owner shows them, and jersey is only theirs.
    expect((await picks()).sections[0]).toMatchObject({ primary: null, secondary: { href: '/fabrics/cotton-linen' } })
    expect((await homePicks('men', { ...(await getDocument('home.men')), primary: jersey }, MEN_ONLY)).primary).toMatchObject({ label: 'Shop new arrivals', standIn: true })
    await db.update(categories).set({ hidden: false }).where(eq(categories.slug, 't-shirts'))
    expect((await picks()).sections[0]).toMatchObject({ primary: jersey })
    await db.update(categories).set({ hidden: true }).where(eq(categories.slug, 't-shirts'))
  })

  it('say nothing of WhatsApp while the shop does not offer it, and lose nothing else: no empty button or heading', async () => {
    const chat = { label: 'Chat with us', href: '{{whatsappHref}}' }
    await save(
      'manager',
      'home.men',
      {
        ...startingDocument('home.men'),
        headline: { text: 'Order on WhatsApp', chalk: '' },
        primary: chat,
        secondary: { label: 'Message us on WhatsApp', href: '/help/contact' },
        making: { ...BANDS.making, title: 'Why order on WhatsApp' },
        services: { ...BANDS.services, title: 'Help on WhatsApp' },
        sections: [
          { ...words, heading: 'Order on WhatsApp' },
          { ...words, primary: chat, secondary: { label: 'Size guide', href: '/help/size-guide' } },
          { ...row, text: 'Ask us on WhatsApp.' },
          { type: 'making', shown: true },
          { type: 'services', shown: true },
        ],
      },
      await versionOf('home.men'),
      'publish',
    )
    expect(await picks()).toMatchObject({ primary: { label: 'Chat with us' }, secondary: { href: '/help/contact' } })
    expect((await picks()).sections.map((s) => s.type)).toEqual(['words', 'words', 'items', 'making', 'services', 'categories', 'fabric', 'journal'])
    const [contact] = await db.select({ published: siteDocuments.published }).from(siteDocuments).where(eq(siteDocuments.key, 'settings.contact'))
    await db.update(siteDocuments).set({ published: { ...(contact!.published as object), whatsapp: { on: false, phone: '' } } }).where(eq(siteDocuments.key, 'settings.contact'))
    try {
      const shown = await picks()
      expect(stringsIn([await getDocument('home.men'), shown]).filter(({ text }) => /whatsapp|wa\.me/i.test(text))).toEqual([])
      expect(shown).toMatchObject({ primary: { label: 'Shop new arrivals', standIn: true }, secondary: null })
      expect(shown.sections.slice(0, 4)).toMatchObject([
        { type: 'words', heading: words.heading, primary: null, secondary: { href: '/help/size-guide' } },
        { type: 'items', heading: row.heading, text: '', products: row.products.map((slug) => ({ slug })) },
        { type: 'making', title: `Why choose ${store.name}` },
        { type: 'services', title: BANDS.services.title },
      ])
    } finally {
      await db.update(siteDocuments).set({ published: contact!.published }).where(eq(siteDocuments.key, 'settings.contact'))
    }
  })

  it('leave Services out once it has no service and no size assistance to show', async () => {
    const page = await getDocument('home.men')
    const types = async (services: object) => (await homePicks('men', { ...page, sections: [{ type: 'services', shown: true }], services: { ...BANDS.services, rows: [], ...services } }, MEN_ONLY)).sections.map((s) => s.type)
    expect(await types({ assistance: { ...BANDS.services.assistance, shown: true } })).toContain('services')
    expect(await types({ assistance: { ...BANDS.services.assistance, shown: false } })).not.toContain('services')
  })

  it('show the chosen items in order, those no longer on the shop left out, and no row once none is left', async () => {
    await publishSections([row])
    const slugs = async () => (await picks()).sections.flatMap((s) => (s.type === 'items' ? s.products.map((p) => p.slug) : []))
    expect(await slugs()).toEqual(row.products)
    await db.update(products).set({ status: 'archived' }).where(eq(products.slug, 'the-oxford-shirt'))
    expect(await slugs()).toEqual(['the-linen-shirt', 'the-chambray-shirt'])
    await db.update(products).set({ status: 'archived' }).where(inArray(products.slug, row.products))
    expect((await picks()).sections.some((s) => s.type === 'items')).toBe(false)
    await db.update(products).set({ status: 'active' })
  })

  it('show a category’s newest items, and none while it is hidden; the category cannot be removed meanwhile', async () => {
    await publishSections([{ ...row, from: 'category', products: [], category: 'linen-shirts' }])
    const [items] = (await picks()).sections
    expect(items?.type === 'items' && items.products.map((p) => p.slug).sort()).toEqual(['the-band-collar-linen', 'the-linen-shirt'])
    await db.update(categories).set({ hidden: true }).where(eq(categories.slug, 'linen-shirts'))
    expect((await picks()).sections.some((s) => s.type === 'items')).toBe(false)
    await db.update(categories).set({ hidden: false }).where(eq(categories.slug, 'linen-shirts'))
    expect((await whereLinked('/men/linen-shirts')).map((p) => p.officeHref)).toContain('/admin/site/home')
    expect((await whereLinked('/men/formal-shirts')).map((p) => p.officeHref)).not.toContain('/admin/site/home')
  })

  it('refuse a category or an item that does not exist, by its field', async () => {
    const refused = await save('manager', 'home.men', { ...startingDocument('home.men'), sections: [{ ...row, products: ['the-linen-shirt', 'the-oxford-shirt', 'no-such-shirt'] }, { ...row, from: 'category', products: [], category: 'kurtas' }] }, await versionOf('home.men'), 'publish')
    expect(refused.ok).toBe(false)
    if (refused.ok) return
    expect(Object.keys(refused.fieldErrors ?? {}).sort()).toEqual(['sections.0.products.2', 'sections.1.category'])
  })
})

describe('Site, Home page: New in, Shop by category and the first screen', () => {
  const publish = async (change: object) => expect(await save('manager', 'home.men', { ...startingDocument('home.men'), ...change }, await versionOf('home.men'), 'publish')).toMatchObject({ ok: true })
  const picks = async () => homePicks('men', await getDocument('home.men'), MEN_ONLY)
  const newIn = async () => (await picks()).newIn.map((p) => p.slug)

  afterAll(async () => {
    await db.update(products).set({ status: 'active' })
    await db.update(siteDocuments).set({ published: startingDocument('home.men'), draft: null }).where(eq(siteDocuments.key, 'home.men'))
  })

  it('show the newest first, by the day each was first offered, and those of one day in the catalogue’s order', async () => {
    await publish({})
    const start = await newIn()
    expect(start).toHaveLength(3)
    // A product new to the shop leads, whatever its place in the catalogue; one offered long ago does not, whenever it was entered.
    const [late] = await db.select({ id: products.id, slug: products.slug, isNew: products.isNew }).from(products).where(eq(products.slug, 'the-pinstripe-shirt'))
    const prices = await db.select().from(productPrices).where(eq(productPrices.productId, late!.id))
    await db.update(products).set({ isNew: true }).where(eq(products.id, late!.id))
    await db.update(productPrices).set({ startsAt: new Date() }).where(eq(productPrices.productId, late!.id))
    try {
      expect(await newIn()).toEqual([late!.slug, ...start.slice(0, 2)])
      expect((await listProducts({ side: 'men', isNew: true, limit: 1 })).map((p) => p.slug)).toEqual([late!.slug])
      await db.update(productPrices).set({ startsAt: new Date('2020-01-01') }).where(eq(productPrices.productId, late!.id))
      await db.update(products).set({ createdAt: new Date() }).where(eq(products.id, late!.id))
      expect((await newIn()).at(0)).not.toBe(late!.slug)
    } finally {
      await db.update(products).set({ isNew: late!.isNew }).where(eq(products.id, late!.id))
      for (const price of prices) await db.update(productPrices).set({ startsAt: price.startsAt }).where(eq(productPrices.id, price.id))
    }
  })

  it('show the owner’s products first, in order, the newest filling the places left', async () => {
    const start = await newIn()
    const chosen = ['the-oxford-shirt', 'the-chambray-shirt']
    await publish({ newIn: { shown: true, picks: chosen, count: 3 } })
    expect(await newIn()).toEqual([...chosen, start[0]])
    await db.update(products).set({ status: 'archived' }).where(eq(products.slug, 'the-oxford-shirt'))
    expect(await newIn()).toEqual(['the-chambray-shirt', start[0], start[1]])
    await db.update(products).set({ status: 'active' })
    await publish({ newIn: { shown: false, picks: chosen } })
    expect(await newIn()).toEqual([])
    // Six fit across the page: every new product after the chosen ones, and no more than there are.
    await publish({ newIn: { shown: true, picks: chosen, count: 6 } })
    expect(await newIn()).toEqual([...chosen, ...start])
    const refused = await save('manager', 'home.men', { ...startingDocument('home.men'), newIn: { shown: true, picks: ['no-such-shirt'] } }, await versionOf('home.men'), 'publish')
    expect(refused).toMatchObject({ ok: false, fieldErrors: { 'newIn.picks.0': 'This product is not in the catalogue. Choose another product.' } })
  })

  it('put a photograph with its caption and link beside the categories, or nothing, and count the photograph as in use', async () => {
    const photo = { src: '/images/editorial/folded-shirts-on-shelves.jpg', alt: 'Folded shirts on wooden shelves' }
    await publish({ categoryFeature: { show: 'photo', photo, caption: 'On the shelf.', link: { label: 'Shop the Linen Shirt', href: '/products/the-linen-shirt' } }, categoryList: { counts: false, leftOut: ['linen-shirts'] } })
    expect((await picks()).feature).toMatchObject({ photo, caption: 'On the shelf.', link: { href: '/products/the-linen-shirt' } })
    expect((await photographUsage()).get(photo.src)?.map((p) => p.officeHref)).toContain('/admin/site/home')
    expect((await getDocument('home.men')).categoryList).toEqual({ counts: false, leftOut: ['linen-shirts'] })
    await db.update(products).set({ status: 'archived' }).where(eq(products.slug, 'the-linen-shirt'))
    expect((await picks()).feature).toMatchObject({ photo, link: null })
    await db.update(products).set({ status: 'active' })
    await publish({ categoryFeature: { show: 'none' } })
    expect((await picks()).feature).toBeNull()
  })

  it('close up on the photograph and the headline, and keep a service whose page is not shown, without its link', async () => {
    const start = startingDocument('home.men')
    const services = { ...start.services!, rows: [{ name: 'Story', text: 'How it is made.', href: '/journal/not-a-story' }] }
    await publish({ label: '', heroTitle: '', headline: { text: start.headline.text, chalk: '' }, intro: '', primary: undefined, secondary: undefined })
    const page = await getDocument('home.men')
    expect(page).toMatchObject({ label: '', heroTitle: '', intro: '' })
    expect(await picks()).toMatchObject({ primary: null, secondary: null, intro: '' })
    const shown = await homePicks('men', { ...page, services }, MEN_ONLY)
    expect(shown.sections.find((s) => s.type === 'services')).toMatchObject({ rows: [{ name: 'Story', href: undefined }] })
  })

  it('show as many stories as the owner chose', async () => {
    await publish({ journalCount: 2 })
    const { journal } = await picks()
    expect([journal.lead, ...journal.rows].filter(Boolean)).toHaveLength(2)
  })
})

describe('the second home page, kept but not in use', () => {
  it('is no place where anything is used: no photograph, link, story or fact of it holds anything back', async () => {
    const dormant = { ...startingDocument('home.women'), hero: { src: '/images/editorial/folded-shirts-on-shelves.jpg', alt: 'Folded shirts on wooden shelves' }, journal: ['how-a-shirt-should-fit'], secondary: { label: 'Telephone {{telephone}}', href: '/men/denim-shirts' } }
    await db.update(siteDocuments).set({ published: dormant }).where(eq(siteDocuments.key, 'home.women'))
    const labels = [...(await photographUsage()).values(), ...(await factUsage()).values(), await whereLinked('/men/denim-shirts'), await whereStoryChosen('how-a-shirt-should-fit')].flat().map((p) => p.label)
    expect(labels).toContain('Home page')
    expect(labels.filter((l) => /not in use|Second/.test(l))).toEqual([])
    await db.update(siteDocuments).set({ published: startingDocument('home.women') }).where(eq(siteDocuments.key, 'home.women'))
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
    expect(lookRowFor('men', 'cuban-collar-shirts', shop)?.eyebrow).toBe('Winter 2026')
    expect((await lastAudit('collections'))?.action).toBe('document.published')
  })

  it('refuses a look row piece that is not in the shop, a second row for a collection, and an empty piece list', async () => {
    const v = await versionOf('collections')
    const words = (await readDocument('collections')).value
    const row = words.lookRows[0]!
    const result = await save('manager', 'collections', { ...words, lookRows: [{ ...row, productSlugs: ['the-missing-shirt'] }, row] }, v, 'publish')
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.fieldErrors?.['lookRows.1.slug']).toBe('This collection already has a Shop the look section.')
    const missing = await save('manager', 'collections', { ...words, lookRows: [{ ...row, productSlugs: ['the-missing-shirt'] }] }, v, 'publish')
    if (missing.ok) throw new Error('saved a piece not in the shop')
    expect(missing.fieldErrors?.['lookRows.0.productSlugs.0']).toBe('This product is not in the catalogue. Choose another product.')
    const none = await save('manager', 'collections', { ...words, lookRows: [{ ...row, productSlugs: [] }] }, v, 'publish')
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
