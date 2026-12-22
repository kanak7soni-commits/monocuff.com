import { execFileSync } from 'node:child_process'
import { and, desc, eq } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { asBrowser, newBrowser, type Browser } from './setup'
import { discardDocumentDraftAction, publishDocumentAction, saveDocumentAction, unscheduleDocumentAction } from '@/app/actions/admin/site/documents'
import { restorePageAction, savePageAction, unpublishPageAction, unschedulePageAction } from '@/app/actions/admin/site/pages'
import { saveStoryAction } from '@/app/actions/admin/site/stories'
import type { HomeDocument } from '@/lib/site/content'
import { homeWithDefaults } from '@/lib/site/home-defaults'
import { istDateTimeValue } from '@/lib/site/shop-status'
import { signInStaff } from '@/server/admin/auth'
import { readDocument } from '@/server/admin/site/documents'
import { listOfficePages, pageHistory, readPage } from '@/server/admin/site/pages'
import { listOfficeStories, readStory } from '@/server/admin/site/stories'
import { db } from '@/server/db/client'
import { contentPages, contentRevisions, journalStories, rateLimitHits, siteDocuments, staffActions } from '@/server/db/schema'
import { readEditorialPaths } from '@/server/editorial-paths'
import { getDocument, getPage, listStories } from '@/server/site'
import { contentLife, nextPublication } from '@/server/site/rows'
import { startingDocument } from '@/server/site/starting-content'

/*
 * "Publish on" (Site, Pages, Journal, Home page and Collections), against a real database: a draft
 * given a date and time is on the shop from that moment with nothing run at it, the office says so,
 * the time can be moved and taken back, and every other change to a scheduled draft keeps or clears
 * it as its message says. The moment is reached here by moving the stored time into the past.
 */

const cache = vi.hoisted(() => ({ tags: [] as string[], lives: [] as unknown[] }))
vi.mock('next/cache', () => ({
  cacheLife: (life: unknown) => void cache.lives.push(life),
  cacheTag: () => {},
  updateTag: () => {},
  revalidateTag: (tag: string) => void cache.tags.push(tag),
  refresh: () => {},
  io: async () => {},
}))

let manager: Browser

beforeAll(async () => {
  execFileSync('sh', ['-c', 'npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts'], { env: process.env, stdio: 'pipe' })
  await db.delete(rateLimitHits)
  manager = newBrowser()
  expect((await asBrowser(manager, () => signInStaff('arjun@stitchford.com', 'stitchford-office-2026'))).ok).toBe(true)
}, 180_000)

beforeEach(() => {
  cache.tags = []
  cache.lives = []
})

const run = <T,>(action: (previous: null, form: FormData) => Promise<T>, fields: Record<string, unknown>): Promise<T> => {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.append(name, typeof value === 'object' ? JSON.stringify(value) : String(value))
  return asBrowser(manager, () => action(null, data))
}

/** A time from now, as the office's field sends it (Indian time, to the minute). */
const inHours = (hours: number) => istDateTimeValue(new Date(Date.now() + hours * 3_600_000).toISOString())
const past = () => new Date(Date.now() - 60_000)

const words = {
  title: 'Festive delivery',
  description: 'When orders placed before Diwali are dispatched and delivered, and the last day to order for each part of India.',
  blocks: [{ type: 'p', text: 'Orders placed by 3 pm are dispatched the same day.' }],
}

