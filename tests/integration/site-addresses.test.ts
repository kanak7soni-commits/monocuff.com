import { execFileSync } from 'node:child_process'
import { eq, inArray, like, sql } from 'drizzle-orm'
import { NextRequest } from 'next/server'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { asBrowser, newBrowser, type Browser } from './setup'
import { createProductAction, duplicateProductAction, setStatusAction, updateDetailsAction } from '@/app/actions/admin/products'
import { addOldAddressAction, changeAddressAction, changeProductAddressAction, removeOldAddressAction } from '@/app/actions/admin/site/addresses'
import { updateCategoryAction } from '@/app/actions/admin/site/categories'
import { saveDocumentAction } from '@/app/actions/admin/site/documents'
import { removePageAction, restorePageAction, savePageAction, unpublishPageAction } from '@/app/actions/admin/site/pages'
import { saveStoryAction } from '@/app/actions/admin/site/stories'
import { bringBackAction } from '@/app/actions/admin/site/versions'
import type { Block } from '@/content/types'
import { garmentWord } from '@/lib/product-page'
import type { CollectionsDocument } from '@/lib/site/content'
import { isKnownSitePath } from '@/lib/site/links'
import { signInStaff } from '@/server/admin/auth'
import { listActions } from '@/server/admin/audit'
import type { StaffRole } from '@/server/admin/permissions'
import { listOldAddresses, previousAddresses } from '@/server/admin/site/addresses'
import { readDocument } from '@/server/admin/site/documents'
import { editorContext } from '@/server/admin/site/editor'
import { pageHistory } from '@/server/admin/site/pages'
import { linkChoices, sitePathIndex } from '@/server/admin/site/paths'
import { linkedPlaces, whereLinked } from '@/server/admin/site/usage'
import { db } from '@/server/db/client'
import { categories, contentPages, fabrics, journalStories, oldAddresses, orderLines, products, rateLimitHits, siteDocuments } from '@/server/db/schema'
import { readPublishedPages, readStoredDocument } from '@/server/site/stored'
import { notePathsChanged } from '@/lib/catalogue-changes'
import { proxy } from '@/proxy'

/*
 * Change address (a page, story, category, fabric, product) and Site, Old addresses, against a real
 * database: the links and choices held in content follow, published and in drafts; the old address
 * answers with a permanent redirect through the proxy, never round in a circle, never over a page
 * that answers; the ones added by hand, and what is refused. And a text with no room for a new address,
 * or for the new name of a category, which keeps what it had.
 */

vi.mock('next/cache', () => ({ cacheLife: () => {}, cacheTag: () => {}, updateTag: () => {}, revalidateTag: () => {}, refresh: () => {}, io: async () => {} }))

const PASSWORD = 'stitchford-office-2026'
const EMAIL = { owner: 'priya@stitchford.com', manager: 'arjun@stitchford.com', assistant: 'neha@stitchford.com' } as const
const office: Partial<Record<StaffRole, Browser>> = {}

beforeAll(async () => {
  execFileSync('sh', ['-c', 'npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts'], { env: process.env, stdio: 'pipe' })
  await db.delete(rateLimitHits)
  for (const role of ['owner', 'manager', 'assistant'] as const) {
    office[role] = newBrowser()
    const signed = await asBrowser(office[role]!, () => signInStaff(EMAIL[role], PASSWORD))
    if (!signed.ok) throw new Error(`could not sign in ${role}`)
  }
}, 180_000)

const as = <T,>(role: StaffRole, run: () => Promise<T>): Promise<T> => asBrowser(office[role]!, run)
function form(fields: Record<string, string | number>): FormData {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.append(name, String(value))
  return data
}
const change = (fields: Record<string, string | number>, role: StaffRole = 'manager') => as(role, () => changeAddressAction(null, form(fields)))
const page = async (href: string) => (await db.select().from(contentPages).where(eq(contentPages.href, href)))[0]!
const story = async (slug: string) => (await db.select().from(journalStories).where(eq(journalStories.slug, slug)))[0]!

/** What the shop answers: "next", "404", or where it sends the visitor. */
async function visit(path: string): Promise<string> {
  const answer = await proxy(new NextRequest(`http://localhost:3000${path}`))
  if (answer.headers.get('x-middleware-rewrite')?.includes('/_not-found')) return '404'
  const location = answer.headers.get('location')
  if (!location) return 'next'
  expect(answer.status).toBe(308)
  // Asked for again each time: a browser that kept it would go round once the address is changed back.
  expect(answer.headers.get('cache-control')).toBe('no-cache')
  return location.replace('http://localhost:3000', '')
}

