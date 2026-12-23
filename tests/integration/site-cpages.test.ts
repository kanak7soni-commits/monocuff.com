import { execFileSync } from 'node:child_process'
import { and, eq, sql } from 'drizzle-orm'
import type { ReactElement } from 'react'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { asBrowser, newBrowser, type Browser } from './setup'
import PagePreview from '@/app/(admin)/admin/(preview)/preview/pages/[id]/page'
import StoryPreview from '@/app/(admin)/admin/(preview)/preview/stories/[id]/page'
import JournalStoryPage from '@/app/(shop)/journal/[slug]/page'
import { changeProductsAction } from '@/app/actions/admin/bulk'
import { setCategoryHiddenAction, updateCategoryAction } from '@/app/actions/admin/site/categories'
import { setCollectionHiddenAction } from '@/app/actions/admin/site/collections'
import { publishDocumentAction, restoreDocumentAction, saveDocumentAction } from '@/app/actions/admin/site/documents'
import { discardPageDraftAction, duplicatePageAction, linkPageAction, removePageAction, restorePageAction, savePageAction, unpublishPageAction, unschedulePageAction } from '@/app/actions/admin/site/pages'
import { duplicateStoryAction, removeStoryAction, restoreStoryAction, saveStoryAction, unpublishStoryAction } from '@/app/actions/admin/site/stories'
import { bringBackAction, olderVersionsAction } from '@/app/actions/admin/site/versions'
import { plainText, rowCells } from '@/content/text'
import type { Block, ContentPage } from '@/content/types'
import { pageDocumentOf } from '@/lib/site/content'
import { startingFacts } from '@/lib/site/facts'
import type { PoliciesSettings } from '@/lib/site/settings'
import { signInStaff } from '@/server/admin/auth'
import type { StaffRole } from '@/server/admin/permissions'
import { documentHistory, readDocument } from '@/server/admin/site/documents'
import { listOfficePages, pageHistory, readPage } from '@/server/admin/site/pages'
import { linkChoices } from '@/server/admin/site/paths'
import { removedItems } from '@/server/admin/site/removed'
import { listOfficeStories, storyHistory } from '@/server/admin/site/stories'
import { editorTitle, loadPageEditor, loadStoryEditor } from '@/server/admin/site/written'
import { listProducts } from '@/server/catalog'
import { db } from '@/server/db/client'
import { categories, contentPages, contentRevisions, journalStories, products, rateLimitHits, siteDocuments, staff, staffActions } from '@/server/db/schema'
import { readEditorialPaths, readEditorialPathsWithSides } from '@/server/editorial-paths'
import { istDay } from '@/lib/dates'
import { getDocument, getPage, getSettings, getStory, listPages, listStories, pageAsShown } from '@/server/site'
import { loadStartingContent } from '@/server/site/load'
import { startingPages, startingStories } from '@/server/site/starting-content'
import type { PreviewFrameProps } from '@/ui/admin/PreviewFrame'
import { productsFilter } from '@/ui/ContentPage/Blocks'
import { ShopContentPage } from '@/ui/ContentPage/ShopContentPage'

/*
 * The written pages and the journal from the database (Site, Pages and Site, Journal), against a
 * real database: the office's actions per role (add, draft, publish, unpublish, remove refused
 * while linked, restore, the conflict refusal, the audit), the shop's reads (facts filled in from
 * the live settings, unpublished and removed pages not served, the shop's state applied: "Show this
 * when the shop sells" and "Wording for one side"), the editors' loads, and the proxy's addresses.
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

async function pageRow(href: string) {
  const [row] = await db.select().from(contentPages).where(eq(contentPages.href, href))
  return row!
}

const textOf = (page: ContentPage) => [page.title, page.description, page.intro ?? '', ...page.blocks.flatMap(blockText)].join('\n')
function blockText(block: Block): string[] {
  switch (block.type) {
    case 'p':
    case 'h2':
    case 'h3':
    case 'note':
    case 'quote':
      return [plainText(block.text)]
    case 'list':
      return block.items.map((item) => plainText(typeof item === 'string' ? item : item.text))
    case 'table':
      return block.rows.flatMap((row) => (Array.isArray(row) ? row : row.cells))
    case 'faq':
      return block.items.flatMap((i) => [i.question, plainText(i.answer)])
    default:
      return []
  }
}

/** A new help page's words, as the editor sends them. */
const care = {
  title: 'Shirt care',
  description: 'How to wash, dry and iron a cotton or linen shirt so that it keeps its size and colour, and what the symbols on its label mean.',
  intro: 'Return any shirt unworn within {{returnDays}} days of delivery.',
  blocks: [
    { type: 'h2', text: 'How to wash a shirt', id: 'wash' },
    { type: 'p', text: 'At 30 °C with similar colours. [Read the size guide](/help/size-guide) to see how each shirt is measured.' },
  ],
}

