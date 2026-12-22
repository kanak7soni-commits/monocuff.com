import { execFileSync } from 'node:child_process'
import { eq } from 'drizzle-orm'
import { NextRequest } from 'next/server'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { asBrowser, newBrowser, type Browser } from './setup'
import { setStatusAction, updateDetailsAction } from '@/app/actions/admin/products'
import { addOldAddressAction, changeAddressAction, changeProductAddressAction, removeOldAddressAction } from '@/app/actions/admin/site/addresses'
import { saveDocumentAction } from '@/app/actions/admin/site/documents'
import { restorePageAction, savePageAction, unpublishPageAction } from '@/app/actions/admin/site/pages'
import type { Block } from '@/content/types'
import { garmentWord } from '@/lib/product-page'
import { signInStaff } from '@/server/admin/auth'
import { listActions } from '@/server/admin/audit'
import type { StaffRole } from '@/server/admin/permissions'
import { listOldAddresses, previousAddresses } from '@/server/admin/site/addresses'
import { readDocument } from '@/server/admin/site/documents'
import { pageHistory } from '@/server/admin/site/pages'
import { linkChoices } from '@/server/admin/site/paths'
import { db } from '@/server/db/client'
import { categories, contentPages, fabrics, journalStories, oldAddresses, orderLines, products, rateLimitHits } from '@/server/db/schema'
import { notePathsChanged } from '@/lib/catalogue-changes'
import { proxy } from '@/proxy'

/*
 * Change address (a page, story, category, fabric, product) and Site, Old addresses, against a real
 * database: the links and choices held in content follow, published and in drafts; the old address
 * answers with a permanent redirect through the proxy, never round in a circle, never over a page
 * that answers; the ones added by hand, and what is refused.
 */

vi.mock('next/cache', () => ({ cacheLife: () => {}, cacheTag: () => {}, updateTag: () => {}, revalidateTag: () => {}, refresh: () => {} }))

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
    expect((await change({ kind: 'category', id: row!.id, version: row!.version, slug: 'linen' })).ok).toBe(true)
    const [now] = await db.select().from(categories).where(eq(categories.id, row!.id))
    expect(now!.itemName ?? garmentWord(now!.slug, 'one-size')).toBe('Shirt')
    expect(await visit('/men/linen-shirts?size=M')).toBe('/men/linen?size=M')
    expect(await visit('/men/linen')).toBe('next')
    expect(JSON.stringify([(await readDocument('settings.menus')).value, (await readDocument('collections')).value, (await readDocument('home.men')).value])).not.toContain('linen-shirts')
  })

  it('a fabric keeps its place on the home page and its history', async () => {
    const [row] = await db.select().from(fabrics).where(eq(fabrics.slug, 'oxford-cotton'))
    expect((await change({ kind: 'fabric', id: row!.id, version: row!.version, slug: 'pima-oxford' })).ok).toBe(true)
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

describe('Site, Old addresses', () => {
  const add = (from: string, to: string, role: StaffRole = 'manager') => as(role, () => addOldAddressAction(null, form({ from, to })))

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