describe('a page’s address', () => {
  it('changes with every link to it, published and in drafts, and the old address leads to the new one, keeping the query', async () => {
    const row = await page('/help/faqs')
    const returns = await page('/help/returns')
    const draft = { ...(returns.published as object), blocks: [{ type: 'p', text: 'See [FAQs](/help/faqs#washing).' }] as Block[] }
    expect((await as('manager', () => savePageAction(null, form({ id: returns.id, version: returns.version, value: JSON.stringify(draft), intent: 'draft' })))).ok).toBe(true)
    const menus = JSON.stringify((await readDocument('settings.menus')).value)
    expect(menus).toContain('"/help/faqs"')

    expect(await change({ kind: 'page', id: row.id, version: row.version, section: 'help', slug: 'questions' }, 'assistant')).toMatchObject({ ok: false })
    expect(await change({ kind: 'page', id: row.id, version: row.version, section: 'help', slug: 'returns' })).toMatchObject({ ok: false, fieldErrors: { slug: 'The web address /help/returns is already in use. Please choose another.' } })
    expect(await change({ kind: 'page', id: row.id, version: row.version, section: 'offers', slug: 'care' })).toMatchObject({ ok: false, fieldErrors: { section: expect.any(String) } })

    const moved = await change({ kind: 'page', id: row.id, version: row.version, section: 'help', slug: 'questions' })
    expect(moved).toMatchObject({ ok: true })
    expect(moved.message).toMatch(/^The web address is now \/help\/questions\. .*Visitors who open \/help\/faqs are sent to the new address\.$/)

    expect(JSON.stringify((await readDocument('settings.menus')).value)).toBe(menus.replaceAll('"/help/faqs"', '"/help/questions"'))
    expect(JSON.stringify((await page('/help/returns')).draft)).toContain('[FAQs](/help/questions#washing)')
    expect((await pageHistory(returns.id))[0]).toMatchObject({ note: 'Links to /help/faqs now open /help/questions' })
    expect(await visit('/help/questions')).toBe('next')
    expect(await visit('/help/faqs?ref=mail')).toBe('/help/questions?ref=mail')
    expect(await visit('/HELP/faqs')).toBe('/help/questions')
    expect(await visit('/help/Faqs')).toBe('/help/questions')

    // An earlier version of another page comes back with the address as it is now.
    const first = (await pageHistory(returns.id)).find((r) => r.note === null && r.state === 'draft')!
    const restored = await as('manager', async () => restorePageAction(null, form({ id: returns.id, version: (await page('/help/returns')).version, revision: first.id })))
    expect(restored.ok).toBe(true)
    expect(JSON.stringify((await page('/help/returns')).draft)).toContain('/help/questions#washing')
  })

  it('never goes round: moved twice, every earlier address leads straight to the last; moved back, it answers itself', async () => {
    const again = await page('/help/questions')
    expect((await change({ kind: 'page', id: again.id, version: again.version, section: 'legal', slug: 'washing' })).ok).toBe(true)
    expect(await visit('/help/faqs')).toBe('/legal/washing')
    expect(await visit('/help/questions')).toBe('/legal/washing')
    const now = await page('/legal/washing')
    expect((await change({ kind: 'page', id: now.id, version: now.version, section: 'help', slug: 'faqs' })).ok).toBe(true)
    expect(await visit('/help/faqs')).toBe('next')
    expect(await visit('/help/questions')).toBe('/help/faqs')
    expect(await visit('/legal/washing')).toBe('/help/faqs')
    // While the page is unpublished its old addresses show Page not found, as it does.
    const care = await page('/help/faqs')
    expect((await as('manager', () => unpublishPageAction(null, form({ id: care.id, version: care.version })))).ok).toBe(true)
    expect(await visit('/legal/washing')).toBe('404')
    const list = await listOldAddresses(await linkChoices())
    expect(list.find((entry) => entry.path === '/legal/washing')).toMatchObject({ target: '/help/faqs', reason: 'moved', state: 'closed', by: 'Arjun Shah' })
  })

  it('keeps the old address of a page that went out at its time, before any save wrote that down', async () => {
    const care = await page('/help/faqs')
    const due = new Date(Date.now() - 60_000)
    await db.update(contentPages).set({ status: 'draft', published: null, publishedAt: null, publishedBy: null, draft: care.draft ?? care.published, scheduledAt: due, scheduledBy: null }).where(eq(contentPages.id, care.id))
    // The proxy looks an address up again at most once a second, unless the office says that its list changed.
    notePathsChanged('editorial')
    expect(await visit('/help/faqs')).toBe('next')
    expect(await change({ kind: 'page', id: care.id, version: care.version, section: 'help', slug: 'answers' })).toMatchObject({ ok: true })
    expect(await page('/help/answers')).toMatchObject({ status: 'published', scheduledAt: null, publishedAt: due })
    expect(await visit('/help/faqs')).toBe('/help/answers')
    const now = await page('/help/answers')
    expect((await change({ kind: 'page', id: now.id, version: now.version, section: 'help', slug: 'faqs' })).ok).toBe(true)
  })

  it('refuses a fixed page and a change made over a newer version', async () => {
    const terms = await page('/legal/terms')
    expect(await change({ kind: 'page', id: terms.id, version: terms.version, section: 'legal', slug: 'rules' })).toMatchObject({ ok: false, message: 'This is a fixed page, so its web address cannot be changed.' })
    const row = await page('/help/returns')
    expect(await change({ kind: 'page', id: row.id, version: row.version - 1, section: 'help', slug: 'send-back' })).toMatchObject({ ok: false, conflict: true })
  })
})

