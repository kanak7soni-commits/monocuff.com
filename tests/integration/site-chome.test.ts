import { execFileSync } from 'node:child_process'
import { and, desc, eq, inArray } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { asBrowser, newBrowser, type Browser } from './setup'
import { discardDocumentDraftAction, publishDocumentAction, restoreDocumentAction, saveDocumentAction } from '@/app/actions/admin/site/documents'
import { removeStoryAction } from '@/app/actions/admin/site/stories'
import { emptyCollection, lookRowFor } from '@/content/collections'
import type { CollectionsDocument, HomeBandsDocument, HomeDocument } from '@/lib/site/content'
import { resolveFacts, startingFacts } from '@/lib/site/facts'
import { scopeOf } from '@/lib/sides'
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

const PASSWORD = 'monocuff-office-2026'
const EMAIL: Record<StaffRole, string> = { owner: 'priya@monocuff.com', manager: 'arjun@monocuff.com', assistant: 'neha@monocuff.com' }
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

describe('Site, Home pages: a home page through the actions', () => {
  it('refuses an assistant; keeps a manager’s change as a draft off the shop; publishes it; audits and expires the page', async () => {
    const start = startingDocument('home.women')
    const changed: HomeDocument = { ...start, headline: { text: 'Coats for the cold and for travel', chalk: 'cold' }, intro: 'Our {{season}} coats, made in Portugal.' }
    const v = await versionOf('home.women')

    const refused = await save('assistant', 'home.women', changed, v, 'draft')
    expect(refused).toMatchObject({ ok: false, message: 'Only managers and owners can do this.' })

    const draft = await save('manager', 'home.women', changed, v, 'draft')
    expect(draft).toMatchObject({ ok: true, version: v + 1 })
    expect(draft.message).toMatch(/draft saved/)
    expect(tagsExpired()).toEqual([])
    expect((await getDocument('home.women')).headline.text).toBe('Coats for winter and travel')
    expect((await lastAudit('home.women'))?.action).toBe('document.draft_saved')

    const published = await as('manager', () => publishDocumentAction(null, form({ key: 'home.women', version: v + 1 })))
    expect(published).toMatchObject({ ok: true, version: v + 2 })
    expect(tagsExpired()).toContain('site:doc:home.women')
    const shop = await getDocument('home.women')
    expect(shop.headline).toEqual({ text: 'Coats for the cold and for travel', chalk: 'cold' })
    // Facts are filled in on the shop.
    expect(shop.intro).toBe('Our Winter 2026 coats, made in Portugal.')
    expect((await lastAudit('home.women'))?.action).toBe('document.published')
  })

  it('refuses a second save over a newer version, naming who saved', async () => {
    const v = await versionOf('home.men')
    const value = startingDocument('home.men')
    expect(await save('owner', 'home.men', { ...value, heroTitle: 'The Reading Coat, in loden.' }, v, 'draft')).toMatchObject({ ok: true })
    const late = await save('manager', 'home.men', { ...value, heroTitle: 'The Reading Coat.' }, v, 'draft')
    expect(late).toMatchObject({ ok: false, conflict: true })
    expect(late.message).toMatch(/^Priya Nair saved this at .+\. Open the latest version to see their changes\.$/)
  })

  it('discards a draft, leaving the shop as it was and the draft in the history', async () => {
    const v = await versionOf('home.men')
    const discarded = await as('manager', () => discardDocumentDraftAction(null, form({ key: 'home.men', version: v })))
    expect(discarded).toMatchObject({ ok: true })
    const after = await readDocument('home.men')
    expect(after.info.hasDraft).toBe(false)
    expect(after.value.heroTitle).toBe('The Reading Coat in loden wool.')
    const kept = await db.select({ state: contentRevisions.state }).from(contentRevisions).where(and(eq(contentRevisions.kind, 'document'), eq(contentRevisions.ref, 'home.men')))
    expect(kept.map((r) => r.state)).toContain('draft')
  })

  it('restores an older version as the draft, to check and publish', async () => {
    const [first] = await db
      .select({ id: contentRevisions.id })
      .from(contentRevisions)
      .where(and(eq(contentRevisions.kind, 'document'), eq(contentRevisions.ref, 'home.women'), eq(contentRevisions.version, 1)))
    const v = await versionOf('home.women')
    const restored = await as('manager', () => restoreDocumentAction(null, form({ key: 'home.women', version: v, revision: first!.id })))
    expect(restored).toMatchObject({ ok: true, version: v + 1 })
    expect(restored.message).toMatch(/restored as the draft/)
    const document = await readDocument('home.women')
    expect(document.info.hasDraft).toBe(true)
    expect((document.value as HomeDocument).headline.text).toBe('Coats for winter and travel')
    // Still the published change on the shop until it is published.
    expect((await getDocument('home.women')).headline.text).toBe('Coats for the cold and for travel')
    expect(await as('owner', () => publishDocumentAction(null, form({ key: 'home.women', version: v + 1 })))).toMatchObject({ ok: true })
    expect((await getDocument('home.women')).headline.text).toBe('Coats for winter and travel')
  })

  it('refuses a product or a story that does not exist, and a chalk word not in the headline, each by its field', async () => {
    const v = await versionOf('home.women')
    const start = startingDocument('home.women')
    const result = await save('manager', 'home.women', { ...start, gifts: ['the-driving-gloves', 'the-tweed-cape'], journal: ['wool-that-lasts', 'no-such-story'], headline: { text: 'Coats for winter', chalk: 'travel' } }, v, 'publish')
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.fieldErrors?.['headline.chalk']).toMatch(/headline’s words/)
    const again = await save('manager', 'home.women', { ...start, gifts: ['the-driving-gloves', 'the-tweed-cape'], journal: ['wool-that-lasts', 'no-such-story'] }, v, 'publish')
    expect(again.ok).toBe(false)
    if (again.ok) return
    expect(again.fieldErrors).toMatchObject({ 'gifts.1': 'That product is not in the shop. Pick a product from the list.', 'journal.1': 'That story is not on the journal. Choose one of the stories listed.' })
    expect(await versionOf('home.women')).toBe(v)
  })

  it('keeps a story the band offers from being removed from the journal, saying where it is chosen', async () => {
    const v = await versionOf('home.men')
    expect(await save('manager', 'home.men', { ...startingDocument('home.men'), journal: ['what-happens-at-a-fitting'] }, v, 'publish')).toMatchObject({ ok: true })
    const [story] = await db.select({ id: journalStories.id, version: journalStories.version }).from(journalStories).where(eq(journalStories.slug, 'what-happens-at-a-fitting'))
    const removed = await as('manager', () => removeStoryAction(null, form({ id: story!.id, version: story!.version })))
    expect(removed.ok).toBe(false)
    expect(removed.message).toMatch(/Men’s home page/)
    expect(await save('manager', 'home.men', startingDocument('home.men'), v + 1, 'publish')).toMatchObject({ ok: true })
  })
})

