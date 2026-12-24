import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import sharp from 'sharp'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { asBrowser, newBrowser, type Browser } from './setup'
import { saveAnnouncementAction } from '@/app/actions/admin/site/announcement'
import { discardDocumentDraftAction, restoreDocumentAction, saveDocumentAction } from '@/app/actions/admin/site/documents'
import { pickerPhotographsAction, removePhotographAction, replacePhotographAction, savePhotographDetailsAction, updatePhotographAction } from '@/app/actions/admin/site/photographs'
import { discardStoryDraftAction } from '@/app/actions/admin/site/stories'
import { pathsChangedAt } from '@/lib/catalogue-changes'
import { DOCUMENT_KEYS } from '@/lib/site/documents'
import { mediaDetailsSeen } from '@/lib/site/media'
import { startingSettings } from '@/lib/site/starting-settings'
import { signInStaff } from '@/server/admin/auth'
import type { StaffRole } from '@/server/admin/permissions'
import { discardDocumentDraft, documentHistory, publishDocument, readDocument, restoreDocument, saveDocument } from '@/server/admin/site/documents'
import { listLibrary, removePhotograph, uploadPhotograph } from '@/server/admin/site/media'
import { createPage, listOfficePages, publishPage, removePage, savePage, unpublishPage } from '@/server/admin/site/pages'
import { createStory, publishStory, removeStory, restoreStory, saveStory, storyHistory, unpublishStory } from '@/server/admin/site/stories'
import { subjectsOf } from '@/server/admin/audit-subjects'
import { whereLinked } from '@/server/admin/site/usage'
import { changesOfVersion } from '@/server/admin/site/viewed'
import { draftsWaiting } from '@/server/admin/site/waiting'
import { overviewWork } from '@/server/admin/overview'
import { getStaffMember } from '@/server/admin/staff'
import { lastChange } from '@/server/admin/site/overview'
import { db } from '@/server/db/client'
import { categories, contentPages, contentRevisions, journalStories, media, products, rateLimitHits, siteDocuments, staff, staffActions } from '@/server/db/schema'
import { readEditorialPaths } from '@/server/editorial-paths'
import { followStartingContent } from '@/server/site/follow'
import { loadStartingContent } from '@/server/site/load'
import { readPublishedPages, readPublishedStories, readStoredDocument, readStoredSettings } from '@/server/site/stored'
import { startingDocument, startingPages, startingStories } from '@/server/site/starting-content'
import { getSettings } from '@/server/site'
import { photographCredit } from '@/server/site/home'
import { store } from '@/theme/store'

/*
 * The site's content foundation against a real database (CONTENT.md): the office's engine per role,
 * versions and the conflict refusal, drafts, publish and discard, restore, audit entries, the shop's
 * cache tags and the proxy's path lists, the checks before saving, the starting content loaded into
 * an empty database and never over existing content, a stored value that fails its schema falling
 * back, and the photographs library (upload, search, in use not removable). The announcement is the
 * worked example: its action, as each role.
 */

/** What the engine asked of next/cache, recorded per test. */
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
const uploads = mkdtempSync(join(tmpdir(), 'stitchford-site-uploads-'))
const office: Partial<Record<StaffRole, Browser>> = {}
const ANNOUNCEMENT = startingSettings.announcement

beforeAll(async () => {
  execFileSync('sh', ['-c', 'npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts'], { env: process.env, stdio: 'pipe' })
  process.env.UPLOAD_DIR = uploads
  await db.delete(rateLimitHits)
  for (const role of ['owner', 'manager', 'assistant'] as const) {
    const browser = newBrowser()
    const signed = await asBrowser(browser, () => signInStaff(EMAIL[role], PASSWORD))
    if (!signed.ok) throw new Error(`could not sign in ${role}`)
    office[role] = browser
  }
}, 180_000)

afterAll(() => {
  rmSync(uploads, { recursive: true, force: true })
})

beforeEach(() => {
  cache.tags = []
  cache.refreshed = 0
})

async function actor(role: StaffRole) {
  const [row] = await db.select({ id: staff.id, role: staff.role, name: staff.name }).from(staff).where(eq(staff.email, EMAIL[role]))
  return row!
}

function as<T>(role: StaffRole, run: () => Promise<T>): Promise<T> {
  return asBrowser(office[role]!, run)
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.append(name, value)
  return data
}

async function versionOf(key: string): Promise<number> {
  const [row] = await db.select({ version: siteDocuments.version }).from(siteDocuments).where(eq(siteDocuments.key, key))
  return row!.version
}

const announcementForm = (version: number, changes: Partial<Record<string, string>> = {}) =>
  form({
    version: String(version),
    on: 'on',
    text: ANNOUNCEMENT.text,
    shortText: ANNOUNCEMENT.shortText,
    'link.label': ANNOUNCEMENT.link.label,
    link: ANNOUNCEMENT.link.href,
    ...(changes as Record<string, string>),
  })

const tagsExpired = () => cache.tags.filter((t) => typeof t[1] === 'object').map((t) => t[0])

async function jpeg(width = 1600, height = 1200): Promise<Uint8Array> {
  return new Uint8Array(await sharp({ create: { width, height, channels: 3, background: { r: 40, g: 60, b: 90 } } }).jpeg().toBuffer())
}