describe('a story, a category, a fabric and a product', () => {
  it('a story keeps its place as Read next', async () => {
    const row = await story('how-a-shirt-should-fit')
    expect((await change({ kind: 'story', id: row.id, version: row.version, slug: 'the-right-fit' })).ok).toBe(true)
    expect(await visit('/journal/how-a-shirt-should-fit')).toBe('/journal/the-right-fit')
    const others = await db.select().from(journalStories)
    expect(others.some((s) => (s.published as { readNext?: string } | null)?.readNext === 'the-right-fit')).toBe(true)
    expect(JSON.stringify(others)).not.toContain('how-a-shirt-should-fit')
  })

  it('a category keeps its introduction, its links and what its items are called', async () => {
    const [row] = await db.select().from(categories).where(eq(categories.slug, 'linen-shirts'))
    expect(await change({ kind: 'category', id: row!.id, version: row!.version, slug: 'sale' })).toMatchObject({ ok: false, fieldErrors: { slug: expect.any(String) } })
    // Its own words follow it too, and are no page that linked to it: the menus alone did.
    expect(await change({ kind: 'category', id: row!.id, version: row!.version, slug: 'linen' })).toEqual({
      ok: true,
      version: row!.version + 1,
      message: 'The web address is now /men/linen. One page or menu that linked to it was updated. Visitors who open /men/linen-shirts are sent to the new address.',
    })
    const [now] = await db.select().from(categories).where(eq(categories.id, row!.id))
    expect(now!.itemName ?? garmentWord(now!.slug, 'one-size')).toBe('Shirt')
    expect(await visit('/men/linen-shirts?size=M')).toBe('/men/linen?size=M')
    expect(await visit('/men/linen')).toBe('next')
    expect(JSON.stringify([(await readDocument('settings.menus')).value, (await readDocument('collections')).value, (await readDocument('home.men')).value])).not.toContain('linen-shirts')
  })

  it('a fabric keeps its place on the home page and its history', async () => {
    const [row] = await db.select().from(fabrics).where(eq(fabrics.slug, 'oxford-cotton'))
    // The home page alone linked to it: the second home page, which no screen shows, follows uncounted.
    expect((await change({ kind: 'fabric', id: row!.id, version: row!.version, slug: 'pima-oxford' })).message).toBe(
      'The web address is now /fabrics/pima-oxford. One page or menu that linked to it was updated. Visitors who open /fabrics/oxford-cotton are sent to the new address.',
    )
    expect(await visit('/fabrics/oxford-cotton')).toBe('/fabrics/pima-oxford')
    expect(await previousAddresses('/fabrics/pima-oxford')).toEqual(['/fabrics/oxford-cotton'])
    expect((await listActions({ entity: 'fabric', entityId: ['pima-oxford', 'oxford-cotton'] })).map((a) => a.label)).toContain('Web address changed')
  })

  it('a published product keeps its orders, its looks and the links to it', async () => {
    const [row] = await db.select().from(products).where(eq(products.slug, 'the-oxford-shirt'))
    expect(await as('assistant', () => changeProductAddressAction(null, form({ product: row!.slug, version: row!.version, slug: 'oxford' })))).toMatchObject({ ok: false })
    const moved = await as('manager', () => changeProductAddressAction(null, form({ product: row!.slug, version: row!.version, slug: 'the-classic-oxford' })))
    expect(moved).toMatchObject({ ok: true, slug: 'the-classic-oxford' })
    expect(await visit('/products/the-oxford-shirt')).toBe('/products/the-classic-oxford')
    expect(await visit('/products/the-classic-oxford')).toBe('next')
    expect(await db.select().from(orderLines).where(eq(orderLines.productSlug, 'the-oxford-shirt'))).toEqual([])
    const named = JSON.stringify([(await readDocument('home.men')).value, (await readDocument('collections')).value, await db.select({ details: products.details }).from(products)])
    expect(named).not.toContain('"the-oxford-shirt"')
    // The details form of someone who opened it before cannot put the old address back.
    expect(await as('manager', () => updateDetailsAction(null, form({ product: 'the-oxford-shirt', version: row!.version })))).toMatchObject({ ok: false })
  })
})

const add = (from: string, to: string, role: StaffRole = 'manager') => as(role, () => addOldAddressAction(null, form({ from, to })))

