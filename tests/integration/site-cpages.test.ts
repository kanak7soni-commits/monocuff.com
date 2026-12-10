import { execFileSync } from 'node:child_process'
import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { asBrowser, newBrowser, type Browser } from './setup'
import { saveDocumentAction } from '@/app/actions/admin/site/documents'
import { discardPageDraftAction, removePageAction, restorePageAction, savePageAction, unpublishPageAction } from '@/app/actions/admin/site/pages'
import { removeStoryAction, restoreStoryAction, saveStoryAction, unpublishStoryAction } from '@/app/actions/admin/site/stories'
import { plainText, readingMinutes } from '@/content/text'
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
  // Leave the shop selling both sides, as the starting content does.
  await setSides({ women: true, men: true })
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

async function setSides(sides: { women: boolean; men: boolean }) {
  await db.update(siteDocuments).set({ published: sides }).where(eq(siteDocuments.key, 'settings.sides'))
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
const alterations = {
  title: 'Alterations',
  description: 'How we alter a piece you bought from us: what can change, how long it takes and what it costs, at the atelier or by post.',
  intro: 'Bring or send a piece within {{alterationDays}} days of delivery.',
  blocks: [
    { type: 'h2', text: 'What we alter', id: 'what' },
    { type: 'p', text: 'Sleeves, hems and waists. [Book a fitting](/services/fittings) to have a tailor pin the piece.' },
  ],
}

describe('Site, Pages: a page added, published, linked, taken off and removed through the actions', () => {
  it('lets a manager add a page and publish it at once; it opens on the shop with its facts filled in', async () => {
    const assistant = await as('assistant', () => savePageAction(null, form({ section: 'help', slug: 'alterations', version: 0, value: JSON.stringify(alterations), intent: 'publish' })))
    expect(assistant).toMatchObject({ ok: false, message: 'Only managers and owners can do this.' })

    const added = await as('manager', () => savePageAction(null, form({ section: 'help', slug: 'alterations', version: 0, value: JSON.stringify(alterations), intent: 'publish' })))
    expect(added).toMatchObject({ ok: true, href: '/help/alterations' })
    if (!added.ok) return
    expect(added.message).toBe('/help/alterations is added and on the shop now.')
    expect(cache.refreshed).toBe(1)
    expect(tagsExpired()).toEqual(expect.arrayContaining(['site:pages', 'site:page:/help/alterations']))

    // The shop reads it, with the fact filled in from the live settings.
    const page = await getPage('/help/alterations')
    expect(page?.intro).toBe(`Bring or send a piece within ${startingFacts.alterationDays} days of delivery.`)
    expect((await listPages('help')).map((p) => p.href)).toContain('/help/alterations')
    expect(await readEditorialPaths()).toContain('/help/alterations')
    const office = await listOfficePages()
    expect(office.find((p) => p.href === '/help/alterations')).toMatchObject({ status: 'published', hasDraft: false, updatedBy: 'Arjun Shah', title: 'Alterations' })

    // A second page at the same address is refused beside the address.
    const again = await as('owner', () => savePageAction(null, form({ section: 'help', slug: 'alterations', version: 0, value: JSON.stringify(alterations), intent: 'draft' })))
    expect(again).toMatchObject({ ok: false, fieldErrors: { slug: 'There is already a page at /help/alterations. Choose another address.' } })
  })

  it('keeps a draft off the shop until it is published, refuses a save over a newer version, and restores an older version as the draft', async () => {
    const row = await pageRow('/help/alterations')
    const draft = { ...alterations, title: 'Alterations and repairs' }
    const saved = await as('owner', () => savePageAction(null, form({ id: row.id, version: row.version, value: JSON.stringify(draft), intent: 'draft' })))
    expect(saved).toMatchObject({ ok: true, version: row.version + 1, message: 'Draft saved. /help/alterations is unchanged on the shop until you publish.' })
    expect((await getPage('/help/alterations'))?.title).toBe('Alterations')
    expect(tagsExpired()).toEqual([])

    // Someone who opened the page before that save is refused, with who saved it.
    const late = await as('manager', () => savePageAction(null, form({ id: row.id, version: row.version, value: JSON.stringify({ ...alterations, title: 'Mending' }), intent: 'publish' })))
    expect(late).toMatchObject({ ok: false, conflict: true })
    expect(late.message).toMatch(/^Priya Nair saved this at .*\. Open the latest version to see their changes\.$/)
    expect((await getPage('/help/alterations'))?.title).toBe('Alterations')

    // The editor loads the draft, with its versions.
    const editor = await loadPageEditor(row.id)
    expect(editor?.page.value.title).toBe('Alterations and repairs')
    expect(editor?.page.info.hasDraft).toBe(true)
    expect(editor?.history.map((h) => h.state)).toEqual(['draft', 'published', 'draft'])

    // Restoring the first version makes it the draft again (a new version), carrying its words back to the editor.
    const first = (await pageHistory(row.id)).at(-1)!
    const restored = await as('manager', () => restorePageAction(null, form({ id: row.id, version: row.version + 1, revision: first.id })))
    expect(restored).toMatchObject({ ok: true, version: row.version + 2 })
    if (restored.ok) expect((restored.value as { title: string }).title).toBe('Alterations')

    // Discarding the draft leaves the shop as it was.
    const discarded = await as('manager', () => discardPageDraftAction(null, form({ id: row.id, version: row.version + 2 })))
    expect(discarded.ok).toBe(true)
    expect((await loadPageEditor(row.id))?.page.info.hasDraft).toBe(false)
  })

  it('refuses to take a linked page off the shop, says where it is linked from, and lets it go once unlinked', async () => {
    const returns = await pageRow('/help/returns')
    const linked = { ...(returns.published as Record<string, unknown>) }
    const blocks = [...(linked.blocks as Block[]), { type: 'p', text: 'Want it shorter? [See alterations](/help/alterations).' }]
    const withLink = await as('manager', () => savePageAction(null, form({ id: returns.id, version: returns.version, value: JSON.stringify({ ...linked, blocks }), intent: 'publish' })))
    expect(withLink.ok).toBe(true)

    const row = await pageRow('/help/alterations')
    const editor = await loadPageEditor(row.id)
    expect(editor?.linkedFrom.map((p) => p.label)).toEqual(['Returns & exchanges (page)'])
    const refused = await as('manager', () => removePageAction(null, form({ id: row.id, version: row.version })))
    expect(refused).toMatchObject({ ok: false })
    expect(refused.message).toBe('/help/alterations cannot be removed while Returns & exchanges (page) links to it. Change those links first.')
    expect((await as('manager', () => unpublishPageAction(null, form({ id: row.id, version: row.version })))).ok).toBe(false)

    // Take the link out again (Returns back to its starting words), then the page can come off the shop and go.
    const now = await pageRow('/help/returns')
    expect((await as('manager', () => savePageAction(null, form({ id: now.id, version: now.version, value: JSON.stringify(linked), intent: 'publish' })))).ok).toBe(true)
    const off = await as('manager', () => unpublishPageAction(null, form({ id: row.id, version: row.version })))
    expect(off).toMatchObject({ ok: true, message: '/help/alterations is off the shop. Its words are kept as a draft.' })
    expect(await getPage('/help/alterations')).toBeNull()
    expect(await readEditorialPaths()).not.toContain('/help/alterations')
    const gone = await as('manager', () => removePageAction(null, form({ id: row.id, version: row.version + 1 })))
    expect(gone.ok).toBe(true)
    expect(await db.select().from(contentPages).where(eq(contentPages.href, '/help/alterations'))).toEqual([])
    // Its versions stay in the history, and every step is in the audit log.
    expect((await db.select().from(contentRevisions).where(and(eq(contentRevisions.kind, 'page'), eq(contentRevisions.ref, String(row.id))))).length).toBeGreaterThanOrEqual(3)
    const audit = await db.select({ action: staffActions.action }).from(staffActions).where(and(eq(staffActions.entity, 'page'), eq(staffActions.entityId, '/help/alterations')))
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(['page.created', 'page.published', 'page.draft_saved', 'page.restored', 'page.draft_discarded', 'page.unpublished', 'page.removed']))
  })

  it('never removes or unpublishes a fixed page, and lets an assistant read but not change one', async () => {
    const about = await pageRow('/about')
    expect((await as('owner', () => removePageAction(null, form({ id: about.id, version: about.version })))).message).toBe('/about is one of the shop’s fixed pages: it can be edited but not removed.')
    expect((await as('owner', () => unpublishPageAction(null, form({ id: about.id, version: about.version })))).message).toBe('/about is one of the shop’s fixed pages: it can be edited but not unpublished.')
    const editor = await loadPageEditor(about.id)
    expect(editor?.page.fixed).toBe(true)
    expect(editor?.linkedFrom).toEqual([])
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
    expect(result.fieldErrors?.['blocks.2.shownWhen']).toBe('Tick at least one: Women and men, Women only or Men only.')
    const second = await as('manager', () => savePageAction(null, form({ id: delivery.id, version: delivery.version, value: JSON.stringify({ ...bad, blocks: bad.blocks.map((b, i) => (i === 2 ? { type: 'p', text: 'Within {{returnWindow}} days.' } : b)) }), intent: 'draft' })))
    expect(second.ok).toBe(false)
    if (second.ok) return
    expect(Object.keys(second.fieldErrors ?? {})).toEqual(expect.arrayContaining(['blocks.0.text', 'blocks.1.text', 'blocks.2.text']))
    expect((await pageRow('/help/delivery')).version).toBe(delivery.version)
  })
})