describe('the announcement (the worked example)', () => {
  it('is saved by a manager, live on the shop at once, with its version, history, audit entry and cache tags', async () => {
    const before = await versionOf('settings.announcement')
    const result = await as('manager', () => saveAnnouncementAction(null, announcementForm(before, { text: 'Size exchanges are free on every order, as ever.' })))
    expect(result).toMatchObject({ ok: true, version: before + 1 })
    expect(cache.refreshed).toBe(1)
    expect(tagsExpired()).toEqual(expect.arrayContaining(['site:doc:settings.announcement', 'site:settings']))

    const stored = await readStoredDocument('settings.announcement')
    expect(stored.text).toBe('Size exchanges are free on every order, as ever.')
    expect((await getSettings()).announcement.text).toBe('Size exchanges are free on every order, as ever.')

    const history = await documentHistory('settings.announcement')
    expect(history[0]).toMatchObject({ version: before + 1, state: 'published', staffName: 'Arjun Shah' })
    expect(history.at(-1)).toMatchObject({ version: 1, note: 'Starting content', staffName: null })

    const [audit] = await db.select().from(staffActions).where(and(eq(staffActions.entity, 'document'), eq(staffActions.entityId, 'settings.announcement'))).orderBy(desc(staffActions.id)).limit(1)
    expect(audit).toMatchObject({ action: 'document.saved' })
    expect((audit!.detail as { changed: string[] }).changed).toEqual(['text'])
    expect(await lastChange('site-announcement')).toMatchObject({ by: 'Arjun Shah' })
  })

  it('shares its engine with the standard wording: saved by a manager, read by the shop at once, its links kept to the shop', async () => {
    const key = 'settings.words'
    const before = await versionOf(key)
    const words = startingSettings.words
    const next = {
      ...words,
      bag: { heading: 'Nothing in your bag yet', text: 'Returns are free within {{returnDays}} days.' },
      notFound: { ...words.notFound, links: [{ label: 'Linen shirts', href: '/men/linen-shirts' }, { label: 'Delivery', href: '/help/delivery' }] },
    }
    const save = (value: unknown, version: number, role: StaffRole = 'manager') => as(role, () => saveDocumentAction(null, form({ key, version: String(version), value: JSON.stringify(value) })))
    expect(await save(next, before, 'assistant')).toMatchObject({ ok: false })
    expect(await save({ ...next, notFound: { ...next.notFound, links: [{ label: 'Diwali', href: '/offers/no-such-page' }] } }, before)).toMatchObject({ ok: false, fieldErrors: { 'notFound.links.0.href': expect.any(String) } })
    expect(await save(next, before)).toMatchObject({ ok: true, version: before + 1 })
    const shown = (await getSettings()).words
    expect(shown.bag).toEqual({ heading: 'Nothing in your bag yet', text: `Returns are free within ${startingSettings.policies.returnDays} days.` })
    expect(shown.notFound.links).toEqual(next.notFound.links)
    await db.update(categories).set({ hidden: true }).where(eq(categories.slug, 'linen-shirts'))
    expect((await getSettings()).words.notFound.links).toEqual([next.notFound.links[1]])
    await db.update(categories).set({ hidden: false }).where(eq(categories.slug, 'linen-shirts'))
    expect(await lastChange('site-wording')).toMatchObject({ by: 'Arjun Shah' })
  })

  it('reads a standard wording saved before the order confirmation and Track an order were in it as the shop did, and restores it', async () => {
    const key = 'settings.words'
    const { order, track } = startingSettings.words
    const manager = await actor('manager')
    const own = { ...startingSettings.words, bag: { heading: 'Nothing here yet', text: '' } }
    const old = await saveDocument(manager, key, own, await versionOf(key), { publish: true })
    expect(old).toMatchObject({ ok: true })
    const since = sql`- 'order' - 'track'`
    const oldVersion = await versionOf(key)
    const [kept] = await db
      .update(contentRevisions)
      .set({ snapshot: sql`${contentRevisions.snapshot} ${since}` })
      .where(and(eq(contentRevisions.kind, 'document'), eq(contentRevisions.ref, key), eq(contentRevisions.version, oldVersion)))
      .returning()
    await db.update(siteDocuments).set({ published: sql`${siteDocuments.published} ${since}` }).where(eq(siteDocuments.key, key))
    expect(Object.keys(kept!.snapshot as object)).not.toContain('order')

    const shown = (await getSettings()).words
    expect(shown.bag).toEqual(own.bag)
    expect(shown.order).toEqual(order)
    expect(shown.track).toMatchObject({ intro: track.intro, helpText: `Our customer care team can find it for you, ${startingSettings.contact.clientServices.hours}.` })
    expect((await documentHistory(key))[0]).toMatchObject({ version: oldVersion, holds: 'shop', current: true })

    // The office opens it with every text, and a change to one of them keeps the rest.
    const opened = (await readDocument(key)).value
    expect(opened).toEqual(own)
    const next = { ...opened, order: { ...order, heading: 'Thank you for your order', text: 'Questions? See [Delivery](/help/delivery).' }, track: { ...track, helpText: '' } }
    expect(await as('manager', () => saveDocumentAction(null, form({ key, version: String(oldVersion), value: JSON.stringify(next) })))).toMatchObject({ ok: true })
    const changed = (await getSettings()).words
    expect(changed).toMatchObject({ bag: own.bag, order: next.order, track: { intro: track.intro, helpText: '' } })

    expect((await changesOfVersion(key, kept!.id))?.map((change) => change.what)).toEqual(['Order confirmation: heading', 'Order confirmation: text', 'Track an order: text of the note about help'])
    const now = await versionOf(key)
    expect(await as('manager', () => restoreDocumentAction(null, form({ key, version: String(now), revision: String(kept!.id) })))).toMatchObject({ ok: true })
    expect((await readStoredSettings()).words).toEqual(own)
  })

  it('brings the parts added to a standard wording nobody has changed with the next deployment', async () => {
    const key = 'settings.words'
    const [before] = await db.select().from(siteDocuments).where(eq(siteDocuments.key, key))
    const [first] = await db.select().from(contentRevisions).where(and(eq(contentRevisions.kind, 'document'), eq(contentRevisions.ref, key), eq(contentRevisions.version, 1)))
    const earlier = Object.fromEntries(Object.entries(startingSettings.words).filter(([part]) => part !== 'order' && part !== 'track'))
    await db.update(siteDocuments).set({ published: earlier, version: 1, updatedBy: null, publishedBy: null, draft: null }).where(eq(siteDocuments.key, key))
    await followStartingContent(db)
    const [followed] = await db.select().from(siteDocuments).where(eq(siteDocuments.key, key))
    expect(followed).toMatchObject({ version: 1, published: startingSettings.words })
    await db.update(siteDocuments).set(before!).where(eq(siteDocuments.key, key))
    await db.update(contentRevisions).set({ snapshot: first!.snapshot }).where(eq(contentRevisions.id, first!.id))
  })

  it('is refused to an assistant, by the action and by the engine, and nothing changes', async () => {
    const before = await versionOf('settings.announcement')
    const refused = await as('assistant', () => saveAnnouncementAction(null, announcementForm(before, { text: 'An assistant should not be able to change this line.' })))
    expect(refused).toMatchObject({ ok: false })
    expect(refused.message).toMatch(/managers and owners/i)
    const engine = await saveDocument(await actor('assistant'), 'settings.announcement', { ...ANNOUNCEMENT }, before, { publish: true })
    expect(engine.ok).toBe(false)
    expect(await versionOf('settings.announcement')).toBe(before)
    expect(cache.tags).toEqual([])
  })

  it('turns off and on again', async () => {
    const before = await versionOf('settings.announcement')
    const off = await as('owner', () => saveAnnouncementAction(null, announcementForm(before, { on: '' })))
    expect(off.ok).toBe(true)
    expect((await readStoredSettings()).announcement.on).toBe(false)
    const on = await as('owner', () => saveAnnouncementAction(null, announcementForm(before + 1)))
    expect(on.ok).toBe(true)
    expect((await readStoredSettings()).announcement.on).toBe(true)
  })

  it('refuses a save over a newer version, saying who saved it and when', async () => {
    const opened = await versionOf('settings.announcement')
    const first = await as('owner', () => saveAnnouncementAction(null, announcementForm(opened, { shortText: 'Free size exchanges on every order' })))
    expect(first.ok).toBe(true)
    const second = await as('manager', () => saveAnnouncementAction(null, announcementForm(opened, { shortText: 'Find your size in a minute' })))
    expect(second).toMatchObject({ ok: false, conflict: true })
    expect(second.message).toMatch(/^Priya Nair saved this (at|today).*Open the latest version to see their changes\.$/)
    expect((await readStoredDocument('settings.announcement')).shortText).toBe('Free size exchanges on every order')
  })

  it('checks before saving: unknown facts, links to no page and long lines are refused beside their fields', async () => {
    const at = await versionOf('settings.announcement')
    const result = await as('owner', () =>
      saveAnnouncementAction(null, announcementForm(at, { text: 'Returns within {{returnDay}} days of delivery, always.', link: '/help/retruns', shortText: 'x'.repeat(61) })),
    )
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.fieldErrors?.shortText).toBe('Keep the short text for phones to 60 characters.')
    const facts = await as('owner', () => saveAnnouncementAction(null, announcementForm(at, { text: 'Returns within {{returnDay}} days of delivery, always.', link: '/help/retruns' })))
    expect(facts.ok).toBe(false)
    if (facts.ok) return
    expect(facts.fieldErrors?.text).toMatch(/“returnDay” is not recognised/)
    expect(facts.fieldErrors?.['link.href']).toMatch(/There is no page at \/help\/retruns/)
    expect(await versionOf('settings.announcement')).toBe(at)
  })

  it('fills in facts and keeps house-style notes without blocking', async () => {
    const at = await versionOf('settings.announcement')
    const result = await as('owner', () => saveAnnouncementAction(null, announcementForm(at, { text: 'Free returns within {{returnDays}} days, click here!' })))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.notes?.map((n) => n.message).join(' ')).toMatch(/exclamation/)
    expect((await getSettings()).announcement.text).toBe('Free returns within 15 days, click here!')
    expect((await readStoredDocument('settings.announcement')).text).toBe('Free returns within {{returnDays}} days, click here!')
  })

  it('restores an earlier version as a new one, published at once, and records it', async () => {
    const at = await versionOf('settings.announcement')
    const starting = (await documentHistory('settings.announcement')).at(-1)!
    const result = await as('manager', () => restoreDocumentAction(null, form({ key: 'settings.announcement', version: String(at), revision: String(starting.id) })))
    expect(result).toMatchObject({ ok: true, version: at + 1 })
    expect(await readStoredDocument('settings.announcement')).toEqual(startingDocument('settings.announcement'))
    const [latest] = await documentHistory('settings.announcement')
    expect(latest!.note).toMatch(/^Restored from version 1/)
    expect(tagsExpired()).toEqual(expect.arrayContaining(['site:doc:settings.announcement', 'site:settings']))
  })
})