describe('an old address that leads to something not published yet', () => {
  const words = async (href: string) => JSON.stringify((await page(href)).published)

  it('follows a draft page to its new address, and the address the draft had, which nobody could open, is not kept', async () => {
    const added = await as('manager', async () => savePageAction(null, form({ section: 'offers', slug: 'diwali-2026', version: 0, value: await words('/help/returns'), intent: 'draft' })))
    if (!added.ok) throw new Error(added.message)
    expect(await add('/leaflet', '/offers/diwali-2026#top')).toMatchObject({ ok: true })
    expect(await visit('/leaflet')).toBe('404')

    const moved = await change({ kind: 'page', id: added.id!, version: added.version, section: 'offers', slug: 'diwali' })
    expect(moved).toMatchObject({ ok: true, message: 'The web address is now /offers/diwali.' })
    expect((await db.select().from(oldAddresses).where(eq(oldAddresses.path, '/leaflet')))[0]).toMatchObject({ target: '/offers/diwali#top', reason: 'added' })
    expect(await db.select().from(oldAddresses).where(eq(oldAddresses.path, '/offers/diwali-2026'))).toEqual([])

    const row = await page('/offers/diwali')
    expect(await as('manager', () => savePageAction(null, form({ id: row.id, version: row.version, value: JSON.stringify(row.draft), intent: 'publish' })))).toMatchObject({ ok: true })
    expect(await visit('/leaflet')).toBe('/offers/diwali#top')
    expect(await visit('/offers/diwali-2026')).toBe('404')
  })

  it('leaves the address a draft moves to where it leads until the draft is published, and never sends it to itself', async () => {
    const added = await as('manager', async () => savePageAction(null, form({ section: 'offers', slug: 'holi', version: 0, value: await words('/help/returns'), intent: 'draft' })))
    if (!added.ok) throw new Error(added.message)
    expect(await add('/offers/spring', '/men/new-in')).toMatchObject({ ok: true })
    expect(await add('/offers/colours', '/offers/holi')).toMatchObject({ ok: true })
    expect(await change({ kind: 'page', id: added.id!, version: added.version, section: 'offers', slug: 'spring' })).toMatchObject({ ok: true })
    expect(await visit('/offers/spring')).toBe('/men/new-in')
    expect((await db.select().from(oldAddresses).where(eq(oldAddresses.path, '/offers/colours')))[0]).toMatchObject({ target: '/offers/spring' })

    const row = await page('/offers/spring')
    expect(await change({ kind: 'page', id: row.id, version: row.version, section: 'offers', slug: 'colours' })).toMatchObject({ ok: true })
    expect(await db.select().from(oldAddresses).where(eq(oldAddresses.path, '/offers/colours'))).toEqual([])
    expect(await visit('/offers/colours')).toBe('404')
  })

  it('keeps the address a page had in the shop before it was removed and brought back', async () => {
    const added = await as('manager', async () => savePageAction(null, form({ section: 'offers', slug: 'summer-2026', version: 0, value: await words('/help/returns'), intent: 'publish' })))
    if (!added.ok) throw new Error(added.message)
    expect(await add('/summer', '/offers/summer-2026')).toMatchObject({ ok: true })
    expect(await as('manager', () => removePageAction(null, form({ id: added.id!, version: added.version })))).toMatchObject({ ok: true })
    expect(await as('manager', () => bringBackAction(null, form({ kind: 'page', id: added.id! })))).toMatchObject({ ok: true })
    const back = await page('/offers/summer-2026')
    expect(await change({ kind: 'page', id: back.id, version: back.version, section: 'offers', slug: 'summer-sale' })).toMatchObject({ ok: true, message: 'The web address is now /offers/summer-sale. Visitors who open /offers/summer-2026 are sent to the new address.' })
    const now = await page('/offers/summer-sale')
    expect(await as('manager', () => savePageAction(null, form({ id: now.id, version: now.version, value: JSON.stringify(now.draft), intent: 'publish' })))).toMatchObject({ ok: true })
    expect(await visit('/summer')).toBe('/offers/summer-sale')
    expect(await visit('/offers/summer-2026')).toBe('/offers/summer-sale')
  })

  it('follows a draft story and a draft product in the same way', async () => {
    const [source] = await db.select().from(journalStories).where(eq(journalStories.slug, 'oxford-poplin-or-linen'))
    const written = await as('manager', () => saveStoryAction(null, form({ slug: 'monsoon-2026', version: 0, value: JSON.stringify(source!.published), intent: 'draft' })))
    if (!written.ok) throw new Error(written.message)
    expect(await add('/monsoon', '/journal/monsoon-2026')).toMatchObject({ ok: true })
    expect(await change({ kind: 'story', id: written.id!, version: written.version, slug: 'monsoon' })).toMatchObject({ ok: true })
    const now = await story('monsoon')
    expect(await as('manager', () => saveStoryAction(null, form({ id: now.id, version: now.version, value: JSON.stringify(now.draft), intent: 'publish' })))).toMatchObject({ ok: true })
    expect(await visit('/monsoon')).toBe('/journal/monsoon')

    expect(await as('manager', () => duplicateProductAction(null, form({ product: 'the-linen-shirt', name: 'The Festive Shirt', slug: 'the-festive-shirt-2026', styleCode: 'FS-1', photographs: 'on' })))).toMatchObject({ ok: true })
    expect(await add('/festive-shirt', '/products/the-festive-shirt-2026')).toMatchObject({ ok: true })
    const [draft] = await db.select().from(products).where(eq(products.slug, 'the-festive-shirt-2026'))
    const details = { product: draft!.slug, version: draft!.version, slug: 'the-festive-shirt', name: draft!.name, fabricLine: draft!.fabricLine, categoryId: draft!.categoryId, fabricId: '', summary: draft!.summary, styleCode: 'FS-1', hsn: draft!.hsn, sizeSystem: draft!.sizeSystem, gstKind: draft!.gstRule.kind, countryOfOrigin: 'India' }
    expect(await as('manager', () => updateDetailsAction(null, form(details)))).toMatchObject({ ok: true, slug: 'the-festive-shirt' })
    expect((await db.select().from(oldAddresses).where(eq(oldAddresses.path, '/festive-shirt')))[0]).toMatchObject({ target: '/products/the-festive-shirt' })
    expect(await db.select().from(oldAddresses).where(eq(oldAddresses.path, '/products/the-festive-shirt-2026'))).toEqual([])
  })
})