describe('Site, Home pages: the bands both pages share', () => {
  it('saves the gifting band’s first line and turns the band off and on, through a draft', async () => {
    const v = await versionOf('home.bands')
    const bands = startingDocument('home.bands')
    const off: HomeBandsDocument = { ...bands, gifting: { ...bands.gifting, on: false, line: 'Order by {{season}} for delivery before the festival.' } }
    expect(await save('manager', 'home.bands', off, v, 'publish')).toMatchObject({ ok: true })
    expect(tagsExpired()).toContain('site:doc:home.bands')
    const shop = await getDocument('home.bands')
    expect(shop.gifting).toMatchObject({ on: false, line: 'Order by Winter 2026 for delivery before the festival.' })
    expect(await save('manager', 'home.bands', bands, v + 1, 'publish')).toMatchObject({ ok: true })
    expect((await getDocument('home.bands')).gifting.on).toBe(true)
  })

  it('gives the editor the gifting line and switch even for a value stored before they were editable', async () => {
    const bands = startingDocument('home.bands')
    const { on, line, ...older } = bands.gifting
    void on
    void line
    await db.update(siteDocuments).set({ published: { ...bands, gifting: older } }).where(eq(siteDocuments.key, 'home.bands'))
    const { document } = await loadBandsEditor()
    expect(document.value.gifting).toMatchObject({ on: true, line: 'Order by Tuesday 3 November for delivery before Diwali.' })
    // The shop reads the stored value as it is: no line, the band on.
    expect((await getDocument('home.bands')).gifting.line).toBeUndefined()
    await db.update(siteDocuments).set({ published: bands }).where(eq(siteDocuments.key, 'home.bands'))
  })

  it('saves every word of Our services, its days following the policies, and refuses an amount in its sentence', async () => {
    const v = await versionOf('home.bands')
    const bands = startingDocument('home.bands')
    const services = {
      ...bands.services!,
      sentence: 'Delivery and returns cost you nothing across India, and sleeve and hem alterations are complimentary within {{alterationDays}} days.',
      whatsappLink: 'Write to a client advisor on WhatsApp',
      repairs: { name: 'Repairs for life', text: 'We mend what we make, for as long as it lasts.' },
    }
    const amount = await save('manager', 'home.bands', { ...bands, services: { ...services, sentence: 'Alterations from ₹500, delivered free.' } }, v, 'publish')
    expect(amount).toMatchObject({ ok: false })
    if (!amount.ok) expect(amount.fieldErrors?.['services.sentence']).toMatch(/house typeface/)

    expect(await save('manager', 'home.bands', { ...bands, services }, v, 'publish')).toMatchObject({ ok: true })
    expect(tagsExpired()).toContain('site:doc:home.bands')
    expect((await getDocument('home.bands')).services).toMatchObject({
      sentence: 'Delivery and returns cost you nothing across India, and sleeve and hem alterations are complimentary within 30 days.',
      whatsappLink: 'Write to a client advisor on WhatsApp',
      repairs: { name: 'Repairs for life', text: 'We mend what we make, for as long as it lasts.' },
      delivery: { text: 'Complimentary across India. Free returns within 30 days, with doorstep pickup.' },
    })
    expect(await save('manager', 'home.bands', bands, v + 1, 'publish')).toMatchObject({ ok: true })
    expect((await getDocument('home.bands')).services).toStrictEqual(resolveFacts(bands.services, startingFacts))
  })

  it('gives the editor Our services’ starting words for a value stored before they were editable, and the shop reads it as stored', async () => {
    const bands = startingDocument('home.bands')
    const { services, ...older } = bands
    await db.update(siteDocuments).set({ published: older }).where(eq(siteDocuments.key, 'home.bands'))
    const { document } = await loadBandsEditor()
    // The facts stay facts, so saving it keeps the days following the policies.
    expect(document.value.services).toStrictEqual(services)
    expect(document.value.services?.delivery.text).toContain('{{returnDays}}')
    // The shop has no stored words: HomeView shows the starting words in their place.
    expect((await getDocument('home.bands')).services).toBeUndefined()
    await db.update(siteDocuments).set({ published: bands }).where(eq(siteDocuments.key, 'home.bands'))
  })
})