describe('settings and permissions', () => {
  it('lets only owners change the store’s settings or restore them', async () => {
    const at = await versionOf('settings.store')
    const value = { ...startingSettings.store, season: 'Spring 2027' }
    const manager = await as('manager', () => saveDocumentAction(null, form({ key: 'settings.store', version: String(at), value: JSON.stringify(value), intent: 'publish' })))
    expect(manager).toMatchObject({ ok: false })
    expect(manager.message).toMatch(/owners/i)
    const owner = await as('owner', () => saveDocumentAction(null, form({ key: 'settings.store', version: String(at), value: JSON.stringify(value), intent: 'publish' })))
    expect(owner.ok).toBe(true)
    expect((await readStoredSettings()).store.season).toBe('Spring 2027')
    const starting = (await documentHistory('settings.store')).at(-1)!
    const restoreByManager = await restoreDocument(await actor('manager'), 'settings.store', starting.id, at + 1)
    expect(restoreByManager.ok).toBe(false)
    const restore = await restoreDocument(await actor('owner'), 'settings.store', starting.id, at + 1)
    expect(restore.ok).toBe(true)
    expect((await readStoredSettings()).store.season).toBe(startingSettings.store.season)
  })

  it('refuses facts in the settings facts are worked out from', async () => {
    const at = await versionOf('settings.store')
    const result = await saveDocument(await actor('owner'), 'settings.store', { ...startingSettings.store, season: '{{season}}' }, at, { publish: true })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.fieldErrors?.season).toMatch(/Details from Settings cannot be inserted in this field/)
  })

  it('falls back to the starting value for a stored group that fails its checks, and logs it', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const [row] = await db.select().from(siteDocuments).where(eq(siteDocuments.key, 'settings.delivery'))
    await db.update(siteDocuments).set({ published: { deliveryCode: 'pigeon' } }).where(eq(siteDocuments.key, 'settings.delivery'))
    try {
      expect((await readStoredSettings()).delivery).toEqual(startingSettings.delivery)
      expect(error).toHaveBeenCalledWith(expect.stringMatching(/settings \(delivery\)/))
    } finally {
      await db.update(siteDocuments).set({ published: row!.published }).where(eq(siteDocuments.key, 'settings.delivery'))
      error.mockRestore()
    }
  })

  it('keeps every other part when one fails, and the editor opens with the words as the owner wrote them', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const [stored] = await db.select().from(siteDocuments).where(eq(siteDocuments.key, 'collections'))
    const [page] = await db.select().from(contentPages).where(eq(contentPages.href, '/help/delivery'))
    const starting = startingDocument('collections')
    const long = 'Our own words for linen shirts. '.repeat(15).trim()
    const introductions = { ...starting.introductions, 'men/sale': 'Our own words for the sale.', 'men/linen-shirts': long, 'men/oxford-shirts': '' }
    const blocks = [{ type: 'p', text: 'Our own words about delivery.' }, { type: 'p', text: '' }]
    await db.update(siteDocuments).set({ published: { ...starting, introductions } }).where(eq(siteDocuments.key, 'collections'))
    await db.update(contentPages).set({ published: { ...(page!.published as object), blocks } }).where(eq(contentPages.id, page!.id))
    try {
      expect((await readStoredDocument('collections')).introductions).toEqual({ ...introductions, 'men/oxford-shirts': starting.introductions['men/oxford-shirts'] })
      expect((await readDocument('collections')).value.introductions).toEqual(introductions)
      expect((await readPublishedPages()).find((one) => one.id === page!.id)?.document.blocks).toEqual([blocks[0]])
      expect(error).toHaveBeenCalledWith(expect.stringMatching(/The stored collections does not pass its checks/))
    } finally {
      await db.update(siteDocuments).set({ published: stored!.published }).where(eq(siteDocuments.key, 'collections'))
      await db.update(contentPages).set({ published: page!.published }).where(eq(contentPages.id, page!.id))
      error.mockRestore()
    }
  })
})