describe('two people who change the address of one page at the same moment', () => {
  it('leave it with the first of them, the other is told so, and every address it had leads there', async () => {
    const both = async (kind: 'page' | 'story' | 'category' | 'fabric', row: { id: number; version: number }, slugs: [string, string], more: Record<string, string> = {}) => {
      const answers = await Promise.all(slugs.map((slug, person) => change({ kind, id: row.id, version: row.version, slug, ...more }, person ? 'owner' : 'manager')))
      expect(answers.map((answer) => answer.ok).sort(), kind).toEqual([false, true])
      expect(answers.find((answer) => !answer.ok), kind).toMatchObject({ conflict: true, message: expect.stringMatching(/^(?:Arjun Shah|Priya Nair) saved this at .+ Open the latest version to see their changes\.$/) })
      const [won, lost] = answers[0]!.ok ? slugs : [slugs[1], slugs[0]]
      return { won, lost }
    }
    const care = await page('/legal/accessibility')
    const legal = await both('page', care, ['access', 'reading-the-shop'], { section: 'legal' })
    expect([await visit('/legal/accessibility'), await visit(`/legal/${legal.won}`), await visit(`/legal/${legal.lost}`)]).toEqual([`/legal/${legal.won}`, 'next', '404'])
    const [denim] = await db.select().from(fabrics).where(eq(fabrics.slug, 'denim'))
    const fabric = await both('fabric', denim!, ['selvedge-denim', 'indigo-denim'])
    expect([await visit('/fabrics/denim'), await visit(`/fabrics/${fabric.lost}`)]).toEqual([`/fabrics/${fabric.won}`, '404'])
    const [shirts] = await db.select().from(categories).where(eq(categories.slug, 'denim-shirts'))
    const category = await both('category', shirts!, ['denim', 'jeans-shirts'])
    expect([await visit('/men/denim-shirts'), await visit(`/men/${category.lost}`)]).toEqual([`/men/${category.won}`, '404'])
    const read = await story('caring-for-cotton-and-linen')
    const written = await both('story', read, ['caring-for-cotton', 'cotton-care'])
    expect([await visit('/journal/caring-for-cotton-and-linen'), await visit(`/journal/${written.lost}`)]).toEqual([`/journal/${written.won}`, '404'])
    for (const [kind, id, slug] of [['fabric', denim!.id, 'denim'], ['category', shirts!.id, 'denim-shirts']] as const) {
      const version = kind === 'fabric' ? (await db.select().from(fabrics).where(eq(fabrics.id, id)))[0]!.version : (await db.select().from(categories).where(eq(categories.id, id)))[0]!.version
      expect(await change({ kind, id, version, slug })).toMatchObject({ ok: true })
    }
  })
})