describe('the shop reads the stored pages as the shop sells', () => {
  it('shows every starting page as it is today with both sides on, and the one-side words and parts with one side off', async () => {
    const both = await getPage('/help/size-guide')
    expect(both?.blocks.filter((b) => b.type === 'h2').map((b) => (b as { text: string }).text)).toEqual(expect.arrayContaining(['Women’s clothing', 'Men’s coats and tailoring', 'Men’s knitwear', 'Gloves']))
    expect(textOf((await getPage('/legal/cookies'))!)).toContain('one to remember Women or Men')

    await setSides({ women: true, men: false })
    try {
      const women = (await getPage('/help/size-guide'))!
      const headings = women.blocks.filter((b) => b.type === 'h2').map((b) => (b as { text: string }).text)
      expect(headings).toContain('Clothing sizes')
      expect(headings).not.toContain('Men’s coats and tailoring')
      expect(women.description).toBe('Women’s sizes with UK, India and EU equivalents, glove sizes, and how to measure yourself and a garment.')
      expect(textOf(women)).not.toContain('Chest: around the fullest part of the chest')
      const cookies = (await getPage('/legal/cookies'))!
      expect(textOf(cookies)).not.toMatch(/Women or Men/)
      expect(cookies.description).toBe(`${startingFacts.name} uses only the cookie the site needs to work, for your bag and sign-in. No advertising or analytics cookies.`)
      const about = (await getPage('/about'))!
      expect(about.blocks.filter((b) => b.type === 'image').map((b) => (b as { src: string }).src)).toEqual(['/images/editorial/field-trench-landscape.jpg'])
      // A story's hidden parts leave its reading time too.
      const story = (await getStory('why-we-cut-one-layer-at-a-time'))!
      expect(story.hero.title).toBe('Wool cloth, folded as it comes from the mill.')
    } finally {
      await setSides({ women: true, men: true })
    }

    await setSides({ women: false, men: true })
    try {
      const men = (await getPage('/help/size-guide'))!
      expect(men.blocks.filter((b) => b.type === 'h2').map((b) => (b as { text: string }).text)).toEqual(['Coats and tailoring', 'Knitwear', 'Gloves', 'How to measure', 'Still unsure?'])
      expect(textOf(men)).not.toContain('Bust: around the fullest part')
      const story = (await getStory('why-we-cut-one-layer-at-a-time'))!
      expect(story.blocks.some((b) => b.type === 'h2' && b.text === 'Checks that meet')).toBe(false)
      const full = startingStories().find((s) => s.slug === 'why-we-cut-one-layer-at-a-time')!
      expect(story.readMinutes).toBeLessThanOrEqual(readingMinutes(full.document.blocks))
    } finally {
      await setSides({ women: true, men: true })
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
    const base = startingStories().find((s) => s.slug === 'wool-that-lasts')!.document
    const value = { ...base, title: 'A coat for the monsoon', date: '2026-10-30', productSlugs: ['the-ink-coat'], readNext: 'wool-that-lasts' }
    expect((await as('assistant', () => saveStoryAction(null, form({ slug: 'monsoon-coat', version: 0, value: JSON.stringify(value), intent: 'draft' })))).ok).toBe(false)

    const added = await as('manager', () => saveStoryAction(null, form({ slug: 'monsoon-coat', version: 0, value: JSON.stringify(value), intent: 'draft' })))
    expect(added).toMatchObject({ ok: true, slug: 'monsoon-coat', version: 1 })
    if (!added.ok) return
    expect(await getStory('monsoon-coat')).toBeNull()
    expect((await listOfficeStories())[0]).toMatchObject({ slug: 'monsoon-coat', status: 'draft', updatedBy: 'Arjun Shah', category: 'Care', side: 'both' })

    const published = await as('manager', () => saveStoryAction(null, form({ id: added.id!, version: 1, value: JSON.stringify(value), intent: 'publish' })))
    expect(published).toMatchObject({ ok: true, message: 'The story is saved and on the journal now.' })
    expect((await listStories())[0]!.slug).toBe('monsoon-coat')
    expect((await getStory('monsoon-coat'))?.productSlugs).toEqual(['the-ink-coat'])
    const paths = await readEditorialPathsWithSides()
    expect(paths).toContainEqual({ path: '/journal/monsoon-coat', side: null })
    expect(paths).toContainEqual({ path: '/journal/packing-for-a-winter-city-break', side: 'women' })
    expect(paths).toContainEqual({ path: '/journal/making-the-reading-coat', side: 'men' })

    const editor = await loadStoryEditor(added.id!)
    expect(editor?.products['the-ink-coat']?.name).toBe('The Ink Coat')
    expect(editor?.stories.map((s) => s.slug)).not.toContain('monsoon-coat')
    expect(editor?.state).toBe('both')

    expect((await as('manager', () => unpublishStoryAction(null, form({ id: added.id!, version: 2 })))).ok).toBe(true)
    expect(await getStory('monsoon-coat')).toBeNull()
    expect((await as('manager', () => removeStoryAction(null, form({ id: added.id!, version: 3 })))).ok).toBe(true)
    expect(await db.select().from(journalStories).where(eq(journalStories.slug, 'monsoon-coat'))).toEqual([])
  })

  it('refuses a save over a newer version, restores an older version as the draft, and keeps a story offered as Read next on the journal', async () => {
    const base = startingStories().find((s) => s.slug === 'wool-that-lasts')!.document
    const first = { ...base, title: 'Darning a jumper', date: '2026-10-29', productSlugs: [], readNext: 'wool-that-lasts' }
    const added = await as('owner', () => saveStoryAction(null, form({ slug: 'darning-a-jumper', version: 0, value: JSON.stringify(first), intent: 'publish' })))
    expect(added).toMatchObject({ ok: true, slug: 'darning-a-jumper', message: 'The story is added and on the journal now.' })
    if (!added.ok) return
    const id = added.id!
    const [row] = await db.select().from(journalStories).where(eq(journalStories.id, id))
    const at = row!.version

    // A draft stays off the journal.
    const saved = await as('owner', () => saveStoryAction(null, form({ id, version: at, value: JSON.stringify({ ...first, title: 'Darning a winter jumper' }), intent: 'draft' })))
    expect(saved).toMatchObject({ ok: true, version: at + 1, message: 'Draft saved. The journal is unchanged until you publish.' })
    expect((await getStory('darning-a-jumper'))?.title).toBe('Darning a jumper')

    // Someone who opened the story before that save is refused, with who saved it.
    const late = await as('manager', () => saveStoryAction(null, form({ id, version: at, value: JSON.stringify({ ...first, title: 'Mending' }), intent: 'publish' })))
    expect(late).toMatchObject({ ok: false, conflict: true })
    expect(late.message).toMatch(/^Priya Nair saved this at .*\. Open the latest version to see their changes\.$/)
    expect((await getStory('darning-a-jumper'))?.title).toBe('Darning a jumper')

    // The first version comes back as the draft, its words handed to the editor.
    const oldest = (await storyHistory(id)).at(-1)!
    const restored = await as('manager', () => restoreStoryAction(null, form({ id, version: at + 1, revision: oldest.id })))
    expect(restored).toMatchObject({ ok: true, version: at + 2, message: `Version ${oldest.version} restored as the draft. Publish it to put it on the journal.` })
    if (restored.ok) expect((restored.value as { title: string }).title).toBe('Darning a jumper')
    expect((await as('assistant', () => restoreStoryAction(null, form({ id, version: at + 2, revision: oldest.id })))).ok).toBe(false)

    // While another story offers it as Read next, it cannot leave the journal; the refusal says where.
    const [wool] = await db.select().from(journalStories).where(eq(journalStories.slug, 'wool-that-lasts'))
    const offering = await as('manager', () => saveStoryAction(null, form({ id: wool!.id, version: wool!.version, value: JSON.stringify({ ...(wool!.published as object), readNext: 'darning-a-jumper' }), intent: 'publish' })))
    expect(offering.ok).toBe(true)
    const refused = await as('manager', () => unpublishStoryAction(null, form({ id, version: at + 2 })))
    expect(refused).toMatchObject({ ok: false })
    expect(refused.message).toBe('This story cannot be unpublished while Wool that lasts: brushing, airing and storing a coat through the monsoon (journal story) links to it or offers it. Change those first.')
    expect((await as('manager', () => removeStoryAction(null, form({ id, version: at + 2 })))).ok).toBe(false)
    expect(await getStory('darning-a-jumper')).not.toBeNull()

    // Wool that lasts offers its starting story again; then the new one can go.
    const [woolNow] = await db.select().from(journalStories).where(eq(journalStories.slug, 'wool-that-lasts'))
    expect((await as('manager', () => saveStoryAction(null, form({ id: wool!.id, version: woolNow!.version, value: JSON.stringify(wool!.published), intent: 'publish' })))).ok).toBe(true)
    expect((await as('manager', () => removeStoryAction(null, form({ id, version: at + 2 })))).ok).toBe(true)
    expect(await getStory('darning-a-jumper')).toBeNull()
    const audit = await db.select({ action: staffActions.action }).from(staffActions).where(and(eq(staffActions.entity, 'story'), eq(staffActions.entityId, 'darning-a-jumper')))
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(['story.created', 'story.published', 'story.draft_saved', 'story.restored', 'story.removed']))
  })

  it('keeps the journal page’s words as a draft until published', async () => {
    const [row] = await db.select().from(siteDocuments).where(eq(siteDocuments.key, 'journal.index'))
    const value = { ...(row!.published as Record<string, string>), intro: 'How our clothes are made, fitted, worn and mended.' }
    const saved = await as('manager', () => saveDocumentAction(null, form({ key: 'journal.index', version: row!.version, value: JSON.stringify(value), intent: 'draft' })))
    expect(saved.ok).toBe(true)
    expect((await getDocument('journal.index')).intro).toBe('How our clothes are made, fitted, worn and looked after.')
    const published = await as('manager', () => saveDocumentAction(null, form({ key: 'journal.index', version: row!.version + 1, value: JSON.stringify(value), intent: 'publish' })))
    expect(published.ok).toBe(true)
    expect((await getDocument('journal.index')).intro).toBe('How our clothes are made, fitted, worn and mended.')
    // Back to the starting words.
    expect((await as('manager', () => saveDocumentAction(null, form({ key: 'journal.index', version: row!.version + 2, value: JSON.stringify(row!.published), intent: 'publish' })))).ok).toBe(true)
  })
})

describe('the starting content’s side settings (spec/SIDES.md §12.4)', () => {
  it('stores the conditions and one-side words the shop needs, and the office reads them back unchanged', async () => {
    const sizeGuide = await pageRow('/help/size-guide')
    const stored = sizeGuide.published as ReturnType<typeof pageDocumentOf>
    expect(stored.descriptionOneSide?.men).toBe('Men’s coat, jacket and knitwear sizes, glove sizes, and how to measure yourself and a garment.')
    expect(stored.blocks.find((b) => b.type === 'h2' && b.id === 'women')?.shownWhen).toEqual(['both', 'women'])
    const privacy = (await pageRow('/legal/privacy')).published as ReturnType<typeof pageDocumentOf>
    const items = privacy.blocks.flatMap((b) => (b.type === 'list' ? b.items : []))
    expect(items).toContainEqual({ text: 'Your wishlist and bag.', shownWhen: ['women', 'men'] })
  })
})