describe('documents with drafts', () => {
  it('keep a draft off the shop until it is published, then discard and restore work on drafts', async () => {
    const owner = await actor('owner')
    const at = await versionOf('home.women')
    const home = startingDocument('home.women')
    const draft = { ...home, headline: { ...home.headline, text: `${home.headline.text} again` } }

    const saved = await as('manager', () => saveDocumentAction(null, form({ key: 'home.women', version: String(at), value: JSON.stringify(draft), intent: 'draft' })))
    expect(saved).toMatchObject({ ok: true, version: at + 1 })
    expect(tagsExpired()).toEqual([])
    expect((await readStoredDocument('home.women')).headline.text).toBe(home.headline.text)
    const editing = await readDocument('home.women')
    expect(editing.info).toMatchObject({ hasDraft: true, version: at + 1, updatedBy: 'Arjun Shah' })
    expect(editing.value.headline.text).toBe(draft.headline.text)

    const discarded = await as('manager', () => discardDocumentDraftAction(null, form({ key: 'home.women', version: String(at + 1) })))
    expect(discarded.ok).toBe(true)
    expect((await readDocument('home.women')).info.hasDraft).toBe(false)

    // The discarded draft stays in the history and comes back as the draft.
    const kept = (await documentHistory('home.women')).find((r) => r.state === 'draft')!
    const restored = await restoreDocument(owner, 'home.women', kept.id, at + 2)
    expect(restored.ok).toBe(true)
    expect((await readDocument('home.women')).value.headline.text).toBe(draft.headline.text)
    expect((await readStoredDocument('home.women')).headline.text).toBe(home.headline.text)

    const published = await publishDocument(owner, 'home.women', at + 3)
    expect(published).toMatchObject({ ok: true, version: at + 4 })
    expect((await readStoredDocument('home.women')).headline.text).toBe(draft.headline.text)
    expect(tagsExpired()).toEqual(expect.arrayContaining(['site:doc:home.women']))

    const back = await saveDocument(owner, 'home.women', home, at + 4, { publish: true })
    expect(back.ok).toBe(true)
    expect(await discardDocumentDraft(owner, 'home.women', at + 5)).toMatchObject({ ok: false, message: 'There are no unpublished changes to discard.' })
  })

  it('refuses a photograph the shop cannot show and an address that would leave the site, beside their fields', async () => {
    const home = startingDocument('home.women')
    const before = await versionOf('home.women')
    const result = await as('manager', () =>
      saveDocumentAction(
        null,
        form({
          key: 'home.women',
          version: String(before),
          value: JSON.stringify({ ...home, hero: { ...home.hero, src: 'https://other.example/shirt.jpg', width: 2000, height: 1333 }, primary: { ...home.primary, href: '/\\other.example' } }),
          intent: 'publish',
        }),
      ),
    )
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.fieldErrors?.['hero.src']).toBe('Choose a photograph from the library.')
    expect(result.fieldErrors?.['primary.href']).toMatch(/address in the shop/)
    expect(await versionOf('home.women')).toBe(before)
    expect(tagsExpired()).toEqual([])
    // An uploaded photograph in the library's storage is accepted (with its size).
    const uploaded = await saveDocument(await actor('manager'), 'home.women', { ...home, hero: { ...home.hero, src: '/uploads/site/2026/review-check.jpg', width: 2000, height: 1333 } }, before, { publish: false })
    expect(uploaded.ok).toBe(true)
    await discardDocumentDraft(await actor('manager'), 'home.women', before + 1)
  })

  it('refuses an amount in the house typeface and a chalk mark that is not a word of the headline', async () => {
    const home = startingDocument('home.women')
    const result = await saveDocument(await actor('owner'), 'home.women', { ...home, heroTitle: 'Express from {{expressFee}}', headline: { ...home.headline, chalk: 'nowhere' } }, await versionOf('home.women'), { publish: true })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.fieldErrors?.['headline.chalk']).toMatch(/must match a word in the headline/)
  })
})

describe('written pages and the proxy’s lists', () => {
  it('open a new page at once, and close it again; a page that is linked to cannot be removed', async () => {
    const manager = await actor('manager')
    const document = { ...startingPages().find((p) => p.href === '/help/contact')!.document, title: 'Size exchanges' }
    const created = await createPage(manager, { section: 'help', slug: 'size-exchanges', document })
    expect(created).toMatchObject({ ok: true, href: '/help/size-exchanges' })
    if (!created.ok) return
    expect(await readEditorialPaths()).not.toContain('/help/size-exchanges')

    const before = pathsChangedAt('editorial')
    const published = await publishPage(manager, created.id, created.version)
    expect(published.ok).toBe(true)
    expect(pathsChangedAt('editorial')).toBeGreaterThanOrEqual(before)
    expect(tagsExpired()).toEqual(expect.arrayContaining(['site:pages', 'site:page:/help/size-exchanges']))
    expect(await readEditorialPaths()).toContain('/help/size-exchanges')
    expect((await readPublishedPages()).some((p) => p.href === '/help/size-exchanges')).toBe(true)

    const again = document.blocks.map((block) => (block.type === 'h2' ? { ...block, id: 'the-same' } : block))
    const headings = again.flatMap((block, at) => (block.type === 'h2' ? [at] : []))
    expect(headings.length).toBeGreaterThan(1)
    expect(await createPage(manager, { section: 'help', slug: 'one-link-twice', document: { ...document, blocks: again }, publication: { publish: true } })).toMatchObject({
      ok: false,
      fieldErrors: { [`blocks.${headings[1]}.id`]: 'Another heading on this page has this heading link. Enter a different one.' },
    })

    const duplicate = await createPage(manager, { section: 'help', slug: 'size-exchanges', document })
    expect(duplicate.ok).toBe(false)
    if (!duplicate.ok) expect(duplicate.fieldErrors?.slug).toMatch(/\/help\/size-exchanges is already in use/)

    const unpublished = await unpublishPage(manager, created.id, created.version + 1)
    expect(unpublished.ok).toBe(true)
    expect(await readEditorialPaths()).not.toContain('/help/size-exchanges')
    const removed = await removePage(manager, created.id, created.version + 2)
    expect(removed.ok).toBe(true)
    expect(await db.select().from(contentPages).where(eq(contentPages.href, '/help/size-exchanges'))).toEqual([])

    const faqs = (await db.select().from(contentPages).where(eq(contentPages.href, '/help/faqs')))[0]!
    expect((await whereLinked('/help/faqs')).map((p) => p.label)).toContain('Menus and footer')
    const refused = await removePage(manager, faqs.id, faqs.version)
    expect(refused.ok).toBe(false)
    expect(refused.message).toMatch(/cannot be removed while .*Menus and footer/)
    const fixed = (await db.select().from(contentPages).where(eq(contentPages.href, '/about')))[0]!
    expect((await removePage(manager, fixed.id, fixed.version)).message).toMatch(/^\/about is a fixed page\./)
    expect((await createPage(await actor('assistant'), { section: 'help', slug: 'nope', document })).ok).toBe(false)
  })
})

describe('two people editing a page', () => {
  it('refuses the second save over a newer version, saying who saved first, and keeps both versions', async () => {
    const [row] = await db.select().from(contentPages).where(eq(contentPages.href, '/help/delivery'))
    const opened = row!.version
    const document = row!.published as Record<string, unknown>
    const first = await savePage(await actor('owner'), row!.id, { ...document, intro: `${document.intro as string} Delivery is tracked from our door to yours.` }, opened, { publish: false })
    expect(first.ok).toBe(true)
    const second = await savePage(await actor('manager'), row!.id, { ...document, title: 'Delivery times' }, opened, { publish: false })
    expect(second).toMatchObject({ ok: false, conflict: true })
    expect(second.message).toMatch(/^Priya Nair saved this at \d{1,2}(:\d\d)? (am|pm)\. Open the latest version to see their changes\.$/)
    // Before anything wrong with the words: they may link to what the first person has just taken out.
    const intro = 'Delivery to [Kochi](/help/kochi) takes three days.'
    for (const publish of [false, true]) {
      expect(await savePage(await actor('manager'), row!.id, { ...document, intro }, opened, { publish })).toMatchObject({ ok: false, conflict: true, message: expect.stringContaining('Priya Nair saved this at') })
    }
    expect(await publishPage(await actor('manager'), row!.id, opened)).toMatchObject({ ok: false, conflict: true })
    const [after] = await db.select().from(contentPages).where(eq(contentPages.id, row!.id))
    expect((after!.draft as { title: string }).title).toBe('Delivery')
    // Nothing on the shop moved: a draft only.
    expect(after!.published).toEqual(row!.published)
    expect(tagsExpired()).toEqual([])
    await db.update(contentPages).set({ draft: null }).where(eq(contentPages.id, row!.id))
  })
})