describe('two people who change different addresses at the same moment', () => {
  it('each have theirs changed, whichever pages, stories, categories and fabrics they are', async () => {
    const table = { page: contentPages, story: journalStories, category: categories, fabric: fabrics } as const
    const row = async (kind: keyof typeof table, id: number) => (await db.select({ slug: table[kind].slug, version: table[kind].version }).from(table[kind]).where(eq(table[kind].id, id)))[0]!
    const [first, second] = await db.select().from(journalStories)
    const [shirts] = await db.select().from(categories).where(eq(categories.slug, 'cuban-collar-shirts'))
    const [poplin] = await db.select().from(fabrics).where(eq(fabrics.slug, 'cotton-poplin'))
    const story = { kind: 'story', id: first!.id } as const
    const faqs = { kind: 'page', id: (await page('/help/faqs')).id, section: 'help' } as const
    const pairs = [
      [faqs, { kind: 'page', id: (await page('/legal/cookies')).id, section: 'legal' }],
      [faqs, { kind: 'category', id: shirts!.id }],
      [story, { kind: 'fabric', id: poplin!.id }],
      [story, { kind: 'story', id: second!.id }],
    ] as const
    for (const pair of pairs) {
      const was = await Promise.all(pair.map(({ kind, id }) => row(kind, id)))
      // One that links to the other has a newer version once that one has moved: its change is asked for again on the latest.
      const move = async (person: 0 | 1, slug: string, again = true): Promise<unknown> => {
        const item = pair[person]
        const answer = await change({ ...item, version: (await row(item.kind, item.id)).version, slug }, person ? 'owner' : 'manager')
        return !answer.ok && answer.conflict && again ? move(person, slug, false) : answer
      }
      for (const end of ['-now', '']) {
        const slugs = was.map(({ slug }) => `${slug}${end}`)
        expect(await Promise.all([move(0, slugs[0]!), move(1, slugs[1]!)]), slugs.join(' and ')).toMatchObject([{ ok: true }, { ok: true }])
        expect(await Promise.all(pair.map(async ({ kind, id }) => (await row(kind, id)).slug))).toEqual(slugs)
      }
    }
  })

  it('and so have two products that name each other, while only the first gets an address that both were given', async () => {
    const both = () => db.select().from(products).where(inArray(products.id, ids)).orderBy(products.id)
    const ids = (await db.select({ id: products.id }).from(products).where(inArray(products.slug, ['the-linen-shirt', 'the-poplin-shirt']))).map((row) => row.id)
    const before = await both()
    const TAKEN = { ok: false, fieldErrors: { slug: 'This web address is already in use. Please choose another.' } }
    const move = async (slug: (index: number) => string) => {
      const now = await both()
      return Promise.all(now.map((row, index) => as(index ? 'owner' : 'manager', () => changeProductAddressAction(null, form({ product: row.slug, version: row.version, slug: slug(index) })))))
    }
    try {
      for (const [index, row] of before.entries()) await db.update(products).set({ details: { ...row.details, completeTheLook: [before[1 - index]!.slug] } }).where(eq(products.id, row.id))
      for (const round of [1, 2, 3, 4]) {
        const slugs = before.map(({ slug }) => `${slug}-${round}`)
        expect(await move((index) => slugs[index]!)).toMatchObject([{ ok: true }, { ok: true }])
        expect((await both()).map((row) => [row.slug, row.details.completeTheLook])).toEqual([[slugs[0], [slugs[1]]], [slugs[1], [slugs[0]]]])
      }
      const answers = await move(() => 'the-everyday-shirt')
      expect(answers.find((answer) => answer.ok)).toMatchObject({ ok: true, slug: 'the-everyday-shirt' })
      expect(answers.find((answer) => !answer.ok)).toMatchObject(TAKEN)

      const added = await Promise.all((['owner', 'manager'] as const).map((role) => as(role, () => createProductAction(null, form({ name: 'The Weekend Shirt', slug: 'the-weekend-shirt', categoryId: before[0]!.categoryId })))))
      expect(added.find((answer) => answer.ok)).toMatchObject({ ok: true, slug: 'the-weekend-shirt' })
      expect(added.find((answer) => !answer.ok)).toMatchObject(TAKEN)
    } finally {
      for (const row of before) await db.update(products).set({ slug: row.slug, details: row.details }).where(eq(products.id, row.id))
      await db.delete(oldAddresses).where(like(oldAddresses.path, '/products/the-%-shirt%'))
      await db.delete(products).where(eq(products.slug, 'the-weekend-shirt'))
    }
  })
})

describe('an address nobody can read', () => {
  it('is no page of the shop or the office: one with a broken percent sign, or a null character', async () => {
    for (const path of ['/order/%FF', '/order/SF-0419%00', '/journal/%E0%A4', '/admin/orders/%FF', '/admin/products/the-oxford-shirt%00', '/%00']) expect(await visit(path), path).toBe('404')
    expect(await visit('/order/SF-0419')).toBe('next')
  })
})

describe('Site, Old addresses', () => {
  it('sends a short address and an archived product’s to a page of the shop, until it is removed', async () => {
    expect(await visit('/diwali')).toBe('404')
    expect(await add('/diwali', '/men/new-in', 'assistant')).toMatchObject({ ok: false })
    expect(await add('Diwali', '/men/new-in')).toMatchObject({ ok: true, message: 'Visitors who open /diwali are now sent to /men/new-in.' })
    expect(await visit('/diwali')).toBe('/men/new-in')
    expect(await visit('/diwali/')).toBe('/men/new-in')
    expect(await add('/diwali', '/fabrics')).toMatchObject({ ok: false, fieldErrors: { from: '/diwali is already in the list. Remove it first to send it to another page.' } })

    const slug = 'the-poplin-shirt'
    const [row] = await db.select().from(products).where(eq(products.slug, slug))
    expect(row).toBeDefined()
    expect(await add(`/products/${slug}`, '/men/new-in')).toMatchObject({ ok: false, fieldErrors: { from: expect.stringContaining('is a page in the shop') } })
    expect((await as('manager', () => setStatusAction(null, form({ product: slug, status: 'archived' })))).ok).toBe(true)
    expect(await visit(`/products/${slug}`)).toBe('404')
    expect((await add(`/products/${slug}`, '/products/the-classic-oxford')).ok).toBe(true)
    expect(await visit(`/products/${slug}`)).toBe('/products/the-classic-oxford')
    // Back in the shop, the product is shown again, not the redirect.
    expect((await as('manager', () => setStatusAction(null, form({ product: slug, status: 'active' })))).ok).toBe(true)
    expect(await visit(`/products/${slug}`)).toBe('next')

    expect((await as('manager', () => removeOldAddressAction(null, form({ path: '/diwali' })))).ok).toBe(true)
    expect(await visit('/diwali')).toBe('404')
  })

  it('refuses the shop’s own addresses, a page that answers, another website and a target that is no page', async () => {
    for (const from of ['/bag', '/checkout', '/account/orders', '/admin/x', '/api/x', '/', '/men', '/journal', '/help/delivery', 'https://example.com/a']) {
      expect(await add(from, '/men/new-in'), from).toMatchObject({ ok: false, fieldErrors: { from: expect.any(String) } })
    }
    expect(await add('/eid', 'https://example.com')).toMatchObject({ ok: false, fieldErrors: { 'to.href': expect.any(String) } })
    expect(await add('/eid', '/help/nothing-here')).toMatchObject({ ok: false, fieldErrors: { 'to.href': expect.any(String) } })
    expect(await db.select().from(oldAddresses).where(eq(oldAddresses.path, '/eid'))).toEqual([])
  })

  it('leaves the menus’ other links as they were when a save follows a change of address', async () => {
    const menus = await readDocument('settings.menus')
    expect(await as('manager', () => saveDocumentAction(null, form({ key: 'settings.menus', version: menus.info.version, value: JSON.stringify(menus.value), intent: 'publish' })))).toMatchObject({ ok: true })
  })
})