describe('Site, Pages: a page added, published, linked, taken off and removed through the actions', () => {
  it('lets a manager add a page and publish it at once; it opens on the shop with its facts filled in', async () => {
    const assistant = await as('assistant', () => savePageAction(null, form({ section: 'help', slug: 'shirt-care', version: 0, value: JSON.stringify(care), intent: 'publish' })))
    expect(assistant).toMatchObject({ ok: false, message: 'Only managers and owners can do this.' })

    const added = await as('manager', () => savePageAction(null, form({ section: 'help', slug: 'shirt-care', version: 0, value: JSON.stringify(care), intent: 'publish' })))
    expect(added).toMatchObject({ ok: true, href: '/help/shirt-care' })
    if (!added.ok) return
    expect(added.message).toBe('Page /help/shirt-care added and published.')
    expect(cache.refreshed).toBe(1)
    expect(tagsExpired()).toEqual(expect.arrayContaining(['site:pages', 'site:page:/help/shirt-care']))

    // The shop reads it, with the fact filled in from the live settings.
    const page = await getPage('/help/shirt-care')
    expect(page?.intro).toBe(`Return any shirt unworn within ${startingFacts.returnDays} days of delivery.`)
    expect((await listPages('help')).map((p) => p.href)).toContain('/help/shirt-care')
    expect(await readEditorialPaths()).toContain('/help/shirt-care')
    const office = await listOfficePages()
    expect(office.find((p) => p.href === '/help/shirt-care')).toMatchObject({ status: 'published', hasDraft: false, updatedBy: 'Arjun Shah', title: 'Shirt care' })

    // A second page at the same address is refused beside the address.
    const again = await as('owner', () => savePageAction(null, form({ section: 'help', slug: 'shirt-care', version: 0, value: JSON.stringify(care), intent: 'draft' })))
    expect(again).toMatchObject({ ok: false, fieldErrors: { slug: 'The web address /help/shirt-care is already in use. Please choose another.' } })
  })

  it('keeps a draft off the shop until it is published, refuses a save over a newer version, and restores an older version as the draft', async () => {
    const row = await pageRow('/help/shirt-care')
    const draft = { ...care, title: 'Shirt care and washing' }
    const saved = await as('owner', () => savePageAction(null, form({ id: row.id, version: row.version, value: JSON.stringify(draft), intent: 'draft' })))
    expect(saved).toMatchObject({ ok: true, version: row.version + 1, message: 'Page draft saved. Publish it to update /help/shirt-care in the shop.' })
    expect((await getPage('/help/shirt-care'))?.title).toBe('Shirt care')
    expect(tagsExpired()).toEqual([])

    // Someone who opened the page before that save is refused, with who saved it.
    const late = await as('manager', () => savePageAction(null, form({ id: row.id, version: row.version, value: JSON.stringify({ ...care, title: 'Washing' }), intent: 'publish' })))
    expect(late).toMatchObject({ ok: false, conflict: true })
    expect(late.message).toMatch(/^Priya Nair saved this at .*\. Open the latest version to see their changes\.$/)
    expect((await getPage('/help/shirt-care'))?.title).toBe('Shirt care')

    // The editor loads the draft, with its versions.
    const editor = await loadPageEditor(row.id)
    expect(editor?.page.value.title).toBe('Shirt care and washing')
    expect(editor?.page.info.hasDraft).toBe(true)
    expect(editor?.history.map((h) => h.state)).toEqual(['draft', 'published', 'draft'])

    // Restoring the first version makes it the draft again (a new version), carrying its words back to the editor.
    const first = (await pageHistory(row.id)).at(-1)!
    const restored = await as('manager', () => restorePageAction(null, form({ id: row.id, version: row.version + 1, revision: first.id })))
    expect(restored).toMatchObject({ ok: true, version: row.version + 2 })
    if (restored.ok) expect((restored.value as { title: string }).title).toBe('Shirt care')

    // Discarding the draft leaves the shop as it was.
    const discarded = await as('manager', () => discardPageDraftAction(null, form({ id: row.id, version: row.version + 2 })))
    expect(discarded.ok).toBe(true)
    expect((await loadPageEditor(row.id))?.page.info.hasDraft).toBe(false)
  })

  it('takes a linked page off the shop, the links to it then reading as plain words, and removes it for good once unlinked', async () => {
    const returns = await pageRow('/help/returns')
    const linked = { ...(returns.published as Record<string, unknown>) }
    const blocks = [...(linked.blocks as Block[]), { type: 'p', text: 'Washing it? [See shirt care](/help/shirt-care).' }]
    const withLink = await as('manager', () => savePageAction(null, form({ id: returns.id, version: returns.version, value: JSON.stringify({ ...linked, blocks }), intent: 'publish' })))
    expect(withLink.ok).toBe(true)

    const row = await pageRow('/help/shirt-care')
    const editor = await loadPageEditor(row.id)
    expect(editor?.linkedFrom.map((p) => p.label)).toEqual(['Returns & exchanges (page)'])
    const refused = await as('manager', () => removePageAction(null, form({ id: row.id, version: row.version })))
    expect(refused).toMatchObject({ ok: false })
    expect(refused.message).toBe('/help/shirt-care cannot be removed while Returns & exchanges (page) links to it. Remove those links first.')
    const wordsOf = async () => (await getPage('/help/returns'))!.blocks.at(-1)
    expect(await wordsOf()).toMatchObject({ text: 'Washing it? [See shirt care](/help/shirt-care).' })
    const off = await as('manager', () => unpublishPageAction(null, form({ id: row.id, version: row.version })))
    expect(off).toMatchObject({ ok: true, message: 'Page /help/shirt-care unpublished. Its content is kept as a draft.' })
    expect(await getPage('/help/shirt-care')).toBeNull()
    expect(await readEditorialPaths()).not.toContain('/help/shirt-care')
    expect(await wordsOf()).toMatchObject({ text: 'Washing it? See shirt care.' })

    // Take the link out again (Returns back to its starting words), then the page can go for good.
    const now = await pageRow('/help/returns')
    expect((await as('manager', () => savePageAction(null, form({ id: now.id, version: now.version, value: JSON.stringify(linked), intent: 'publish' })))).ok).toBe(true)
    const gone = await as('manager', () => removePageAction(null, form({ id: row.id, version: row.version + 1 })))
    expect(gone.ok).toBe(true)
    expect(await db.select().from(contentPages).where(eq(contentPages.href, '/help/shirt-care'))).toEqual([])
    // Its versions stay in the history, and every step is in the audit log.
    expect((await db.select().from(contentRevisions).where(and(eq(contentRevisions.kind, 'page'), eq(contentRevisions.ref, String(row.id))))).length).toBeGreaterThanOrEqual(3)
    const audit = await db.select({ action: staffActions.action }).from(staffActions).where(and(eq(staffActions.entity, 'page'), eq(staffActions.entityId, '/help/shirt-care')))
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(['page.created', 'page.published', 'page.draft_saved', 'page.restored', 'page.draft_discarded', 'page.unpublished', 'page.removed']))
  })

  it('never removes or unpublishes a fixed page, and lets an assistant read but not change one', async () => {
    const about = await pageRow('/about')
    expect((await as('owner', () => removePageAction(null, form({ id: about.id, version: about.version })))).message).toBe('/about is a fixed page. It can be edited but not removed.')
    // The footer links to About: it can be unpublished only once nothing does.
    expect((await as('owner', () => unpublishPageAction(null, form({ id: about.id, version: about.version })))).message).toBe('/about cannot be unpublished while Menus and footer links to it. Remove those links first.')
    const editor = await loadPageEditor(about.id)
    expect(editor?.page.fixed).toBe(true)
    expect(editor?.linkedFrom.map((p) => p.label)).toEqual(['Menus and footer'])
    // Checkout links to the Terms: kept by address, on a database whose row is not marked fixed too.
    await db.update(contentPages).set({ fixed: false }).where(eq(contentPages.href, '/legal/terms'))
    const terms = await pageRow('/legal/terms')
    expect((await as('owner', () => removePageAction(null, form({ id: terms.id, version: terms.version })))).message).toBe('/legal/terms is a fixed page. It can be edited but not removed.')
    expect((await as('owner', () => unpublishPageAction(null, form({ id: terms.id, version: terms.version })))).message).toBe('/legal/terms is a fixed page. It can be edited but not unpublished.')
    expect((await loadPageEditor(terms.id))?.page.fixed).toBe(true)
    expect((await listOfficePages()).find((p) => p.href === '/legal/terms')?.fixed).toBe(true)
    const refused = await as('assistant', () => savePageAction(null, form({ id: about.id, version: about.version, value: JSON.stringify(about.published), intent: 'publish' })))
    expect(refused).toMatchObject({ ok: false, message: 'Only managers and owners can do this.' })
  })

  it('unpublishes Credits once no page links to it, naming the photographs still in use, and publishes it again', async () => {
    const credits = await pageRow('/credits')
    const editor = await loadPageEditor(credits.id)
    expect(editor?.linkedFrom.map((p) => p.label)).toEqual(['Terms of sale (page)'])
    expect(editor?.credited).toEqual(expect.arrayContaining(['Folded shirts on shelves']))
    expect((await as('manager', () => unpublishPageAction(null, form({ id: credits.id, version: credits.version })))).message).toMatch(/^\/credits cannot be unpublished while Terms of sale/)
    const terms = await pageRow('/legal/terms')
    const unlinked = JSON.parse(JSON.stringify(terms.published).replace('[Credits](/credits)', 'Credits'))
    expect(await as('manager', () => savePageAction(null, form({ id: terms.id, version: terms.version, value: JSON.stringify(unlinked), intent: 'publish' })))).toMatchObject({ ok: true })
    expect(await as('manager', () => unpublishPageAction(null, form({ id: credits.id, version: credits.version })))).toMatchObject({ ok: true })
    expect(await getPage('/credits')).toBeNull()
    expect((await as('owner', () => removePageAction(null, form({ id: credits.id, version: credits.version + 1 })))).ok).toBe(false)
    expect(await as('manager', () => savePageAction(null, form({ id: credits.id, version: credits.version + 1, value: JSON.stringify(credits.published), intent: 'publish' })))).toMatchObject({ ok: true })
    expect((await getPage('/credits'))?.title).toBe('Credits')
  })

  it('sets Last updated to the day a page is published when asked, and leaves it alone otherwise', async () => {
    const terms = await pageRow('/legal/terms')
    const value = JSON.stringify({ ...(terms.published as object), updated: '2026-01-02' })
    const send = (version: number, more: Record<string, string>) => as('manager', () => savePageAction(null, form({ id: terms.id, version, value, ...more })))
    // A draft keeps the date as it was typed.
    expect(await send(terms.version, { intent: 'draft', dateToday: 'on' })).toMatchObject({ ok: true })
    expect((await pageRow('/legal/terms')).draft).toMatchObject({ updated: '2026-01-02' })
    expect(await send(terms.version + 1, { intent: 'publish' })).toMatchObject({ ok: true })
    expect((await getPage('/legal/terms'))?.updated).toBe('2026-01-02')
    expect(await send(terms.version + 2, { intent: 'publish', dateToday: 'on' })).toMatchObject({ ok: true, value: { updated: istDay() } })
    expect((await getPage('/legal/terms'))?.updated).toBe(istDay())
    // Scheduled: the day it will be published.
    expect(await send(terms.version + 3, { intent: 'schedule', publishAt: '2030-03-04T10:00', dateToday: 'on' })).toMatchObject({ ok: true })
    expect((await pageRow('/legal/terms')).draft).toMatchObject({ updated: '2030-03-04' })
    expect(await as('manager', () => discardPageDraftAction(null, form({ id: terms.id, version: terms.version + 4 })))).toMatchObject({ ok: true })
  })

  it('never says a page was updated on a day to come: its date moves with the time it is published', async () => {
    const at = (await pageRow('/legal/terms')).id
    /** What the editor sends: the words as it holds them, with the date it was given. */
    let words: { updated?: string } = (await pageRow('/legal/terms')).published as object
    const send = async (more: Record<string, string>) => {
      const { version } = await pageRow('/legal/terms')
      const result = await as('manager', () => savePageAction(null, form({ id: at, version, value: JSON.stringify(words), ...more })))
      expect(result).toMatchObject({ ok: true })
      const { value } = result as { value?: { updated?: string } }
      if (value) words = { ...words, updated: value.updated }
      return value?.updated
    }
    words = { ...words, updated: '2026-01-02' }
    // Scheduled with the date asked for, the time then moved, and published today after all.
    expect(await send({ intent: 'schedule', publishAt: '2030-03-04T10:00', dateToday: 'on' })).toBe('2030-03-04')
    expect(await send({ intent: 'schedule', publishAt: '2030-03-09T10:00' })).toBe('2030-03-09')
    expect(await send({ intent: 'schedule', publishAt: '2030-02-20T10:00' })).toBe('2030-02-20')
    const { version } = await pageRow('/legal/terms')
    expect(await as('manager', () => unschedulePageAction(null, form({ id: at, version })))).toMatchObject({ ok: true })
    expect(await send({ intent: 'publish' })).toBe(istDay())
    expect((await getPage('/legal/terms'))?.updated).toBe(istDay())
    // A page dated today, to be published later: that day. One left at an older date keeps it.
    expect(await send({ intent: 'schedule', publishAt: '2030-03-04T10:00' })).toBe('2030-03-04')
    words = { ...words, updated: '2026-01-02' }
    expect(await send({ intent: 'schedule', publishAt: '2030-03-05T10:00' })).toBeUndefined()
    expect((await pageRow('/legal/terms')).draft).toMatchObject({ updated: '2026-01-02' })
  })

  it('refuses words the shop cannot show, each beside its section, and saves nothing', async () => {
    const delivery = await pageRow('/help/delivery')
    const document = delivery.published as { blocks: Block[] }
    const bad = {
      ...document,
      blocks: [{ type: 'h2', text: 'Express for {{expressFee}}', id: 'express-fee' }, { type: 'p', text: '[Our sizes](/help/sizing)' }, { type: 'p', text: 'Within {{returnWindow}} days.', shownWhen: [] }, { type: 'p', text: 'See [our sizes](our sizes) first.' }, ...document.blocks],
    }
    const result = await as('manager', () => savePageAction(null, form({ id: delivery.id, version: delivery.version, value: JSON.stringify(bad), intent: 'publish' })))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.fieldErrors?.['blocks.2.shownWhen']).toBe('Choose at least one: Women and men, Women only or Men only.')
    const second = await as('manager', () => savePageAction(null, form({ id: delivery.id, version: delivery.version, value: JSON.stringify({ ...bad, blocks: bad.blocks.map((b, i) => (i === 2 ? { type: 'p', text: 'Within {{returnWindow}} days.' } : b)) }), intent: 'publish' })))
    expect(second.ok).toBe(false)
    if (second.ok) return
    expect(Object.keys(second.fieldErrors ?? {})).toEqual(expect.arrayContaining(['blocks.0.text', 'blocks.1.text', 'blocks.2.text']))
    expect(second.fieldErrors?.['blocks.3.text']).toBe('“[our sizes](our sizes)” is not recognised as a link. Please remove it and use Add link.')
    expect((await pageRow('/help/delivery')).version).toBe(delivery.version)
  })

  it('keeps an unfinished draft: a title and an address are enough, and publishing asks for the rest', async () => {
    const unfinished = { title: 'Diwali delivery dates', description: '', blocks: [{ type: 'p', text: 'See [the new page](/help/not-yet).' }, { type: 'image', src: '', alt: '' }] }
    const send = (value: object, fields: Record<string, string | number>) => as('manager', () => savePageAction(null, form({ ...fields, value: JSON.stringify(value) })))
    const untitled = await send({ ...unfinished, title: ' ' }, { section: 'help', slug: 'diwali-dates', version: 0, intent: 'draft' })
    expect(untitled).toMatchObject({ ok: false, fieldErrors: { title: 'Enter a title to save the draft.' } })
    // Publishing an unfinished new page refuses it whole: no draft is left behind.
    const early = await send(unfinished, { section: 'help', slug: 'diwali-dates', version: 0, intent: 'publish' })
    expect(early.ok).toBe(false)
    expect(await pageRow('/help/diwali-dates')).toBeUndefined()

    const added = await send(unfinished, { section: 'help', slug: 'diwali-dates', version: 0, intent: 'draft' })
    expect(added).toMatchObject({ ok: true, message: 'Page /help/diwali-dates added as a draft. Some details are still needed before it can be published.' })
    if (!added.ok) return
    expect((await loadPageEditor(added.id!))?.page.value).toEqual(unfinished)
    expect(await as('manager', () => savePageAction(null, form({ id: added.id!, version: 1, value: JSON.stringify(unfinished), intent: 'publish' })))).toMatchObject({ ok: false, fieldErrors: { 'blocks.1.src': 'Choose a photograph.' } })

    // An address of a kind the shop never links to stays out, and so does anything that is not the editor's.
    const unsafe = await send({ ...unfinished, blocks: [{ type: 'p', text: 'See [this](javascript:alert(1)).' }], actions: [{ label: 'Shop', href: '//other.example' }] }, { id: added.id!, version: 1, intent: 'draft' })
    expect(unsafe.ok).toBe(false)
    if (!unsafe.ok) expect(Object.keys(unsafe.fieldErrors ?? {}).sort()).toEqual(['actions.0.href', 'blocks.0.text'])
    expect(await send({ ...unfinished, blocks: 'none' }, { id: added.id!, version: 1, intent: 'draft' })).toMatchObject({ ok: false, message: 'The form was not submitted completely. Please reload the page and try again.' })
    expect((await pageRow('/help/diwali-dates')).version).toBe(1)
    await as('manager', () => removePageAction(null, form({ id: added.id!, version: 1 })))
  })
})