describe('journal stories', () => {
  it('are added as drafts, published onto the journal at once, offered as Read next, and removed only when nothing links to them', async () => {
    const manager = await actor('manager')
    const base = startingStories()[0]!.document
    const document = { ...base, title: 'A morning at the cutting table', date: '2026-10-30', readNext: startingStories()[1]!.slug }
    expect((await createStory(await actor('assistant'), { slug: 'cutting-table', document })).ok).toBe(false)

    const created = await createStory(manager, { slug: 'cutting-table', document })
    expect(created).toMatchObject({ ok: true, slug: 'cutting-table', version: 1 })
    if (!created.ok) return
    expect(await readEditorialPaths()).not.toContain('/journal/cutting-table')
    expect((await readPublishedStories()).some((s) => s.slug === 'cutting-table')).toBe(false)

    const published = await publishStory(manager, created.id, 1)
    expect(published.ok).toBe(true)
    expect(tagsExpired()).toEqual(expect.arrayContaining(['site:stories', 'site:story:cutting-table']))
    expect(await readEditorialPaths()).toContain('/journal/cutting-table')
    // Newest first.
    expect((await readPublishedStories())[0]!.slug).toBe('cutting-table')

    // Another story links to it: it can be taken off the journal but not removed for good, and the refusal says where.
    const [other] = await db.select().from(journalStories).where(eq(journalStories.slug, startingStories()[1]!.slug))
    const otherDocument = other!.published as Record<string, unknown>
    const offered = await saveStory(manager, other!.id, { ...otherDocument, readNext: 'cutting-table', blocks: [{ type: 'p', text: 'See [the cutting table](/journal/cutting-table).' }] }, other!.version, { publish: true })
    expect(offered.ok).toBe(true)
    const refused = await removeStory(manager, created.id, 2)
    expect(refused.ok).toBe(false)
    expect(refused.message).toMatch(/cannot be removed while .*journal story.* feature/)

    // The link taken out again (restored from the history): now it can go, though a draft still offers it as Read next.
    const history = await storyHistory(other!.id)
    const before = history.find((h) => h.version === other!.version)!
    const restored = await restoreStory(manager, other!.id, before.id, other!.version + 1)
    expect(restored.ok).toBe(true)
    expect((await publishStory(manager, other!.id, other!.version + 2)).ok).toBe(true)
    expect((await unpublishStory(manager, created.id, 2)).ok).toBe(true)
    expect(await readEditorialPaths()).not.toContain('/journal/cutting-table')
    expect((await removeStory(manager, created.id, 3)).ok).toBe(true)
    expect(await db.select().from(journalStories).where(eq(journalStories.slug, 'cutting-table'))).toEqual([])
    const audit = await db.select({ action: staffActions.action }).from(staffActions).where(and(eq(staffActions.entity, 'story'), eq(staffActions.entityId, 'cutting-table')))
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(['story.created', 'story.published', 'story.unpublished', 'story.removed']))
  })

  it('discard a draft and leave the published story as it was', async () => {
    const [story] = await db.select().from(journalStories).where(eq(journalStories.status, 'published')).limit(1)
    const published = story!.published as Record<string, unknown>
    const drafted = await saveStory(await actor('manager'), story!.id, { ...published, title: 'A draft title nobody reads' }, story!.version, { publish: false })
    expect(drafted.ok).toBe(true)
    if (!drafted.ok) return
    expect((await readPublishedStories()).find((s) => s.slug === story!.slug)!.document.title).toBe(published.title)

    const fields = { id: String(story!.id), version: String(drafted.version) }
    expect((await as('assistant', () => discardStoryDraftAction(null, form(fields)))).ok).toBe(false)
    expect((await as('manager', () => discardStoryDraftAction(null, form(fields)))).ok).toBe(true)
    const [after] = await db.select().from(journalStories).where(eq(journalStories.id, story!.id))
    expect(after!.draft).toBeNull()
    expect(after!.published).toEqual(published)
    expect(after!.status).toBe('published')
    expect((await readPublishedStories()).find((s) => s.slug === story!.slug)!.document.title).toBe(published.title)
  })

  it('refuse a product that is not in the catalogue, and never a Read next story that has since been removed (the newest shows instead)', async () => {
    const base = startingStories()[0]!.document
    const result = await createStory(await actor('owner'), { slug: 'nothing-here', document: { ...base, productSlugs: ['the-missing-shirt'], readNext: 'no-such-story' }, publication: { publish: true } })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.fieldErrors?.['productSlugs.0']).toBe('This product is not in the catalogue. Choose another product.')
    expect(result.fieldErrors).not.toHaveProperty('readNext')
  })
})

describe('drafts waiting, and what a person changed', () => {
  it('lists every draft with where to open and preview it, and names what each entry is about', async () => {
    await loadStartingContent(db, { reset: true })
    await db.delete(staffActions)
    expect(await draftsWaiting()).toEqual([])
    const manager = await actor('manager')
    const page = (await listOfficePages()).find((p) => p.href === '/help/delivery')!
    const [row] = await db.select().from(contentPages).where(eq(contentPages.id, page.id))
    const words = row!.published as { title: string }
    expect(await savePage(manager, page.id, { ...words, title: 'Delivery and shipping' }, row!.version, { publish: false })).toMatchObject({ ok: true })
    const [waiting] = await draftsWaiting()
    expect(waiting).toMatchObject({ label: 'Delivery and shipping (page)', officeHref: `/admin/site/pages/${page.id}`, previewHref: `/admin/preview/pages/${page.id}`, updatedBy: manager.name, scheduledAt: null })
    expect((await overviewWork()).drafts).toMatchObject({ total: 1, rows: [{ label: 'Delivery and shipping (page)' }] })

    // One with a set time still shows on Site, and no longer asks for anyone on Overview.
    await db.update(contentPages).set({ scheduledAt: new Date(Date.now() + 86_400_000) }).where(eq(contentPages.id, page.id))
    expect((await draftsWaiting())[0]!.scheduledAt).toBeInstanceOf(Date)
    expect((await overviewWork()).drafts.total).toBe(0)

    const entry = (entity: string, entityId: string, detail: Record<string, unknown> = {}) => ({ entity, entityId, detail }) as Parameters<typeof subjectsOf>[0][number]
    const [linen] = await db.select({ id: products.id }).from(products).where(eq(products.slug, 'the-linen-shirt'))
    expect(
      await subjectsOf([
        entry('page', '/help/an-old-address', { id: page.id }),
        entry('page', '/offers/gone', { id: 99_999, title: 'The Diwali edit' }),
        entry('document', 'settings.policies'),
        entry('media', '99999', { name: 'Oxford shirt cuff' }),
        entry('address', '/pages/returns'),
        entry('order', 'SF-0419'),
        entry('collection', '/men/new-in'),
        entry('message', 'waiting', { sent: 2, waiting: 0 }),
        // A product by its number: at an address it had before, at one that another product has now, and once it is deleted.
        entry('product', 'an-old-address', { productId: linen!.id }),
        entry('product', 'the-oxford-shirt', { productId: linen!.id }),
        entry('product', 'the-oxford-shirt'),
        entry('product', 'the-festive-shirt', { productId: 99_999, name: 'The Festive Shirt' }),
      ]),
    ).toEqual([
      { name: 'Delivery and shipping (page)', href: `/admin/site/pages/${page.id}` },
      { name: 'The Diwali edit (page)', href: null },
      { name: 'Policies', href: '/admin/settings/policies' },
      { name: 'Oxford shirt cuff', href: null },
      { name: '/pages/returns', href: '/admin/site/addresses' },
      { name: 'Order SF-0419', href: '/admin/orders/SF-0419' },
      { name: 'New in', href: '/admin/site/collections/men/new-in' },
      null,
      { name: 'The Linen Shirt', href: '/admin/products/the-linen-shirt' },
      { name: 'The Linen Shirt', href: '/admin/products/the-linen-shirt' },
      { name: 'The Oxford Shirt', href: '/admin/products/the-oxford-shirt' },
      { name: 'The Festive Shirt', href: null },
    ])
    const owner = await actor('owner')
    const activity = (await getStaffMember(owner, manager.id))!.activity
    expect(activity.find((e) => e.action === 'page.draft_saved')).toMatchObject({ subject: 'Delivery and shipping (page)', href: `/admin/site/pages/${page.id}` })
    await loadStartingContent(db, { reset: true })
  })
})