describe('Publish on', () => {
  it('opens a page at its time, and the office reads it as published from then on', async () => {
    const early = await run(savePageAction, { section: 'help', slug: 'festive-delivery', version: 0, value: words, intent: 'schedule', publishAt: '' })
    expect(early).toMatchObject({ ok: false, fieldErrors: { publishAt: 'Enter a date and time.' } })
    const gone = await run(savePageAction, { section: 'help', slug: 'festive-delivery', version: 0, value: words, intent: 'schedule', publishAt: '2025-01-01T10:00' })
    expect(gone).toMatchObject({ ok: false, fieldErrors: { publishAt: 'Choose a date and time in the future.' } })
    const unfinished = await run(savePageAction, { section: 'help', slug: 'festive-delivery', version: 0, value: { ...words, description: '' }, intent: 'schedule', publishAt: inHours(2) })
    expect(unfinished).toMatchObject({ ok: false, fieldErrors: { description: expect.any(String) } })
    expect((await listOfficePages()).some((p) => p.href === '/help/festive-delivery')).toBe(false)

    const added = await run(savePageAction, { section: 'help', slug: 'festive-delivery', version: 0, value: words, intent: 'schedule', publishAt: inHours(2) })
    expect(added).toMatchObject({ ok: true, version: 2, message: expect.stringMatching(/^Page \/help\/festive-delivery scheduled\. It will be published on .+ at .+\.$/) })
    if (!added.ok) return
    const id = added.id!
    expect(cache.tags).toContain('site:pages')
    expect(await getPage('/help/festive-delivery')).toBeNull()
    expect(await readEditorialPaths()).not.toContain('/help/festive-delivery')
    const listed = (await listOfficePages()).find((p) => p.id === id)!
    expect(listed).toMatchObject({ status: 'draft', hasDraft: true })
    expect(listed.scheduledAt).toEqual(await nextPublication())

    // The shop's cached reads end at that time.
    cache.lives = []
    await contentLife()
    expect(cache.lives).toEqual([{ stale: 300, revalidate: 3_600, expire: expect.any(Number) }])
    expect((cache.lives[0] as { expire: number }).expire).toBeLessThanOrEqual(7_201)

    // A later save keeps the time, so it stays complete; an earlier version of the form is refused as ever.
    const partial = await run(savePageAction, { id, version: 2, value: { ...words, description: '' }, intent: 'draft' })
    expect(partial).toMatchObject({ ok: false, message: expect.stringContaining('This is scheduled to be published on'), fieldErrors: { description: expect.any(String) } })
    const kept = await run(savePageAction, { id, version: 2, value: { ...words, title: 'Festive orders' }, intent: 'draft' })
    expect(kept).toMatchObject({ ok: true, version: 3, message: expect.stringContaining('Page draft saved. It will be published on') })

    const due = past()
    await db.update(contentPages).set({ scheduledAt: due }).where(eq(contentPages.id, id))
    expect((await getPage('/help/festive-delivery'))?.title).toBe('Festive orders')
    expect(await readEditorialPaths()).toContain('/help/festive-delivery')
    expect(await readPage(id)).toMatchObject({ published: { title: 'Festive orders' }, info: { hasDraft: false, isPublished: true, version: 3, scheduledAt: null, publishedBy: 'Arjun Shah', publishedAt: due } })
    expect((await pageHistory(id)).map((r) => [r.version, r.state])).toEqual([[3, 'published'], [2, 'draft'], [1, 'draft']])
    expect(await nextPublication()).toBeNull()

    // The next change is made to what the shop shows, and writes the publication down.
    expect(await run(unpublishPageAction, { id, version: 3 })).toMatchObject({ ok: true })
    const [row] = await db.select().from(contentPages).where(eq(contentPages.id, id))
    expect(row).toMatchObject({ status: 'draft', published: { title: 'Festive orders' }, draft: { title: 'Festive orders' }, scheduledAt: null })
    const [kept3] = await db.select().from(contentRevisions).where(and(eq(contentRevisions.kind, 'page'), eq(contentRevisions.ref, String(id)), eq(contentRevisions.version, 3)))
    expect(kept3?.state).toBe('published')
  })

  it('takes a time back, and clears it when a version is restored', async () => {
    const [page] = await db.select().from(contentPages).where(eq(contentPages.href, '/help/festive-delivery'))
    const id = page!.id
    const again = await run(savePageAction, { id, version: page!.version, value: words, intent: 'schedule', publishAt: inHours(30) })
    expect(again).toMatchObject({ ok: true })
    if (!again.ok) return
    const cancelled = await run(unschedulePageAction, { id, version: again.version })
    expect(cancelled).toMatchObject({ ok: true, message: expect.stringContaining('Schedule cancelled.') })
    if (!cancelled.ok) return
    expect(await readPage(id)).toMatchObject({ info: { hasDraft: true, isPublished: false, scheduledAt: null } })
    expect(await run(unschedulePageAction, { id, version: cancelled.version })).toMatchObject({ ok: false, message: 'This is no longer scheduled. Please reload the page.' })
    const [last] = await db.select().from(staffActions).where(eq(staffActions.entity, 'page')).orderBy(desc(staffActions.id)).limit(1)
    expect(last).toMatchObject({ action: 'page.unscheduled', entityId: '/help/festive-delivery' })

    const third = await run(savePageAction, { id, version: cancelled.version, value: words, intent: 'schedule', publishAt: inHours(30) })
    if (!third.ok) throw new Error(third.message)
    const revision = (await pageHistory(id)).at(-1)!
    expect(await run(restorePageAction, { id, revision: revision.id, version: third.version })).toMatchObject({ ok: true, message: expect.stringContaining('It is no longer scheduled.') })
    expect(await nextPublication()).toBeNull()
  })

  it('publishes a story at its time, under the date of its words', async () => {
    const [stored] = await db.select().from(journalStories).orderBy(desc(journalStories.storyDate)).limit(1)
    const story = { ...(stored!.published as object), title: 'A new title', date: '2030-01-01' }
    const result = await run(saveStoryAction, { id: stored!.id, version: stored!.version, value: story, intent: 'schedule', publishAt: inHours(5) })
    expect(result).toMatchObject({ ok: true, message: expect.stringContaining('Story scheduled.') })
    expect((await listStories())[0]).not.toMatchObject({ title: 'A new title' })
    expect((await listOfficeStories()).find((s) => s.id === stored!.id)?.scheduledAt).toBeInstanceOf(Date)
    await db.update(journalStories).set({ scheduledAt: past() }).where(eq(journalStories.id, stored!.id))
    expect((await listStories())[0]).toMatchObject({ title: 'A new title', date: '2030-01-01' })
    expect((await readStory(stored!.id))?.info).toMatchObject({ hasDraft: false, isPublished: true })
  })

  it('changes the home page at its time; publishing it before then clears the time', async () => {
    const home = homeWithDefaults(startingDocument('home.men') as HomeDocument)
    const at = async () => (await readDocument('home.men')).info
    const festive = { ...home, headline: { ...home.headline, text: `${home.headline.text} for Diwali` } }
    const first = await run(saveDocumentAction, { key: 'home.men', version: (await at()).version, value: festive, intent: 'schedule', publishAt: inHours(3) })
    expect(first).toMatchObject({ ok: true, message: expect.stringMatching(/^Home page scheduled\. It will be published on/) })
    expect((await getDocument('home.men')).headline.text).toBe(home.headline.text)
    expect(await at()).toMatchObject({ hasDraft: true, scheduledBy: 'Arjun Shah' })
    await db.update(siteDocuments).set({ scheduledAt: past() }).where(eq(siteDocuments.key, 'home.men'))
    expect((await getDocument('home.men')).headline.text).toBe(festive.headline.text)
    expect(await run(discardDocumentDraftAction, { key: 'home.men', version: (await at()).version })).toMatchObject({ ok: false, message: 'There are no unpublished changes to discard.' })

    const back = await run(saveDocumentAction, { key: 'home.men', version: (await at()).version, value: home, intent: 'schedule', publishAt: inHours(3) })
    expect(back).toMatchObject({ ok: true })
    expect(await run(publishDocumentAction, { key: 'home.men', version: (await at()).version })).toMatchObject({ ok: true })
    expect(await at()).toMatchObject({ hasDraft: false, scheduledAt: null })
    expect(await run(unscheduleDocumentAction, { key: 'home.men', version: (await at()).version })).toMatchObject({ ok: false })
    expect((await getDocument('home.men')).headline.text).toBe(home.headline.text)
  })
})