describe('a page or story duplicated', () => {
  it('is a draft of the words saved last at an address of its own, whatever the original is', async () => {
    const original = await pageRow('/help/delivery')
    const copied = await as('manager', () => duplicatePageAction(null, form({ id: original.id })))
    expect(copied).toMatchObject({ ok: true, href: '/help/delivery-copy', message: 'Page duplicated as a draft at /help/delivery-copy.' })
    const copy = await pageRow('/help/delivery-copy')
    expect(copy).toMatchObject({ status: 'draft', fixed: false, published: null })
    expect(copy.draft).toEqual({ ...(original.published as Record<string, unknown>), title: `${(original.published as { title: string }).title} (copy)` })
    // The copy of a copy is the next copy of the original.
    expect(await as('manager', () => duplicatePageAction(null, form({ id: copy.id })))).toMatchObject({ ok: true, href: '/help/delivery-copy-2' })
    expect(await as('assistant', () => duplicatePageAction(null, form({ id: original.id })))).toMatchObject({ ok: false })
    expect(await as('manager', () => duplicatePageAction(null, form({ id: 99999 })))).toMatchObject({ ok: false, message: expect.stringContaining('could not be found') })

    const [story] = await listOfficeStories()
    const told = await as('manager', () => duplicateStoryAction(null, form({ id: story!.id })))
    expect(told).toMatchObject({ ok: true, slug: `${story!.slug}-copy` })
    // Every fixed page can be copied too, About among them.
    for (const page of (await listOfficePages()).filter((p) => p.fixed)) expect(await as('owner', () => duplicatePageAction(null, form({ id: page.id })))).toMatchObject({ ok: true })
    expect(await as('owner', () => editorTitle('page', String(copy.id)))).toMatch(/\(copy\)$/)
    expect(await asBrowser(newBrowser(), () => editorTitle('page', String(copy.id)))).toBeNull()
    await loadStartingContent(db, { reset: true })
  })
})