describe('the photographs library', () => {
  it('uploads a photograph as a 2,000 px JPEG, finds it, refuses to remove it while used, and removes it once unused', async () => {
    const manager = await actor('manager')
    expect((await uploadPhotograph(await actor('assistant'), await jpeg(), { name: 'Assistant upload', alt: 'A tailor at a work table by the window.', credit: null })).ok).toBe(false)

    const uploaded = await uploadPhotograph(manager, await jpeg(2400, 1800), { name: 'Atelier window, October', alt: 'A tailor pins a sleeve at a table by the atelier window.', credit: 'Meera Iyer' })
    expect(uploaded.ok).toBe(true)
    if (!uploaded.ok) return
    expect(uploaded.photo).toMatchObject({ kind: 'uploaded', width: 2000, height: 1500 })
    expect(tagsExpired()).toEqual(['site:media'])
    const [row] = await db.select().from(media).where(eq(media.id, uploaded.photo.id!))
    expect(row).toMatchObject({ name: 'Atelier window, October', credit: 'Meera Iyer' })

    const found = await as('assistant', () => pickerPhotographsAction('atelier window'))
    expect(found.ok && found.photos.map((p) => p.src)).toEqual([uploaded.photo.src])
    expect((await listLibrary({ kind: 'built-in' })).every((p) => p.kind === 'built-in')).toBe(true)
    // Where each photograph is used, in the words staff read: titles with their facts filled in.
    const aside = (await listLibrary({ kind: 'built-in' })).find((p) => p.src === '/images/editorial/folded-shirts-on-shelves.jpg')!
    expect(aside.usedIn.map((p) => p.label)).toContain(`About ${store.name} (page)`)
    expect(JSON.stringify(aside.usedIn)).not.toContain('{{')
    expect((await listOfficePages()).filter((p) => p.title.includes('{{'))).toEqual([])

    // Used in a story's draft: it cannot be removed, and the refusal says where.
    const [story] = await db.select().from(journalStories).limit(1)
    const draft = { ...(story!.published as Record<string, unknown>), hero: { src: uploaded.photo.src, width: 2000, height: 1500, alt: 'A tailor pins a sleeve at a table by the atelier window.' } }
    await db.update(journalStories).set({ draft }).where(eq(journalStories.id, story!.id))
    const inUse = await as('manager', () => removePhotographAction(null, form({ id: String(uploaded.photo.id) })))
    expect(inUse.ok).toBe(false)
    expect(inUse.message).toMatch(/is used in .*journal story/)

    await db.update(journalStories).set({ draft: null }).where(eq(journalStories.id, story!.id))
    expect((await removePhotograph(await actor('assistant'), uploaded.photo.id!)).ok).toBe(false)
    const removed = await as('manager', () => removePhotographAction(null, form({ id: String(uploaded.photo.id) })))
    expect(removed.ok).toBe(true)
    expect(await db.select().from(media).where(eq(media.id, uploaded.photo.id!))).toEqual([])
    const audit = await db.select({ action: staffActions.action }).from(staffActions).where(and(eq(staffActions.entity, 'media'), eq(staffActions.entityId, String(uploaded.photo.id))))
    expect(audit.map((a) => a.action).sort()).toEqual(['media.removed', 'media.uploaded'])
  })

  it('changes a photograph’s name, description and credit (audited, never by an assistant), and the home pages credit it', async () => {
    const uploaded = await uploadPhotograph(await actor('manager'), await jpeg(), { name: 'Linen shirt on a washing line', alt: 'A white linen shirt drying on a line in the shade.', credit: null })
    expect(uploaded.ok).toBe(true)
    if (!uploaded.ok) return
    const id = String(uploaded.photo.id)
    const details = { id, name: 'Linen shirt, washing line', alt: 'A white linen shirt drying on a line in the shade, late afternoon.', credit: 'Studio Kala' }
    // Without a credit, nothing is said under it.
    expect(await photographCredit(uploaded.photo.src, store.name)).toBeNull()

    expect((await as('assistant', () => updatePhotographAction(null, form(details)))).ok).toBe(false)
    expect((await db.select().from(media).where(eq(media.id, uploaded.photo.id!)))[0]).toMatchObject({ name: 'Linen shirt on a washing line', credit: null })

    cache.tags = []
    expect((await as('manager', () => updatePhotographAction(null, form(details)))).ok).toBe(true)
    expect((await db.select().from(media).where(eq(media.id, uploaded.photo.id!)))[0]).toMatchObject({ name: details.name, alt: details.alt, credit: 'Studio Kala' })
    expect(tagsExpired()).toContain('site:media')
    const [entry] = await db.select().from(staffActions).where(and(eq(staffActions.entity, 'media'), eq(staffActions.entityId, id), eq(staffActions.action, 'media.changed')))
    expect(entry).toBeTruthy()

    // "Photograph by …" under the photograph on the home pages: the library's credit for an
    // uploaded one, the photographer's for a built-in one, nothing for the store's own.
    expect(await photographCredit(uploaded.photo.src, store.name)).toBe('Photograph by Studio Kala.')
    expect(await photographCredit('/images/editorial/folded-shirts-on-shelves.jpg', store.name)).toBe('Photograph by Magda Ehlers.')
    await as('manager', () => updatePhotographAction(null, form({ ...details, credit: store.name })))
    expect(await photographCredit(uploaded.photo.src, store.name)).toBeNull()
    expect((await as('manager', () => removePhotographAction(null, form({ id })))).ok).toBe(true)
  })

  it('takes several with their details to follow, marks those still without a description, and saves the details together', async () => {
    const sent = []
    for (const name of ['Washing line', 'Folded linen']) sent.push(await uploadPhotograph(await actor('manager'), await jpeg(), { name, alt: '', credit: null }))
    const ids = sent.map((result) => (result.ok ? result.photo.id! : 0))
    expect((await listLibrary({ kind: 'undescribed' })).map((p) => p.id).sort()).toEqual([...ids].sort())
    const photos = (alts: string[]) => form({ photos: JSON.stringify(ids.map((id, i) => ({ id, name: `Linen ${i + 1}`, alt: alts[i], credit: '' }))) })
    const refused = await as('manager', () => savePhotographDetailsAction(null, photos(['A white linen shirt drying on a line in the shade.', 'Shirt'])))
    expect(refused).toMatchObject({ ok: false, fieldErrors: { [`${ids[1]}.alt`]: expect.any(String) } })
    expect((await listLibrary({ kind: 'undescribed' })).length).toBe(2)
    expect(await as('assistant', () => savePhotographDetailsAction(null, photos(['x', 'y'])))).toMatchObject({ ok: false })
    expect(await as('manager', () => savePhotographDetailsAction(null, photos(['A white linen shirt drying on a line in the shade.', 'Folded linen shirts in three colours on a table.'])))).toMatchObject({ ok: true, message: 'Details of 2 photographs saved.' })
    expect(await listLibrary({ kind: 'undescribed' })).toEqual([])
    for (const id of ids) expect((await removePhotograph(await actor('manager'), id)).ok).toBe(true)
  })

  it('saves what two people change in one photograph’s details, the second only once the first’s are on the page', async () => {
    const [arjun, priya] = [await actor('manager'), await actor('owner')]
    const sent = []
    for (const name of ['Mill gate', 'Mill yard']) sent.push(await uploadPhotograph(arjun, await jpeg(), { name, alt: 'The gate of a weaving mill in Karur, early in the morning.', credit: null }))
    const [gate, yard] = sent.map((result) => (result.ok ? result.photo.id! : 0)) as [number, number]
    const stored = async (id: number) => (await db.select().from(media).where(eq(media.id, id)))[0]!
    const fields = (row: { id: number; name: string; alt: string; credit: string | null }, change: Partial<Record<'name' | 'alt' | 'credit', string>> = {}) => ({ id: String(row.id), name: row.name, alt: row.alt, credit: row.credit ?? '', ...change })
    const changes = async () => (await db.select().from(staffActions).where(and(eq(staffActions.entity, 'media'), eq(staffActions.action, 'media.changed'), inArray(staffActions.entityId, [String(gate), String(yard)])))).length

    // Both have the page open. Arjun corrects the description; Priya only adds who took it, and would take his words away.
    const opened = await stored(gate)
    const seen = mediaDetailsSeen(opened)
    const description = 'The gate of a weaving mill in Karur, with bicycles along the wall.'
    expect(await as('manager', () => updatePhotographAction(null, form({ ...fields(opened, { alt: description }), seen })))).toMatchObject({ ok: true })
    const refused = await as('owner', () => updatePhotographAction(null, form({ ...fields(opened, { credit: 'Studio Kala' }), seen })))
    expect(refused).toEqual({ ok: false, conflict: true, message: expect.stringMatching(new RegExp(`^${arjun.name} changed .+\\. Open the latest version to see their changes\\.$`)) })
    expect(await stored(gate)).toMatchObject({ alt: description, credit: null })
    // With his on her page, hers is saved beside it.
    const now = await stored(gate)
    expect(await as('owner', () => updatePhotographAction(null, form({ ...fields(now, { credit: 'Studio Kala' }), seen: mediaDetailsSeen(now) })))).toMatchObject({ ok: true })
    expect(await stored(gate)).toMatchObject({ alt: description, credit: 'Studio Kala' })
    // The same details typed by both are saved already.
    const theirs = fields(await stored(gate))
    expect(await as('manager', () => updatePhotographAction(null, form({ ...theirs, seen })))).toMatchObject({ ok: true })
    expect(await changes()).toBe(2)

    // Several at once: all of them, or none, with the one that somebody has changed named.
    const both = [await stored(gate), await stored(yard)]
    const together = (change: (row: (typeof both)[number]) => Partial<Record<'name' | 'alt' | 'credit', string>>) => ({ photos: JSON.stringify(both.map((row) => ({ ...fields(row, change(row)), id: row.id, seen: mediaDetailsSeen(row) }))) })
    expect(await as('owner', () => updatePhotographAction(null, form({ ...fields(both[1]!, { name: 'Mill yard, Karur' }), seen: mediaDetailsSeen(both[1]!) })))).toMatchObject({ ok: true })
    const none = await as('manager', () => savePhotographDetailsAction(null, form(together((row) => ({ credit: `Photograph ${row.id}` })))))
    expect(none).toEqual({ ok: false, conflict: true, message: expect.stringMatching(new RegExp(`^Mill yard, Karur: ${priya.name} changed .+\\. Open the latest version to see their changes\\.$`)) })
    expect([(await stored(gate)).credit, (await stored(yard)).credit]).toEqual(['Studio Kala', null])
    expect(await changes()).toBe(3)
    for (const id of [gate, yard]) expect(await removePhotograph(arjun, id)).toMatchObject({ ok: true })
  })

  it('keeps the products’ photographs apart, says which product uses each, and counts the picture for shared links', async () => {
    const all = await listLibrary()
    expect(all.some((p) => p.src.startsWith('/images/products/'))).toBe(false)
    expect(all.find((p) => p.src === '/images/brand/share.png')?.usedIn[0]?.label).toMatch(/shared links/)
    const products = await listLibrary({ kind: 'product', q: 'the oxford shirt' })
    expect(products.length).toBeGreaterThan(2)
    expect(products[0]).toMatchObject({ kind: 'product', id: null, usedIn: [{ officeHref: '/admin/products/the-oxford-shirt#photographs' }] })
    const picker = await as('assistant', () => pickerPhotographsAction('', { products: true }))
    expect(picker.ok && picker.photos.length).toBe(48)
    const more = await as('assistant', () => pickerPhotographsAction('', { products: true, from: 48 }))
    expect(picker.ok && more.ok && more.photos[0]!.src).not.toBe(picker.ok && picker.photos[0]!.src)
  })

  it('replaces a photograph everywhere it is used, in the shop and in drafts, with the description of the new one', async () => {
    const from = '/images/editorial/folded-shirts-on-shelves.jpg'
    const places = (await listLibrary({ q: 'folded shirts on shelves' }))[0]!.usedIn
    expect(places.length).toBeGreaterThan(0)
    const uploaded = await uploadPhotograph(await actor('manager'), await jpeg(), { name: 'Counter, December', alt: 'A tailor’s tape and scissors on an oak counter.', credit: null })
    if (!uploaded.ok) throw new Error(uploaded.message)
    const { photo } = uploaded
    const [story] = await db.select().from(journalStories).orderBy(journalStories.id).limit(1)
    await db.update(journalStories).set({ draft: { ...(story!.published as Record<string, unknown>), hero: { src: from, alt: 'Folded shirts stacked on wooden shelves.' } } }).where(eq(journalStories.id, story!.id))
    const replace = (role: 'manager' | 'assistant', fields: Record<string, string>) => as(role, () => replacePhotographAction(null, form({ from, 'photo.src': photo.src, 'photo.width': String(photo.width), 'photo.height': String(photo.height), 'photo.alt': photo.alt, ...fields })))
    expect(await replace('assistant', {})).toMatchObject({ ok: false })
    expect(await replace('manager', { 'photo.alt': '' })).toMatchObject({ ok: false, fieldErrors: { 'photo.alt': expect.any(String) } })
    expect(await replace('manager', { 'photo.src': from })).toMatchObject({ ok: false, fieldErrors: { 'photo.src': expect.any(String) } })

    cache.tags = []
    expect(await replace('manager', {})).toMatchObject({ ok: true, message: expect.stringMatching(/^Photograph replaced in /) })
    expect(tagsExpired()).toEqual(expect.arrayContaining(['site:pages', 'site:stories', 'catalog']))
    expect((await listLibrary({ q: 'folded shirts on shelves' }))[0]!.usedIn).toEqual([])
    expect((await listLibrary({ q: 'Counter, December' }))[0]!.usedIn.length).toBe(places.length + 1)
    const [after] = await db.select().from(journalStories).where(eq(journalStories.id, story!.id))
    expect(after!.draft).toMatchObject({ hero: { src: photo.src, width: photo.width, alt: photo.alt } })
    expect(after!.published).toEqual(story!.published)
    const [kept] = await db.select().from(contentRevisions).where(and(eq(contentRevisions.kind, 'story'), eq(contentRevisions.ref, String(story!.id)))).orderBy(desc(contentRevisions.id)).limit(1)
    expect(kept).toMatchObject({ state: 'draft', note: 'Photograph replaced' })
    // Not used any more, so there is nothing left to replace.
    expect(await replace('manager', {})).toMatchObject({ ok: false, message: expect.stringContaining('no longer used') })
    await loadStartingContent(db, { reset: true })
  })

  it('refuses a file that is not a photograph', async () => {
    const result = await uploadPhotograph(await actor('owner'), new TextEncoder().encode('not a photograph'), { name: 'Text', alt: 'A tailor at a work table by the window.', credit: null })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.fieldErrors?.file).toBeTruthy()
  })

  it('says what to do where the host has no storage for photographs, and records nothing', async () => {
    const manager = await actor('manager')
    const before = (await db.select({ id: media.id }).from(media)).length
    vi.stubEnv('VERCEL', '1')
    try {
      expect(await uploadPhotograph(manager, await jpeg(), { name: 'Atelier window', alt: 'A tailor at a work table by the window.', credit: null })).toEqual({ ok: false, message: expect.stringContaining('Photograph storage is not connected yet') })
    } finally {
      vi.unstubAllEnvs()
    }
    expect((await db.select({ id: media.id }).from(media)).length).toBe(before)
  })
})

