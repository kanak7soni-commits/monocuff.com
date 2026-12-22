import { execFileSync } from 'node:child_process'
import { and, eq } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { asBrowser, newBrowser, type Browser } from './setup'
import { saveDocumentAction } from '@/app/actions/admin/site/documents'
import { discardPageDraftAction, removePageAction, restorePageAction, savePageAction, unpublishPageAction } from '@/app/actions/admin/site/pages'
import { removeStoryAction, restoreStoryAction, saveStoryAction, unpublishStoryAction } from '@/app/actions/admin/site/stories'
import { plainText } from '@/content/text'
import type { Block, ContentPage } from '@/content/types'
import { pageDocumentOf } from '@/lib/site/content'
import { startingFacts } from '@/lib/site/facts'
import { signInStaff } from '@/server/admin/auth'
import type { StaffRole } from '@/server/admin/permissions'
import { listOfficePages, pageHistory } from '@/server/admin/site/pages'
import { listOfficeStories, storyHistory } from '@/server/admin/site/stories'
import { loadPageEditor, loadStoryEditor } from '@/server/admin/site/written'
import { db } from '@/server/db/client'
import { contentPages, contentRevisions, journalStories, rateLimitHits, siteDocuments, staffActions } from '@/server/db/schema'
import { readEditorialPaths, readEditorialPathsWithSides } from '@/server/editorial-paths'
import { getDocument, getPage, getStory, listPages, listStories } from '@/server/site'
import { startingPages, startingStories } from '@/server/site/starting-content'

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

  it('refuses to take a linked page off the shop, says where it is linked from, and lets it go once unlinked', async () => {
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
    expect((await as('manager', () => unpublishPageAction(null, form({ id: row.id, version: row.version })))).ok).toBe(false)

    // Take the link out again (Returns back to its starting words), then the page can come off the shop and go.
    const now = await pageRow('/help/returns')
    expect((await as('manager', () => savePageAction(null, form({ id: now.id, version: now.version, value: JSON.stringify(linked), intent: 'publish' })))).ok).toBe(true)
    const off = await as('manager', () => unpublishPageAction(null, form({ id: row.id, version: row.version })))
    expect(off).toMatchObject({ ok: true, message: 'Page /help/shirt-care unpublished. Its content is kept as a draft.' })
    expect(await getPage('/help/shirt-care')).toBeNull()
    expect(await readEditorialPaths()).not.toContain('/help/shirt-care')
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
    expect((await as('owner', () => unpublishPageAction(null, form({ id: about.id, version: about.version })))).message).toBe('/about is a fixed page. It can be edited but not unpublished.')
    const editor = await loadPageEditor(about.id)
    expect(editor?.page.fixed).toBe(true)
    expect(editor?.linkedFrom).toEqual([])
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

  it('refuses words the shop cannot show, each beside its section, and saves nothing', async () => {
    const delivery = await pageRow('/help/delivery')
    const document = delivery.published as { blocks: Block[] }
    const bad = {
      ...document,
      blocks: [{ type: 'h2', text: 'Express for {{expressFee}}', id: 'express-fee' }, { type: 'p', text: '[Our sizes](/help/sizing)' }, { type: 'p', text: 'Within {{returnWindow}} days.', shownWhen: [] }, ...document.blocks],
    }
    const result = await as('manager', () => savePageAction(null, form({ id: delivery.id, version: delivery.version, value: JSON.stringify(bad), intent: 'draft' })))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.fieldErrors?.['blocks.2.shownWhen']).toBe('Choose at least one: Women and men, Women only or Men only.')
    const second = await as('manager', () => savePageAction(null, form({ id: delivery.id, version: delivery.version, value: JSON.stringify({ ...bad, blocks: bad.blocks.map((b, i) => (i === 2 ? { type: 'p', text: 'Within {{returnWindow}} days.' } : b)) }), intent: 'draft' })))
    expect(second.ok).toBe(false)
    if (second.ok) return
    expect(Object.keys(second.fieldErrors ?? {})).toEqual(expect.arrayContaining(['blocks.0.text', 'blocks.1.text', 'blocks.2.text']))
    expect((await pageRow('/help/delivery')).version).toBe(delivery.version)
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

  it('refuses a save over a newer version, restores an older version as the draft, and keeps a story offered as Read next on the journal', async () => {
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

    // While another story offers it as Read next, it cannot leave the journal; the refusal says where.
    const [care] = await db.select().from(journalStories).where(eq(journalStories.slug, 'caring-for-cotton-and-linen'))
    const offering = await as('manager', () => saveStoryAction(null, form({ id: care!.id, version: care!.version, value: JSON.stringify({ ...(care!.published as object), readNext: 'ironing-a-linen-shirt' }), intent: 'publish' })))
    expect(offering.ok).toBe(true)
    const refused = await as('manager', () => unpublishStoryAction(null, form({ id, version: at + 2 })))
    expect(refused).toMatchObject({ ok: false })
    expect(refused.message).toBe('This story cannot be unpublished while Caring for cotton and linen (journal story) links to it or features it. Update those first.')
    expect((await as('manager', () => removeStoryAction(null, form({ id, version: at + 2 })))).ok).toBe(false)
    expect(await getStory('ironing-a-linen-shirt')).not.toBeNull()

    // Caring for cotton and linen offers its starting story again; then the new one can go.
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

describe('the starting content, written for the men-only shop', () => {
  it('stores no part or wording kept for one side in any page or story', async () => {
    const pagesStored = await db.select({ href: contentPages.href, published: contentPages.published }).from(contentPages)
    const storiesStored = await db.select({ slug: journalStories.slug, published: journalStories.published }).from(journalStories)
    expect(pagesStored.length).toBeGreaterThan(0)
    for (const { href, published } of pagesStored) expect(JSON.stringify(published), href).not.toMatch(/shownWhen|OneSide|"oneSide"/)
    for (const { slug, published } of storiesStored) expect(JSON.stringify(published), slug).not.toMatch(/shownWhen|OneSide|"oneSide"/)
  })
})