describe('a text with no room for a new name or address', () => {
  /** A text of so many characters that ends with a link. */
  const upTo = (length: number, link: string) => `${'Soft, breathable shirts for warm days in the city and long weekends by the sea. '.repeat(20).slice(0, length - link.length - 1)} ${link}`
  const category = async (slug: string) => (await db.select().from(categories).where(eq(categories.slug, slug)))[0]!
  const saveWords = async (change: (words: CollectionsDocument) => CollectionsDocument) => {
    const { value, info } = await readDocument('collections')
    const words = change(value)
    expect(await as('manager', () => saveDocumentAction(null, form({ key: 'collections', version: info.version, value: JSON.stringify(words), intent: 'publish' })))).toMatchObject({ ok: true })
    return words
  }
  const addPage = async (slug: string, title: string, blocks: Block[], intent = 'publish') => {
    const value = { title, description: 'Shirts for the office and special occasions, in cotton and linen, delivered across India.', blocks }
    const saved = await as('manager', () => savePageAction(null, form({ section: 'offers', slug, version: 0, value: JSON.stringify(value), intent })))
    if (!saved.ok) throw new Error(saved.message)
    return saved
  }

  it('keeps the old name and says where, while every other link is renamed and no collection loses its words', async () => {
    const words = await saveWords((now) => ({
      ...now,
      introductions: { ...now.introductions, 'men/denim-shirts': upTo(395, '[Oxford shirts](/men/oxford-shirts)'), 'men/formal-shirts': 'See also our [Oxford shirts](/men/oxford-shirts).', 'men/sale': 'Our favourites of the season, now at lower prices.' },
    }))
    const row = await category('oxford-shirts')
    const renamed = await as('manager', () => updateCategoryAction(null, form({ id: row.id, version: row.version, name: 'Oxford and chambray shirts', description: row.description ?? '' })))
    expect(renamed).toMatchObject({ ok: true })
    expect(renamed.message).toMatch(
      /^Oxford and chambray shirts saved\. Links named “Oxford shirts” were also renamed in .*Collections.*\. In Collections, the old name remains where the new one would make a text too long\. Please change it there\.$/,
    )
    const introductions = { ...words.introductions, 'men/formal-shirts': 'See also our [Oxford and chambray shirts](/men/oxford-shirts).' }
    expect((await readStoredDocument('collections')).introductions).toEqual(introductions)
    expect((await readDocument('collections')).value.introductions).toEqual(introductions)
  })

  it('keeps the old address, which opens the new one, and the page stays in the shop', async () => {
    const link = '[Formal shirts](/men/formal-shirts)'
    const added = await addPage('office-wear', 'Office wear', [{ type: 'note', text: upTo(398, link) }, { type: 'p', text: `See our ${link}.` }])
    const row = await category('formal-shirts')
    const moved = await change({ kind: 'category', id: row.id, version: row.version, slug: 'formal-shirts-for-work' })
    expect(moved).toMatchObject({ ok: true })
    expect(moved.message).toMatch(
      /^The web address is now \/men\/formal-shirts-for-work\. 2 pages and menus that linked to it were updated\. Visitors who open \/men\/formal-shirts are sent to the new address\. In Office wear \(page\), the old address remains where the new one would make a text too long\.$/,
    )
    const shown = (await readPublishedPages()).find((one) => one.id === added.id)
    expect(shown?.document.blocks).toEqual([{ type: 'note', text: upTo(398, link) }, { type: 'p', text: 'See our [Formal shirts](/men/formal-shirts-for-work).' }])
    expect(await visit('/men/formal-shirts')).toBe('/men/formal-shirts-for-work')
    // The office knows where the link leads, and says nothing against it.
    const { linkChoices: known } = await editorContext()
    expect(known).toContainEqual({ href: '/men/formal-shirts', name: 'Formal shirts', group: 'Collections', off: 'old' })
    expect(isKnownSitePath('/men/formal-shirts', await sitePathIndex())).toBe(true)
  })

  it('keeps an address nobody could open yet too, so that the link leads to the page once it is published', async () => {
    const draft = await addPage('gifts', 'Gifts', [{ type: 'p', text: 'Shirts as gifts.' }], 'draft')
    await addPage('weddings', 'Weddings', [{ type: 'note', text: upTo(399, '[our gifts](/offers/gifts)') }])
    const moved = await change({ kind: 'page', id: draft.id!, version: draft.version, section: 'offers', slug: 'gifts-for-weddings' })
    expect(moved).toMatchObject({
      ok: true,
      message:
        'The web address is now /offers/gifts-for-weddings. Visitors who open /offers/gifts are sent to the new address. In Weddings (page), the old address remains where the new one would make a text too long.',
    })
    const row = await page('/offers/gifts-for-weddings')
    expect(await as('manager', () => savePageAction(null, form({ id: row.id, version: row.version, value: JSON.stringify(row.draft), intent: 'publish' })))).toMatchObject({ ok: true })
    expect(await visit('/offers/gifts')).toBe('/offers/gifts-for-weddings')
  })

  it('counts a link kept at an old address as one to the page it opens: before a page or an old address is removed, and in a rename', async () => {
    const placeOf = async (href: string, name: string) => ({ label: `${name} (page)`, officeHref: `/admin/site/pages/${(await page(href)).id}` })
    const weddings = await placeOf('/offers/weddings', 'Weddings')
    const gifts = await page('/offers/gifts-for-weddings')
    expect(await whereLinked('/offers/gifts-for-weddings')).toEqual([weddings])
    // What the lists of pages and of old addresses name.
    const linked = await linkedPlaces()
    expect([linked.get('/offers/gifts-for-weddings'), linked.get('/offers/gifts')]).toEqual([[weddings], [weddings]])
    expect(await as('manager', () => removePageAction(null, form({ id: gifts.id, version: gifts.version })))).toEqual({
      ok: false,
      message: '/offers/gifts-for-weddings cannot be removed while Weddings (page) links to it. Remove those links first.',
    })

    // A category's name is changed in the text that kept its old address too.
    const office = await page('/offers/office-wear')
    expect(await whereLinked('/men/formal-shirts-for-work')).toContainEqual(await placeOf('/offers/office-wear', 'Office wear'))
    const row = await category('formal-shirts-for-work')
    const renamed = await as('manager', () => updateCategoryAction(null, form({ id: row.id, version: row.version, name: 'Work shirts', description: row.description ?? '' })))
    expect(renamed.message).toBe('Work shirts saved. Links named “Formal shirts” were also renamed in Menus and footer and Office wear (page).')
    const shown = (await readPublishedPages()).find((one) => one.id === office.id)
    expect(shown?.document.blocks).toEqual([
      { type: 'note', text: upTo(398, '[Formal shirts](/men/formal-shirts)').replace('[Formal shirts]', '[Work shirts]') },
      { type: 'p', text: 'See our [Work shirts](/men/formal-shirts-for-work).' },
    ])

    // Once the old address has a page of its own, the link opens that one, and the other is linked from nowhere.
    await addPage('gifts', 'Gifts for him', [{ type: 'p', text: 'Shirts as gifts, for every occasion.' }])
    expect([await whereLinked('/offers/gifts'), await whereLinked('/offers/gifts-for-weddings')]).toEqual([[weddings], []])
    expect(await visit('/offers/gifts')).toBe('next')
  })

  it('takes the place of words kept at the new address for a collection the shop does not have', async () => {
    const slug = 'cuban-collar-and-resort-shirts'
    /** Words of a collection removed long ago, which nobody can write now. */
    const leave = async (change: (words: CollectionsDocument) => CollectionsDocument) =>
      db.update(siteDocuments).set({ published: change(await readStoredDocument('collections')) }).where(eq(siteDocuments.key, 'collections'))
    const own = await saveWords((now) => ({
      ...now,
      introductions: { ...now.introductions, 'men/cuban-collar-shirts': 'Our own words for these shirts.' },
      lookRows: [{ ...now.lookRows[0]!, slug: 'cuban-collar-shirts', title: 'Our own look' }],
    }))
    await leave((now) => ({
      ...now,
      introductions: { ...now.introductions, [`men/${slug}`]: 'Words left from another collection.' },
      lookRows: [...now.lookRows, { ...own.lookRows[0]!, slug, title: 'A look left from another collection' }],
    }))
    const row = await category('cuban-collar-shirts')
    expect(await change({ kind: 'category', id: row.id, version: row.version, slug })).toMatchObject({ ok: true })
    const words = await readStoredDocument('collections')
    expect(words.introductions[`men/${slug}`]).toBe('Our own words for these shirts.')
    expect(words.lookRows.map((look) => [look.slug, look.title])).toEqual([[slug, 'Our own look']])
    // A collection that has none of its own there takes nobody else's.
    await saveWords((now) => ({ ...now, lookRows: [] }))
    await leave((now) => ({ ...now, introductions: { ...now.introductions, 'men/holiday-shirts': 'Words left from another collection.' } }))
    const plain = await category('t-shirts')
    await db.update(siteDocuments).set({ published: sql`${siteDocuments.published} #- '{introductions,men/t-shirts}'` }).where(eq(siteDocuments.key, 'collections'))
    expect(await change({ kind: 'category', id: plain.id, version: plain.version, slug: 'holiday-shirts' })).toMatchObject({ ok: true })
    expect((await readStoredDocument('collections')).introductions).not.toHaveProperty('men/holiday-shirts')
  })
})