describe('loading the starting content', () => {
  it('fills empty content tables without touching the catalogue, adds only what is missing, and never overwrites a change', async () => {
    await db.delete(contentRevisions)
    await db.delete(siteDocuments)
    await db.delete(contentPages)
    await db.delete(journalStories)

    const first = await loadStartingContent(db, { reset: false })
    expect(first.documents).toBe(DOCUMENT_KEYS.length)
    expect(first.pages).toBe(startingPages().length)
    expect(first.stories).toBeGreaterThan(0)
    expect(await db.select().from(contentRevisions).where(eq(contentRevisions.note, 'Starting content'))).toHaveLength(first.documents + first.pages + first.stories)

    const owner = await actor('owner')
    expect((await saveDocument(owner, 'settings.store', { ...startingSettings.store, season: 'Spring 2027' }, 1, { publish: true })).ok).toBe(true)
    await db.delete(siteDocuments).where(eq(siteDocuments.key, 'size-charts'))

    const second = await loadStartingContent(db, { reset: false })
    expect(second).toEqual({ documents: 1, pages: 0, stories: 0 })
    expect((await readStoredSettings()).store.season).toBe('Spring 2027')
    expect(await db.select({ key: siteDocuments.key }).from(siteDocuments).where(inArray(siteDocuments.key, ['size-charts']))).toHaveLength(1)

    const reset = await loadStartingContent(db, { reset: true })
    expect(reset.pages).toBe(startingPages().length)
    expect((await readStoredSettings()).store.season).toBe(startingSettings.store.season)
  })

  it('is loaded by every deployment’s database setup into a live database that already has products, once', async () => {
    await db.delete(contentRevisions)
    await db.delete(siteDocuments)
    await db.delete(contentPages)
    await db.delete(journalStories)
    const [{ before }] = (await db.execute(sql`select count(*)::int as before from products`)) as unknown as [{ before: number }]
    expect(before).toBeGreaterThan(0)

    const first = execFileSync('npx', ['tsx', 'scripts/setup-db.ts'], { env: { ...process.env, DATABASE_URL: process.env.DATABASE_URL }, encoding: 'utf8' })
    expect(first).toMatch(/The catalogue has \d+ products; nothing to load\./)
    expect(first).toMatch(/Loaded the starting content: \d+ settings and documents, \d+ pages and \d+ journal stories\./)
    expect(await db.select({ id: contentPages.id }).from(contentPages)).toHaveLength(startingPages().length)
    expect(await db.select({ id: journalStories.id }).from(journalStories)).toHaveLength(startingStories().length)
    expect(await db.select({ id: products.id }).from(products)).toHaveLength(before)

    // A change made in the office survives the next deployment.
    const owner = await actor('owner')
    expect((await saveDocument(owner, 'settings.store', { ...startingSettings.store, season: 'Spring 2027' }, 1, { publish: true })).ok).toBe(true)
    const second = execFileSync('npx', ['tsx', 'scripts/setup-db.ts'], { env: process.env, encoding: 'utf8' })
    expect(second).toMatch(/The site’s content is already loaded; nothing to add\./)
    expect((await readStoredSettings()).store.season).toBe('Spring 2027')
    await loadStartingContent(db, { reset: true })
  }, 120_000)

  it('stores facts, not their values, and the office’s checks accept every starting document', async () => {
    const [returns] = await db.select().from(contentPages).where(eq(contentPages.href, '/help/returns'))
    expect(JSON.stringify(returns!.published)).toContain('{{returnDays}}')
    const owner = await actor('owner')
    for (const key of ['settings.announcement', 'settings.menus', 'home.women', 'home.men', 'collections', 'journal.index', 'size-charts'] as const) {
      const result = await saveDocument(owner, key, startingDocument(key), await versionOf(key), { publish: true })
      expect(result.ok, `${key}: ${result.ok ? '' : JSON.stringify(result.fieldErrors)}`).toBe(true)
    }
  })
})