describe('the shop’s read of a home page: picks shown, and stand-ins for those that are not (spec/SIDES.md §5.4)', () => {
  const both = scopeOf({ women: true, men: true })

  it('shows the starting picks as the boards do', async () => {
    const picks = await homePicks('women', await getDocument('home.women'), both)
    expect(picks.look).toEqual(['the-ink-coat', 'the-roll-neck'])
    expect(picks.gifts).toEqual(['the-driving-gloves', 'the-merino-crew'])
    expect(picks.feature).toEqual({ slug: 'the-ecru-trench', position: '50% 70%', standIn: false })
    expect(picks.primary).toEqual({ label: 'Shop women’s coats', href: '/women/coats-jackets', standIn: false })
    expect(picks.secondary).toEqual({ label: 'How a coat is finished', href: '/journal/making-the-reading-coat' })
    expect(picks.intro).toContain('double-faced wool and loden')
    expect([picks.journal.lead?.slug, ...picks.journal.rows.map((s) => s.slug)]).toEqual(['packing-for-a-winter-city-break', 'making-the-reading-coat', 'wool-that-lasts', 'what-happens-at-a-fitting'])
  })

  it('replaces each pick no longer shown with its stand-in', async () => {
    await db.update(products).set({ status: 'archived' }).where(inArray(products.slug, ['the-merino-crew', 'the-ecru-trench', 'the-ink-coat']))
    await db.update(journalStories).set({ status: 'draft' }).where(eq(journalStories.slug, 'making-the-reading-coat'))
    expect(await shownProductSlugs()).not.toContain('the-ink-coat')
    expect((await shownStories()).map((s) => s.slug)).not.toContain('making-the-reading-coat')

    const home = { ...(await getDocument('home.women')), primary: { label: 'Shop the Ink Coat', href: '/products/the-ink-coat' }, journal: ['making-the-reading-coat', 'wool-that-lasts'] }
    const picks = await homePicks('women', home, both)
    // The look leaves out the archived piece; the gifts fill up from the list; the button stands in.
    expect(picks.look).toEqual(['the-roll-neck'])
    expect(picks.gifts).toEqual(['the-driving-gloves', 'the-roll-neck'])
    expect(picks.primary).toEqual({ label: 'Shop new in', href: '/women/new-in', standIn: true })
    // The second link's story is off the journal: the button stands alone.
    expect(picks.secondary).toBeNull()
    // The newest piece shown in the first category with items, cropped at the centre.
    expect(picks.feature?.standIn).toBe(true)
    expect(picks.feature?.position).toBeUndefined()
    expect(['the-field-trench', 'the-check-overcoat', 'the-swing-trench']).toContain(picks.feature?.slug)
    // A chosen story taken off is skipped; the next one leads and the band is topped up.
    expect([picks.journal.lead?.slug, ...picks.journal.rows.map((s) => s.slug)]).toEqual(['wool-that-lasts', 'packing-for-a-winter-city-break', 'what-happens-at-a-fitting', 'why-we-cut-one-layer-at-a-time'])

    // The office marks what is not shown.
    const editor = await loadHomeEditor('women')
    expect(editor.shownProducts).not.toContain('the-merino-crew')
    expect(editor.stories.map((s) => s.slug)).not.toContain('making-the-reading-coat')

    await db.update(products).set({ status: 'active' })
    await db.update(journalStories).set({ status: 'published' })
  })

  it('takes the newest piece shown in the first category with one, and leaves the photograph out when no piece at all is shown', async () => {
    try {
      // Every men's piece taken off: the gloves (for women and men) are the newest piece in the first
      // category that still holds one, Accessories, so they stand in beside the index.
      await db.update(products).set({ status: 'archived' }).where(eq(products.side, 'men'))
      const some = await homePicks('men', await getDocument('home.men'), both)
      expect(some.look).toEqual([])
      expect(some.feature).toEqual({ slug: 'the-driving-gloves', standIn: true })
      expect(some.gifts).toEqual(['the-driving-gloves'])

      // Nothing at all for men: the index takes the full width and the band shows the gift card alone.
      await db.update(products).set({ status: 'archived' }).where(inArray(products.side, ['men', 'unisex']))
      const none = await homePicks('men', await getDocument('home.men'), both)
      expect(none.feature).toBeNull()
      expect(none.gifts).toEqual([])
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
      introductions: { ...words.introductions, 'women/knitwear': 'Merino and cashmere, knitted in Italy for {{season}}.' },
      lookRows: [...words.lookRows, { side: 'men', slug: 'knitwear', eyebrow: '{{season}}', title: 'Knits for the hills', caption: 'The Moss Crew.', productSlugs: ['the-moss-crew'], image: { src: '/images/editorial/atelier-tools.jpg', alt: 'Hands pinning a paper pattern to black fabric beside tailor’s shears' } }],
    }
    expect(await save('assistant', 'collections', changed, v, 'draft')).toMatchObject({ ok: false })
    expect(await save('manager', 'collections', changed, v, 'draft')).toMatchObject({ ok: true })
    const overview = await loadCollectionsOverview()
    expect(overview.waiting.sort()).toEqual(['men/knitwear', 'women/knitwear'])
    expect((await getDocument('collections')).introductions['women/knitwear']).toBeUndefined()

    const editor = await loadCollectionEditor('men', 'knitwear')
    expect(editor?.waiting.map((w) => w.label)).toEqual(['Knitwear (Women)'])
    expect(await loadCollectionEditor('men', 'no-such-collection')).toBeNull()

    expect(await as('manager', () => publishDocumentAction(null, form({ key: 'collections', version: v + 1 })))).toMatchObject({ ok: true })
    expect(tagsExpired()).toContain('site:doc:collections')
    const shop = await getDocument('collections')
    expect(shop.introductions['women/knitwear']).toBe('Merino and cashmere, knitted in Italy for Winter 2026.')
    expect(lookRowFor('men', 'category', 'knitwear', shop)?.eyebrow).toBe('Winter 2026')
    expect((await lastAudit('collections'))?.action).toBe('document.published')
  })

  it('refuses a look row piece that is not in the shop, a second row for a collection, and an empty piece list', async () => {
    const v = await versionOf('collections')
    const words = (await readDocument('collections')).value
    const row = words.lookRows[0]!
    const result = await save('manager', 'collections', { ...words, lookRows: [{ ...row, productSlugs: ['the-tweed-cape'] }, row] }, v, 'draft')
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.fieldErrors?.['lookRows.1.slug']).toBe('This collection has a shop-the-look row already.')
    const missing = await save('manager', 'collections', { ...words, lookRows: [{ ...row, productSlugs: ['the-tweed-cape'] }] }, v, 'draft')
    if (missing.ok) throw new Error('saved a piece not in the shop')
    expect(missing.fieldErrors?.['lookRows.0.productSlugs.0']).toBe('That product is not in the shop. Pick a product from the list.')
    const none = await save('manager', 'collections', { ...words, lookRows: [{ ...row, productSlugs: [] }] }, v, 'draft')
    if (none.ok) throw new Error('saved a row without pieces')
    expect(none.fieldErrors?.['lookRows.0.productSlugs']).toBe('Choose at least one piece.')
  })

  it('changes the empty-collection words, with their one-side version, and restores the starting words', async () => {
    const v = await versionOf('collections')
    const words = (await readDocument('collections')).value
    const empty = { ...words.empty!, category: { ...words.empty!.category, men: { before: 'We are still making', after: 'for men.' } }, categoryOneSide: { ...words.empty!.categoryOneSide, men: { before: 'We are still making', after: '.' } } }
    expect(await save('manager', 'collections', { ...words, empty }, v, 'publish')).toMatchObject({ ok: true })
    const shop = await getDocument('collections')
    const tailoring = { side: 'men' as const, kind: 'category' as const, name: 'Tailoring' }
    expect(emptyCollection(tailoring, shop, scopeOf({ women: true, men: true })).text).toBe('We are still making tailoring for men.')
    expect(emptyCollection(tailoring, shop, scopeOf({ women: false, men: true })).text).toBe('We are still making tailoring.')

    const [first] = await db
      .select({ id: contentRevisions.id })
      .from(contentRevisions)
      .where(and(eq(contentRevisions.kind, 'document'), eq(contentRevisions.ref, 'collections'), eq(contentRevisions.version, 1)))
    const restored = await as('owner', () => restoreDocumentAction(null, form({ key: 'collections', version: v + 1, revision: first!.id })))
    expect(restored).toMatchObject({ ok: true })
    expect(await as('owner', () => publishDocumentAction(null, form({ key: 'collections', version: v + 2 })))).toMatchObject({ ok: true })
    expect(emptyCollection(tailoring, await getDocument('collections'), scopeOf({ women: true, men: true })).text).toBe('We have no tailoring for men in the shop yet.')
  })
})