describe('versions and what was removed', () => {
  it('marks the versions held now, whatever their number, and reads the older ones by page', async () => {
    const doc = (n: number) => ({ ...care, title: `Wash guide ${n}` })
    const save = async (n: number, id: number, version: number, intent: string) => {
      const result = await as('manager', () => savePageAction(null, form({ id, version, value: JSON.stringify(doc(n)), intent })))
      if (!result.ok) throw new Error(result.message)
      return result.version
    }
    const added = await as('manager', () => savePageAction(null, form({ section: 'help', slug: 'wash-guide', version: 0, value: JSON.stringify(doc(1)), intent: 'publish' })))
    if (!added.ok) throw new Error(added.message)
    const id = added.id!
    let version = await save(2, id, added.version, 'draft')
    const marks = async () => (await pageHistory(id)).filter((r) => r.holds).map((r) => [r.version, r.holds, r.current])
    expect(await marks()).toEqual([[version, 'draft', true], [added.version, 'shop', false]])
    // A draft discarded leaves the published words as the ones held, though a later number is stored.
    expect((await as('manager', () => discardPageDraftAction(null, form({ id, version })))).ok).toBe(true)
    expect(await marks()).toEqual([[added.version, 'shop', true]])

    version += 1
    for (let n = 3; n < 56; n++) version = await save(n, id, version, 'draft')
    const latest = await as('assistant', async () => pageHistory(id))
    expect(latest).toHaveLength(50)
    const older = await as('assistant', () => olderVersionsAction('page', String(id), latest.at(-1)!.id))
    expect(older.ok && older.rows.map((r) => r.version).at(-1)).toBe(1)
    expect(older.ok && older.rows.find((r) => r.mark)?.mark).toBe('In the shop')
    expect(await as('assistant', () => olderVersionsAction('document', 'nothing', 5))).toMatchObject({ ok: false })
  })

  it('lists a removed page and brings it back as a draft with its history, at its address', async () => {
    const out = await pageRow('/help/wash-guide')
    expect((await as('manager', () => unpublishPageAction(null, form({ id: out.id, version: out.version })))).ok).toBe(true)
    const row = await pageRow('/help/wash-guide')
    expect((await as('manager', () => removePageAction(null, form({ id: row.id, version: row.version })))).ok).toBe(true)
    expect((await removedItems('page')).find((item) => item.id === row.id)).toMatchObject({ href: '/help/wash-guide', title: 'Wash guide 55', by: 'Arjun Shah' })
    expect(await as('assistant', () => bringBackAction(null, form({ kind: 'page', id: row.id })))).toMatchObject({ ok: false })
    // Another page has taken the address meanwhile.
    const other = await as('manager', () => savePageAction(null, form({ section: 'help', slug: 'wash-guide', version: 0, value: JSON.stringify(care), intent: 'draft' })))
    expect(await as('manager', () => bringBackAction(null, form({ kind: 'page', id: row.id })))).toMatchObject({ ok: false, message: expect.stringContaining('Another page now has the web address /help/wash-guide.') })
    if (other.ok) await as('manager', () => removePageAction(null, form({ id: other.id!, version: other.version })))

    expect(await as('manager', () => bringBackAction(null, form({ kind: 'page', id: row.id })))).toMatchObject({ ok: true, id: row.id, message: 'Wash guide 55 is a draft again. Publish it to show it in the shop.' })
    const back = await pageRow('/help/wash-guide')
    expect(back).toMatchObject({ id: row.id, status: 'draft', published: null, version: row.version + 1, draft: { title: 'Wash guide 55' } })
    expect((await pageHistory(row.id))[0]).toMatchObject({ note: 'Restored after it was removed', holds: 'draft', current: true })
    expect((await removedItems('page')).some((item) => item.id === row.id)).toBe(false)
    expect(await as('manager', () => bringBackAction(null, form({ kind: 'page', id: row.id })))).toMatchObject({ ok: false })
    await as('manager', () => removePageAction(null, form({ id: row.id, version: back.version })))
  })

  it('brings a page back with the words it had when it was removed: its draft, else what was published, never a draft discarded before', async () => {
    const doc = (title: string) => JSON.stringify({ ...care, title })
    const add = async (slug: string) => {
      const added = await as('manager', () => savePageAction(null, form({ section: 'help', slug, version: 0, value: doc('Published words'), intent: 'publish' })))
      if (!added.ok) throw new Error(added.message)
      const saved = await as('manager', () => savePageAction(null, form({ id: added.id!, version: added.version, value: doc('Draft words'), intent: 'draft' })))
      if (!saved.ok) throw new Error(saved.message)
      return { id: added.id!, version: saved.version }
    }
    const restored = async (id: number) => {
      expect(await as('manager', () => bringBackAction(null, form({ kind: 'page', id })))).toMatchObject({ ok: true })
      const [row] = await db.select().from(contentPages).where(eq(contentPages.id, id))
      return row!
    }
    const remove = async (id: number, version: number) => expect(await as('manager', () => removePageAction(null, form({ id, version })))).toMatchObject({ ok: true })

    const discarded = await add('words-discarded')
    expect((await as('manager', () => discardPageDraftAction(null, form(discarded)))).ok).toBe(true)
    await remove(discarded.id, discarded.version + 1)
    expect((await removedItems('page'))[0]).toMatchObject({ id: discarded.id, title: 'Published words' })
    const back = await restored(discarded.id)
    expect(back).toMatchObject({ version: discarded.version + 3, draft: { title: 'Published words' } })
    // The discarded draft stays in the history, where it can still be restored.
    expect((await pageHistory(discarded.id)).slice(0, 3).map((r) => [r.version, r.state, r.note])).toEqual([
      [discarded.version + 3, 'draft', 'Restored after it was removed'],
      [discarded.version + 2, 'published', 'Kept when it was removed'],
      [discarded.version, 'draft', null],
    ])

    // A draft waiting is what comes back, though the newest version may be one of the published words (a link in them followed a page that moved).
    const waiting = await add('words-waiting')
    await db.insert(contentRevisions).values({ kind: 'page', ref: String(waiting.id), version: waiting.version, snapshot: { ...care, title: 'Published words' }, state: 'published', note: 'Links to /a now open /b' })
    await remove(waiting.id, waiting.version)
    expect(await restored(waiting.id)).toMatchObject({ draft: { title: 'Draft words' } })
    // Its newest version holds its words already: removing it again keeps no other.
    const versions = (await pageHistory(waiting.id)).length
    await remove(waiting.id, waiting.version + 2)
    expect(await pageHistory(waiting.id)).toHaveLength(versions)

    // Removed before its words were kept with it: the log says that the newest version was a draft discarded.
    const earlier = await add('words-removed-earlier')
    expect((await as('manager', () => discardPageDraftAction(null, form(earlier)))).ok).toBe(true)
    const [manager] = await db.select({ id: staff.id }).from(staff).where(eq(staff.email, EMAIL.manager))
    await db.delete(contentPages).where(eq(contentPages.id, earlier.id))
    await db.insert(staffActions).values({ staffId: manager!.id, action: 'page.removed', entity: 'page', entityId: '/help/words-removed-earlier', detail: { id: earlier.id, version: earlier.version + 1, title: 'Published words' } })
    expect(await restored(earlier.id)).toMatchObject({ version: earlier.version + 2, draft: { title: 'Published words' } })
    for (const { id } of [discarded, waiting, earlier]) {
      const [row] = await db.select().from(contentPages).where(eq(contentPages.id, id))
      if (row) await remove(id, row.version)
    }
  })

  it('brings a removed story back the same way', async () => {
    const [row] = await db.select().from(journalStories).where(eq(journalStories.slug, 'oxford-poplin-or-linen'))
    const added = await as('manager', () => saveStoryAction(null, form({ slug: 'a-story-to-remove', version: 0, value: JSON.stringify(row!.published), intent: 'draft' })))
    if (!added.ok) throw new Error(added.message)
    expect((await as('manager', () => removeStoryAction(null, form({ id: added.id!, version: added.version })))).ok).toBe(true)
    expect((await removedItems('story'))[0]).toMatchObject({ id: added.id, href: '/journal/a-story-to-remove' })
    expect(await as('manager', () => bringBackAction(null, form({ kind: 'story', id: added.id! })))).toMatchObject({ ok: true })
    const [back] = await db.select().from(journalStories).where(eq(journalStories.id, added.id!))
    expect(back).toMatchObject({ slug: 'a-story-to-remove', status: 'draft', storyDate: row!.storyDate })
    await as('manager', () => removeStoryAction(null, form({ id: back!.id, version: back!.version })))
  })

  it('brings back a story whose draft had no date yet, listed by today until it has one', async () => {
    const [row] = await db.select().from(journalStories).where(eq(journalStories.slug, 'oxford-poplin-or-linen'))
    const added = await as('manager', () => saveStoryAction(null, form({ slug: 'a-story-without-a-date', version: 0, value: JSON.stringify({ ...(row!.published as object), date: '' }), intent: 'draft' })))
    if (!added.ok) throw new Error(added.message)
    expect((await as('manager', () => removeStoryAction(null, form({ id: added.id!, version: added.version })))).ok).toBe(true)
    expect(await as('manager', () => bringBackAction(null, form({ kind: 'story', id: added.id! })))).toMatchObject({ ok: true })
    const [back] = await db.select().from(journalStories).where(eq(journalStories.id, added.id!))
    expect(back).toMatchObject({ status: 'draft', storyDate: istDay(), draft: { date: '' } })
    await as('manager', () => removeStoryAction(null, form({ id: back!.id, version: back!.version })))
  })
})

describe('the shop reads the stored pages as the shop sells', () => {
  it('shows the starting pages as the men-only shop sells, and never a part an older database keeps for women', async () => {
    const guide = (await getPage('/help/size-guide'))!
    expect(guide.blocks.filter((b) => b.type === 'h2').map((b) => (b as { text: string }).text)).toEqual(['Shirt sizes', 'How to measure', 'Size assistance'])
    expect(textOf(guide)).not.toMatch(/\b(women|bust)\b/i)
    expect(textOf((await getPage('/legal/cookies'))!)).not.toMatch(/Women or Men/)

    // The size guide as a database from the two-sided shop may keep it: parts and wording for each side.
    const row = await pageRow('/help/size-guide')
    const stored = row.published as ReturnType<typeof pageDocumentOf>
    const older = {
      ...stored,
      descriptionOneSide: { women: 'Women’s sizes and how to measure.', men: 'Shirt sizes from S to 3XL, and how to measure.' },
      blocks: [
        { type: 'h2', text: 'Women’s clothing', id: 'women', shownWhen: ['both', 'women'] },
        { type: 'p', text: 'Bust: around the fullest part.', shownWhen: ['women'] },
        { type: 'p', text: 'Each shirt also has its own measurements on its page.', shownWhen: ['men'] },
        ...stored.blocks,
      ],
    }
    await db.update(contentPages).set({ published: older }).where(eq(contentPages.href, '/help/size-guide'))
    try {
      const shown = (await getPage('/help/size-guide'))!
      expect(textOf(shown)).not.toMatch(/Women’s clothing|Bust/)
      expect(textOf(shown)).toContain('Each shirt also has its own measurements on its page.')
      expect(shown.description).toBe('Shirt sizes from S to 3XL, and how to measure.')
    } finally {
      await db.update(contentPages).set({ published: row.published }).where(eq(contentPages.href, '/help/size-guide'))
    }
  })

  it('gives each stored page and story the starting words with the facts filled in', async () => {
    for (const starting of startingPages()) {
      const page = (await getPage(starting.href))!
      expect(page.title).not.toMatch(/\{\{/)
      expect(textOf(page)).not.toMatch(/\{\{|\}\}/)
    }
    expect((await listStories()).map((s) => s.slug)).toEqual(startingStories().map((s) => s.slug))
    expect((await getDocument('journal.index')).title).toBe('Journal')
  })
})

describe('Site, Journal: a story added, published and removed through the actions', () => {
  it('adds a story as a draft, publishes it onto the journal, and lets it go once nothing offers it', async () => {
    const base = startingStories().find((s) => s.slug === 'caring-for-cotton-and-linen')!.document
    const value = { ...base, title: 'A shirt for the monsoon', date: '2026-10-30', productSlugs: ['the-linen-shirt'], readNext: 'caring-for-cotton-and-linen' }
    expect((await as('assistant', () => saveStoryAction(null, form({ slug: 'monsoon-shirt', version: 0, value: JSON.stringify(value), intent: 'draft' })))).ok).toBe(false)

    const added = await as('manager', () => saveStoryAction(null, form({ slug: 'monsoon-shirt', version: 0, value: JSON.stringify(value), intent: 'draft' })))
    expect(added).toMatchObject({ ok: true, slug: 'monsoon-shirt', version: 1 })
    if (!added.ok) return
    expect(await getStory('monsoon-shirt')).toBeNull()
    expect((await listOfficeStories())[0]).toMatchObject({ slug: 'monsoon-shirt', status: 'draft', updatedBy: 'Arjun Shah', category: 'Care', side: 'both' })

    const published = await as('manager', () => saveStoryAction(null, form({ id: added.id!, version: 1, value: JSON.stringify(value), intent: 'publish' })))
    expect(published).toMatchObject({ ok: true, message: 'Story published.' })
    expect((await listStories())[0]!.slug).toBe('monsoon-shirt')
    expect((await getStory('monsoon-shirt'))?.productSlugs).toEqual(['the-linen-shirt'])
    const paths = await readEditorialPathsWithSides()
    expect(paths).toContainEqual({ path: '/journal/monsoon-shirt', side: null })
    expect(paths).toContainEqual({ path: '/journal/how-a-shirt-should-fit', side: 'men' })

    const editor = await loadStoryEditor(added.id!)
    expect(editor?.products['the-linen-shirt']?.name).toBe('The Linen Shirt')
    expect(editor?.stories.map((s) => s.slug)).not.toContain('monsoon-shirt')
    expect(editor?.state).toBe('men')

    expect((await as('manager', () => unpublishStoryAction(null, form({ id: added.id!, version: 2 })))).ok).toBe(true)
    expect(await getStory('monsoon-shirt')).toBeNull()
    expect((await as('manager', () => removeStoryAction(null, form({ id: added.id!, version: 3 })))).ok).toBe(true)
    expect(await db.select().from(journalStories).where(eq(journalStories.slug, 'monsoon-shirt'))).toEqual([])
  })

  it('refuses a save over a newer version, restores an older version as the draft, and keeps a story another links to from being removed for good', async () => {
    const base = startingStories().find((s) => s.slug === 'caring-for-cotton-and-linen')!.document
    const first = { ...base, title: 'Ironing a linen shirt', date: '2026-10-29', productSlugs: [], readNext: 'caring-for-cotton-and-linen' }
    const added = await as('owner', () => saveStoryAction(null, form({ slug: 'ironing-a-linen-shirt', version: 0, value: JSON.stringify(first), intent: 'publish' })))
    expect(added).toMatchObject({ ok: true, slug: 'ironing-a-linen-shirt', message: 'Story added and published.' })
    if (!added.ok) return
    const id = added.id!
    const [row] = await db.select().from(journalStories).where(eq(journalStories.id, id))
    const at = row!.version

    // A draft stays off the journal.
    const saved = await as('owner', () => saveStoryAction(null, form({ id, version: at, value: JSON.stringify({ ...first, title: 'Ironing a linen shirt quickly' }), intent: 'draft' })))
    expect(saved).toMatchObject({ ok: true, version: at + 1, message: 'Story draft saved. Publish it to update the journal.' })
    expect((await getStory('ironing-a-linen-shirt'))?.title).toBe('Ironing a linen shirt')

    // Someone who opened the story before that save is refused, with who saved it.
    const late = await as('manager', () => saveStoryAction(null, form({ id, version: at, value: JSON.stringify({ ...first, title: 'Mending' }), intent: 'publish' })))
    expect(late).toMatchObject({ ok: false, conflict: true })
    expect(late.message).toMatch(/^Priya Nair saved this at .*\. Open the latest version to see their changes\.$/)
    expect((await getStory('ironing-a-linen-shirt'))?.title).toBe('Ironing a linen shirt')

    // The first version comes back as the draft, its words handed to the editor.
    const oldest = (await storyHistory(id)).at(-1)!
    const restored = await as('manager', () => restoreStoryAction(null, form({ id, version: at + 1, revision: oldest.id })))
    expect(restored).toMatchObject({ ok: true, version: at + 2, message: `Version ${oldest.version} restored as a draft. Publish it to update the journal.` })
    if (restored.ok) expect((restored.value as { title: string }).title).toBe('Ironing a linen shirt')
    expect((await as('assistant', () => restoreStoryAction(null, form({ id, version: at + 2, revision: oldest.id })))).ok).toBe(false)

    // While another story links to it, it can leave the journal but not go for good; the refusal says where.
    const [care] = await db.select().from(journalStories).where(eq(journalStories.slug, 'caring-for-cotton-and-linen'))
    const offering = await as('manager', () => saveStoryAction(null, form({ id: care!.id, version: care!.version, value: JSON.stringify({ ...(care!.published as object), readNext: 'ironing-a-linen-shirt', blocks: [{ type: 'p', text: 'Read [how to iron linen](/journal/ironing-a-linen-shirt).' }] }), intent: 'publish' })))
    expect(offering.ok).toBe(true)
    const refused = await as('manager', () => removeStoryAction(null, form({ id, version: at + 2 })))
    expect(refused).toMatchObject({ ok: false })
    expect(refused.message).toBe('This story cannot be removed while Caring for cotton and linen (journal story) links to it or features it. Update those first.')
    expect(await getStory('ironing-a-linen-shirt')).not.toBeNull()

    // Caring for cotton and linen reads as it started; then the new one can go.
    const [careNow] = await db.select().from(journalStories).where(eq(journalStories.slug, 'caring-for-cotton-and-linen'))
    expect((await as('manager', () => saveStoryAction(null, form({ id: care!.id, version: careNow!.version, value: JSON.stringify(care!.published), intent: 'publish' })))).ok).toBe(true)
    expect((await as('manager', () => removeStoryAction(null, form({ id, version: at + 2 })))).ok).toBe(true)
    expect(await getStory('ironing-a-linen-shirt')).toBeNull()
    const audit = await db.select({ action: staffActions.action }).from(staffActions).where(and(eq(staffActions.entity, 'story'), eq(staffActions.entityId, 'ironing-a-linen-shirt')))
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(['story.created', 'story.published', 'story.draft_saved', 'story.restored', 'story.removed']))
  })

  it('keeps the journal page’s words as a draft until published', async () => {
    const [row] = await db.select().from(siteDocuments).where(eq(siteDocuments.key, 'journal.index'))
    const value = { ...(row!.published as Record<string, string>), intro: 'How our shirts are made, worn and washed.' }
    const saved = await as('manager', () => saveDocumentAction(null, form({ key: 'journal.index', version: row!.version, value: JSON.stringify(value), intent: 'draft' })))
    expect(saved.ok).toBe(true)
    expect((await getDocument('journal.index')).intro).toBe('Practical advice on choosing the right fit and fabric, and caring for your clothes.')
    const published = await as('manager', () => saveDocumentAction(null, form({ key: 'journal.index', version: row!.version + 1, value: JSON.stringify(value), intent: 'publish' })))
    expect(published.ok).toBe(true)
    expect((await getDocument('journal.index')).intro).toBe('How our shirts are made, worn and washed.')
    // Back to the starting words.
    expect((await as('manager', () => saveDocumentAction(null, form({ key: 'journal.index', version: row!.version + 2, value: JSON.stringify(row!.published), intent: 'publish' })))).ok).toBe(true)
  })
})

describe('a campaign page', () => {
  const edit = {
    title: 'The Diwali edit',
    description: 'Shirts for the festival season: Oxford, poplin and linen in the colours of the evening, delivered across India in time for Diwali.',
    intro: 'Shirts for the evenings ahead.',
    hero: { src: '/images/editorial/linen-shirts-on-wooden-hangers.jpg', width: 1600, height: 1067, alt: 'Pale linen shirts on wooden hangers along a rail' },
    actions: [{ label: 'Shop new arrivals', href: '/men/new-in' }],
    blocks: [
      { type: 'p', text: 'Every shirt here is **in stock** and _ready to send_.' },
      { type: 'products', title: 'New this month', from: 'newest', slugs: [], collection: 'new-in', count: 4 },
      { type: 'button', label: 'See how we deliver', href: '/help/delivery' },
      { type: 'button', label: 'Our workshop', href: '/about/workshop' },
    ],
  }

  it('opens at /offers/ with its photograph, its sections and only the buttons that lead somewhere, and is added to the footer and the menu with one press', async () => {
    expect((await as('manager', () => savePageAction(null, form({ section: 'house', slug: 'workshop', version: 0, value: JSON.stringify({ ...care, title: 'Our workshop' }), intent: 'draft' })))).ok).toBe(true)
    const added = await as('manager', () => savePageAction(null, form({ section: 'offers', slug: 'the-diwali-edit', version: 0, value: JSON.stringify(edit), intent: 'publish' })))
    expect(added).toMatchObject({ ok: true, href: '/offers/the-diwali-edit' })
    if (!added.ok) return
    // The page about the workshop is a draft: noted, never refused, and its button waits for it.
    expect(added.notes?.map((note) => note.path)).toContain('blocks.3.href')
    const page = (await getPage('/offers/the-diwali-edit'))!
    expect(page).toMatchObject({ section: 'offers', hero: { src: edit.hero.src }, actions: edit.actions })
    expect(page.blocks.map((block) => block.type)).toEqual(['p', 'products', 'button'])
    expect(await readEditorialPaths()).toContain('/offers/the-diwali-edit')

    // Nothing links to it yet; the editor offers both menus.
    const row = await pageRow('/offers/the-diwali-edit')
    expect((await listOfficePages()).find((p) => p.id === row.id)?.unlinked).toBe(true)
    expect((await loadPageEditor(row.id))?.addTo).toEqual(['footer', 'menu'])
    expect((await as('assistant', () => linkPageAction(null, form({ id: row.id, place: 'menu' })))).ok).toBe(false)
    expect(await as('manager', () => linkPageAction(null, form({ id: row.id, place: 'footer' })))).toMatchObject({ ok: true, message: 'Added to the footer as “The Diwali edit”. Move or rename the link in Menus and footer.' })
    expect(await as('manager', () => linkPageAction(null, form({ id: row.id, place: 'menu' })))).toMatchObject({ ok: true })
    expect(await as('manager', () => linkPageAction(null, form({ id: row.id, place: 'menu' })))).toMatchObject({ ok: true, message: 'This page is already in the menu.' })
    const linked = async () => {
      const { menus } = await getSettings()
      return [menus.nav.men.some((l) => l.href === row.href), menus.footer.columns.some((c) => c.links.some((l) => l.href === row.href))]
    }
    expect(await linked()).toEqual([true, true])
    expect((await listOfficePages()).find((p) => p.id === row.id)?.unlinked).toBe(false)
    expect((await loadPageEditor(row.id))?.addTo).toEqual([])

    // Taken off the shop, its links leave the menus and wait in them for its return.
    expect((await as('manager', () => unpublishPageAction(null, form({ id: row.id, version: row.version })))).ok).toBe(true)
    expect(await linked()).toEqual([false, false])
    expect((await linkChoices()).find((choice) => choice.href === row.href)).toMatchObject({ name: 'The Diwali edit', group: 'Pages', off: 'unpublished' })
    expect((await readDocument('settings.menus')).value.nav.men.some((l) => l.href === row.href)).toBe(true)
    expect(await as('manager', () => linkPageAction(null, form({ id: row.id, place: 'footer' })))).toMatchObject({ ok: false, message: 'Publish the page first, then add a link to it.' })
  })
})

describe('a row of the newest products', () => {
  it('shows those of every collection the editor offers: All products, hidden or shown, holds the whole shop', async () => {
    const row = (collection: string) => listProducts(productsFilter({ type: 'products', from: 'newest', slugs: [], collection, count: 8 }))
    const newest = (await listProducts({ side: 'men', sort: 'new', limit: 8 })).map((product) => product.slug)
    expect(newest).toHaveLength(8)
    expect((await linkChoices()).find((choice) => choice.href === '/men/all')).toMatchObject({ group: 'Collections', off: 'hidden' })
    expect((await row('all')).map((product) => product.slug)).toEqual(newest)
    expect((await as('manager', () => setCollectionHiddenAction(null, form({ slug: 'all', hidden: 'false' })))).ok).toBe(true)
    expect((await row('all')).map((product) => product.slug)).toEqual(newest)
    for (const choice of (await linkChoices()).filter((one) => one.group === 'Collections' && !one.off)) expect(await row(choice.href.split('/').at(-1)!), choice.name).not.toEqual([])
    expect((await as('manager', () => setCollectionHiddenAction(null, form({ slug: 'all', hidden: 'true' })))).ok).toBe(true)
  })
})

describe('the journal’s own choices', () => {
  const save = async (change: Record<string, unknown>) => {
    const { value, info } = await readDocument('journal.index')
    return as('manager', () => saveDocumentAction(null, form({ key: 'journal.index', version: info.version, value: JSON.stringify({ ...value, ...change }), intent: 'publish' })))
  }

  it('turn it off with its stories and every link to them, and on again', async () => {
    const before = (await listStories()).map((s) => s.slug)
    const stored = await save({ shown: false })
    expect(stored.ok).toBe(true)
    expect(tagsExpired()).toEqual(expect.arrayContaining(['site:doc:journal.index', 'site:stories']))
    expect(await listStories()).toEqual([])
    expect((await listStories({ whileOff: true })).map((s) => s.slug)).toEqual(before)
    expect((await readEditorialPaths()).filter((path) => path.startsWith('/journal'))).toEqual([])
    expect(JSON.stringify((await getSettings()).menus)).not.toContain('"/journal"')
    expect((await linkChoices()).filter((choice) => choice.group === 'Journal' && !choice.off)).toEqual([])
    // Saving words that link to it is still allowed while it is off.
    expect((await readDocument('settings.menus')).value.footer.columns.some((c) => c.links.some((l) => l.href === '/journal'))).toBe(true)

    expect((await save({ shown: true })).ok).toBe(true)
    expect((await listStories()).map((s) => s.slug)).toEqual(before)
    expect(JSON.stringify((await getSettings()).menus)).toContain('"/journal"')
  })

  it('hold the kinds of story, and a story needs no Read next', async () => {
    expect(await save({ kinds: ['Fit', 'Fit'] })).toMatchObject({ ok: false, fieldErrors: { 'kinds.1': 'This category is already in the list.' } })
    expect((await save({ kinds: ['Fit', 'Fabric', 'Style'] })).ok).toBe(true)
    const base = { ...startingStories()[0]!.document, readNext: undefined }
    const added = await as('manager', () => saveStoryAction(null, form({ slug: 'dressing-for-a-wedding', version: 0, value: JSON.stringify({ ...base, title: 'Dressing for a wedding', category: 'Style' }), intent: 'publish' })))
    expect(added).toMatchObject({ ok: true })
    if (!added.ok) return
    expect(await getStory('dressing-for-a-wedding')).toMatchObject({ category: 'Style' })
    const editor = await loadStoryEditor(added.id!)
    expect(editor).toMatchObject({ kinds: ['Fit', 'Fabric', 'Style'], journalShown: true })
    // A story of a kind since taken off the list keeps it.
    expect((await save({ kinds: ['Fit', 'Fabric', 'Care'] })).ok).toBe(true)
    expect((await getStory('dressing-for-a-wedding'))?.category).toBe('Style')
    expect((await as('manager', () => removeStoryAction(null, form({ id: added.id!, version: added.version! })))).ok).toBe(true)
  })

  it('are read from a row stored before there were any', async () => {
    const [row] = await db.select().from(siteDocuments).where(eq(siteDocuments.key, 'journal.index'))
    const { title, description, intro } = row!.published as Record<string, unknown>
    await db.update(siteDocuments).set({ published: { title, description, intro } }).where(eq(siteDocuments.key, 'journal.index'))
    expect(await getDocument('journal.index')).toMatchObject({ shown: true, kinds: ['Fit', 'Fabric', 'Care'] })
    await db.update(siteDocuments).set({ published: row!.published }).where(eq(siteDocuments.key, 'journal.index'))
  })
})

describe('a staff preview shows what customers get', () => {
  /** What a preview gives the shop's own component inside its frame, or the shop's page gives it: read, not drawn. */
  type Drawn = ReactElement<Record<string, unknown>>
  const frameOf = async (preview: ReactElement) => {
    const { type, props } = (preview as ReactElement<{ children: Drawn }>).props.children
    return as('assistant', () => (type as (given: unknown) => Promise<ReactElement<PreviewFrameProps & { children: Drawn }>>)(props))
  }
  const previewed = async (preview: ReactElement) => (await frameOf(preview)).props.children.props
  /** A table's rows as they are drawn: a row may be stored as its cells alone, or with what it shows with. */
  const asDrawn = (page: unknown) => ({ ...(page as ContentPage), blocks: (page as ContentPage).blocks.map((block) => (block.type === 'table' ? { ...block, rows: block.rows.map(rowCells) } : block)) })
  const samePage = async (href: string) => {
    const { page, section, products: cards } = await previewed(PagePreview({ params: Promise.resolve({ id: String((await pageRow(href)).id) }), searchParams: Promise.resolve({}) }))
    const shop = (await ShopContentPage({ page: (await getPage(href))! })) as Drawn
    expect({ page: asDrawn(page), section, cards }, href).toEqual({ page: asDrawn(shop.props.page), section: shop.props.section, cards: shop.props.products })
    return section as { links: { href: string }[] } | null
  }

  it('for every page as it is, the side menu without what is off the shop included', async () => {
    const { value, info } = await readDocument('journal.index')
    const show = (shown: boolean, version: number) => as('manager', () => saveDocumentAction(null, form({ key: 'journal.index', version, value: JSON.stringify({ ...value, shown }), intent: 'publish' })))
    expect((await samePage('/about'))?.links.map((link) => link.href)).toContain('/journal')
    const hidden = await show(false, info.version)
    expect(hidden.ok).toBe(true)
    for (const { href } of await listPages()) await samePage(href)
    expect((await samePage('/about'))?.links.map((link) => link.href)).not.toContain('/journal')
    expect((await show(true, info.version + 1)).ok).toBe(true)
  })

  it('for the size guide with a chart the owner added, and the pages dated by a change of what the shop sells', async () => {
    const chart = { key: 'chart:kurta002' as const, name: 'Kurta sizes', drawing: 'shirt', columns: [{ label: 'Length', unit: 'cm' }], sizes: [{ size: 'S', values: [100] }] }
    const { value, info } = await readDocument('size-charts')
    expect(await as('manager', () => saveDocumentAction(null, form({ key: 'size-charts', version: info.version, value: JSON.stringify({ ...value, added: [chart] }) })))).toMatchObject({ ok: true })
    await db.update(products).set({ sizeSystem: chart.key }).where(eq(products.slug, 'the-linen-shirt'))
    await db.insert(staffActions).values({ action: 'sides.turned_on', entity: 'site', entityId: 'settings.sides', detail: { side: 'men' } })
    try {
      await samePage('/help/size-guide')
      expect((await getPage('/help/size-guide'))!.blocks).toContainEqual(expect.objectContaining({ type: 'h2', text: 'Kurta sizes' }))
      await samePage('/legal/privacy')
      expect((await getPage('/legal/privacy'))!.updated).toBe(istDay())
    } finally {
      await db.update(products).set({ sizeSystem: 'shirt' }).where(eq(products.slug, 'the-linen-shirt'))
      await db.delete(staffActions).where(eq(staffActions.action, 'sides.turned_on'))
    }
    expect(await as('manager', () => saveDocumentAction(null, form({ key: 'size-charts', version: info.version + 1, value: JSON.stringify(value) })))).toMatchObject({ ok: true })
  })

  it('and says so of a page and a story about WhatsApp, off the shop while it is not offered', async () => {
    const title = 'Chat with us on WhatsApp'
    const [source] = await db.select().from(journalStories).where(eq(journalStories.slug, 'oxford-poplin-or-linen'))
    const added = await as('manager', () => savePageAction(null, form({ section: 'help', slug: 'chat', version: 0, value: JSON.stringify({ ...care, title }), intent: 'publish' })))
    const told = await as('manager', () => saveStoryAction(null, form({ slug: 'chat', version: 0, value: JSON.stringify({ ...(source!.published as object), title }), intent: 'publish' })))
    if (!added.ok || !told.ok) throw new Error('not added')
    const offered = (on: boolean) => db.execute(sql`update site_documents set published = jsonb_set(published, '{whatsapp,on}', ${on ? 'true' : 'false'}::jsonb) where key = 'settings.contact'`)
    const bands = async () => {
      const [page, story] = [await frameOf(PagePreview({ params: Promise.resolve({ id: String(added.id) }), searchParams: Promise.resolve({}) })), await frameOf(StoryPreview({ params: Promise.resolve({ id: String(told.id) }), searchParams: Promise.resolve({}) }))]
      return [page, story].map(({ props: { what, text, shopHref } }) => ({ what, text, shopHref }))
    }
    try {
      expect(await bands()).toEqual([
        { what: title, text: undefined, shopHref: '/help/chat' },
        { what: title, text: undefined, shopHref: '/journal/chat' },
      ])
      await offered(false)
      expect([await getPage('/help/chat'), await getStory('chat')]).toEqual([null, null])
      const off = { what: title, text: `You are viewing ${title}. Customers cannot see it while the shop does not offer WhatsApp.`, shopHref: null }
      expect(await bands()).toEqual([off, off])
    } finally {
      await offered(true)
    }
    expect(await as('manager', () => removePageAction(null, form({ id: added.id!, version: added.version })))).toMatchObject({ ok: true })
    expect(await as('manager', () => removeStoryAction(null, form({ id: told.id!, version: told.version })))).toMatchObject({ ok: true })
  })

  it('for every story', async () => {
    for (const { slug } of await listStories()) {
      const [row] = await db.select().from(journalStories).where(eq(journalStories.slug, slug))
      const { story, next } = await previewed(StoryPreview({ params: Promise.resolve({ id: String(row!.id) }), searchParams: Promise.resolve({}) }))
      const shop = (await JournalStoryPage({ params: Promise.resolve({ slug }) })) as Drawn
      expect({ story, next }, slug).toEqual({ story: shop.props.story, next: shop.props.next })
    }
  })
})

describe('Last updated follows a change made elsewhere in the office that alters a page’s words', () => {
  const TYPED = '2026-01-02'
  const legal = ['/legal/terms', '/legal/privacy', '/legal/cookies', '/legal/accessibility', '/legal/grievance']
  let asLoaded: { id: number; published: unknown }[] = []
  const store = async (change: (published: { updated?: string }) => object) => {
    for (const { id, published } of asLoaded) await db.update(contentPages).set({ published: change(published as object) }).where(eq(contentPages.id, id))
  }
  /** No day kept for any page. */
  const forget = () => db.delete(siteDocuments).where(eq(siteDocuments.key, 'page-dates'))

  beforeAll(async () => {
    asLoaded = await db.select({ id: contentPages.id, published: contentPages.published }).from(contentPages).where(eq(contentPages.status, 'published'))
  })
  beforeEach(async () => {
    await store((published) => (published.updated ? { ...published, updated: TYPED } : published))
    await forget()
  })
  afterAll(async () => {
    await store((published) => published)
    await forget()
  })

  /** The pages dated today; every other page with a date still shows the one typed for it. */
  const datedToday = async () => {
    const dated = (await listPages()).filter((page) => page.updated)
    expect(dated.map((page) => page.href)).toEqual(expect.arrayContaining(legal))
    expect(dated.filter((page) => page.updated !== istDay()).every((page) => page.updated === TYPED)).toBe(true)
    return dated.filter((page) => page.updated === istDay()).map((page) => page.href)
  }
  const savePolicies = async (change: (now: PoliciesSettings) => Partial<PoliciesSettings>) => {
    const { value, info } = await readDocument('settings.policies')
    expect(await as('manager', () => saveDocumentAction(null, form({ key: 'settings.policies', version: info.version, value: JSON.stringify({ ...value, ...change(value) }) })))).toMatchObject({ ok: true })
  }

  it('dates the terms the day a policy they state is saved or restored, and leaves the pages that read as they did', async () => {
    await savePolicies((now) => ({ maxItems: (now.maxItems ?? 20) + 1 }))
    expect(await datedToday()).toEqual([])
    cache.tags = []
    await savePolicies((now) => ({ returnDays: now.returnDays + 5 }))
    expect(await datedToday()).toEqual(['/legal/terms'])
    expect(tagsExpired()).toContain('site:pages')
    // The office's preview shows the same date.
    const terms = (await readPage((await pageRow('/legal/terms')).id))!
    expect((await pageAsShown(terms, terms.value)).updated).toBe(istDay())

    await forget()
    const { info } = await readDocument('settings.policies')
    const before = (await documentHistory('settings.policies')).find((version) => version.version === info.version - 1)!
    expect(await as('manager', () => restoreDocumentAction(null, form({ key: 'settings.policies', version: info.version, revision: before.id })))).toMatchObject({ ok: true })
    expect(await datedToday()).toEqual(['/legal/terms'])
  })

  it('dates the terms, which list the cards of the footer, the day other cards are published, not while they are a draft', async () => {
    const { value: menus, info } = await readDocument('settings.menus')
    const save = (value: object, version: number, intent: string) => as('manager', () => saveDocumentAction(null, form({ key: 'settings.menus', version, value: JSON.stringify(value), intent })))
    const without = { ...menus, footer: { ...menus.footer, acceptedPayments: menus.footer.acceptedPayments.filter((mark) => mark !== 'Visa') } }
    expect(await save(without, info.version, 'draft')).toMatchObject({ ok: true })
    expect(await datedToday()).toEqual([])
    expect(await as('manager', () => publishDocumentAction(null, form({ key: 'settings.menus', version: info.version + 1 })))).toMatchObject({ ok: true })
    expect(await datedToday()).toEqual(['/legal/terms'])
    expect(await save(menus, info.version + 2, 'publish')).toMatchObject({ ok: true })
  })

  it('shows the later of that day and the date typed on the page, and none on a page without one', async () => {
    await savePolicies((now) => ({ returnDays: now.returnDays + 1 }))
    const terms = await pageRow('/legal/terms')
    const publish = async (version: number, updated: string | undefined) => {
      expect(await as('manager', () => savePageAction(null, form({ id: terms.id, version, value: JSON.stringify({ ...(terms.published as object), updated }), intent: 'publish' })))).toMatchObject({ ok: true })
      return (await getPage('/legal/terms'))?.updated
    }
    // The change was made on 20 February.
    await db.update(siteDocuments).set({ published: { [terms.id]: '2026-02-20' } }).where(eq(siteDocuments.key, 'page-dates'))
    expect(await publish(terms.version, '2026-02-03')).toBe('2026-02-20')
    expect(await publish(terms.version + 1, '2026-03-04')).toBe('2026-03-04')
    expect(await publish(terms.version + 2, undefined)).toBeUndefined()
    await savePolicies((now) => ({ returnDays: now.returnDays - 1 }))
    expect((await getPage('/legal/terms'))?.updated).toBeUndefined()
  })

  it('dates the terms when the first item is sold on other return terms, and when the last leaves the shop', async () => {
    const sold = async (slug: string, returns: string) => expect(await as('manager', () => changeProductsAction(null, form({ products: slug, change: 'returns', returns })))).toMatchObject({ ok: true })
    const [linen] = await db.select({ id: categories.id }).from(categories).where(eq(categories.slug, 'linen-shirts'))
    const hide = async (hidden: boolean) => expect(await as('manager', () => setCategoryHiddenAction(null, form({ id: linen!.id, hidden: String(hidden) })))).toMatchObject({ ok: true })
    const limits = async () => textOf((await getPage('/legal/terms'))!).includes('Some items cannot be returned')

    expect(await limits()).toBe(false)
    await sold('the-linen-shirt', 'none')
    expect([await limits(), await datedToday()]).toEqual([true, ['/legal/terms']])
    await forget()
    await sold('the-band-collar-linen', 'exchange')
    expect([await limits(), await datedToday()]).toEqual([true, []])
    await hide(true)
    expect([await limits(), await datedToday()]).toEqual([false, ['/legal/terms']])
    await forget()
    await hide(false)
    expect([await limits(), await datedToday()]).toEqual([true, ['/legal/terms']])
    await forget()
    await sold('the-linen-shirt,the-band-collar-linen', 'policy')
    expect([await limits(), await datedToday()]).toEqual([false, ['/legal/terms']])
  })

  it('dates a page whose link is renamed with the category it opens', async () => {
    const [oxford] = await db.select().from(categories).where(eq(categories.slug, 'oxford-shirts'))
    const cookies = await pageRow('/legal/cookies')
    const { blocks } = cookies.published as { blocks: Block[] }
    const linked = { ...(cookies.published as object), blocks: [...blocks, { type: 'p', text: `[${oxford!.name}](/men/oxford-shirts)` }] }
    expect(await as('manager', () => savePageAction(null, form({ id: cookies.id, version: cookies.version, value: JSON.stringify(linked), intent: 'publish' })))).toMatchObject({ ok: true })
    expect(await datedToday()).toEqual([])
    const rename = (name: string, version: number) => as('manager', () => updateCategoryAction(null, form({ id: oxford!.id, version, name, inSentence: oxford!.inSentence ?? '', description: oxford!.description ?? '', searchWords: oxford!.searchWords ?? '', itemName: oxford!.itemName ?? '' })))
    expect(await rename('Oxfords', oxford!.version)).toMatchObject({ ok: true })
    expect(await datedToday()).toEqual(['/legal/cookies'])
    expect(await rename(oxford!.name, oxford!.version + 1)).toMatchObject({ ok: true })
  })
})

describe('the starting content, written for the men-only shop', () => {
  it('stores no part or wording kept for one side in any page or story', async () => {
    const pagesStored = await db.select({ href: contentPages.href, published: contentPages.published }).from(contentPages)
    const storiesStored = await db.select({ slug: journalStories.slug, published: journalStories.published }).from(journalStories)
    expect(pagesStored.length).toBeGreaterThan(0)
    for (const { href, published } of pagesStored) expect(JSON.stringify(published), href).not.toMatch(/shownWhen|OneSide|"oneSide"/)
    for (const { slug, published } of storiesStored) expect(JSON.stringify(published), slug).not.toMatch(/shownWhen|OneSide|"oneSide"/)
  })
})
