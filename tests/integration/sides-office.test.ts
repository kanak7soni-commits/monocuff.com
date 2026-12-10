import { execFileSync } from 'node:child_process'
import { and, desc, eq, isNull } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { asBrowser, newBrowser, type Browser } from './setup'
import { sideDialogAction, turnSideAction } from '@/app/actions/admin/site/sides'
import { SIDES_TAG } from '@/lib/site/documents'
import { signInStaff } from '@/server/admin/auth'
import type { StaffRole } from '@/server/admin/permissions'
import { SIDE_TAGS } from '@/server/admin/shop-cache'
import { loadSidesScreen, readSides, sideImpact, worthReadingFor } from '@/server/admin/site/sides'
import { addToBag } from '@/server/cart'
import { listProducts } from '@/server/catalog'
import { db } from '@/server/db/client'
import { cartLines, contentRevisions, notifyRequests, outbox, products, rateLimitHits, siteDocuments, staffActions, variants, wishlistItems } from '@/server/db/schema'
import { getShopScope } from '@/server/site/sides'
import { addToWishlist } from '@/server/wishlist'

/*
 * Catalogue, Women and Men (spec/SIDES.md §18.1, §19, §20, §23.2), through the office's actions
 * against a real database: only the owner turns a side off or on (a manager and an assistant are
 * refused, and read the screen), the last side open is kept, a form older than the setting is
 * refused naming who changed it; the change writes the setting, its revision and the audit entry
 * with the numbers agreed to, expires every tag the sides touch, and on turning on answers the
 * waiting Notify me requests in the same transaction. The dialogs' numbers match the database, and
 * "Worth reading again" names what the starting content needs read.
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
const shopper = newBrowser()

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
  await db.update(siteDocuments).set({ published: { women: true, men: true } }).where(eq(siteDocuments.key, 'settings.sides'))
})

beforeEach(() => {
  cache.tags = []
  cache.refreshed = 0
})

const as = <T,>(role: StaffRole, run: () => Promise<T>): Promise<T> => asBrowser(office[role]!, run)

function form(fields: Record<string, string | number>): FormData {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.append(name, String(value))
  return data
}

async function turn(role: StaffRole, side: 'women' | 'men', open: boolean, note = '') {
  const { version } = await readSides()
  return as(role, () => turnSideAction(null, form({ side, open: open ? 'on' : 'off', version, note })))
}

async function variantOf(slug: string, size: string) {
  const [row] = await db
    .select({ id: variants.id, productId: products.id, stock: variants.stock })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(and(eq(products.slug, slug), eq(variants.size, size)))
  return row!
}

const lastAudit = async () => (await db.select().from(staffActions).where(and(eq(staffActions.entity, 'site'), eq(staffActions.entityId, 'settings.sides'))).orderBy(desc(staffActions.id)).limit(1))[0]

describe('who may turn a side off (§20.1)', () => {
  it('refuses a manager and an assistant, and lets them read the screen', async () => {
    for (const role of ['manager', 'assistant'] as const) {
      const refused = await turn(role, 'men', false)
      expect(refused.ok, role).toBe(false)
      expect((await as(role, () => sideDialogAction('men', false))).ok, role).toBe(false)
    }
    expect((await readSides()).scope.state).toBe('both')
    const screen = await loadSidesScreen()
    expect(screen.rows.map((r) => [r.side, r.open])).toEqual([
      ['women', true],
      ['men', true],
    ])
    expect(screen.history).toEqual([])
    expect(screen.unisex.names).toEqual(['The Driving Gloves'])
  })
})

describe('the dialog’s numbers (§20.3, §20.4)', () => {
  it('match the database, with the starting catalogue and some customers waiting', async () => {
    const reading = await variantOf('the-reading-coat', '44')
    await asBrowser(shopper, async () => {
      await addToBag((await variantOf('the-reading-coat', '40')).id)
      await addToWishlist(reading.productId)
    })
    await db.insert(notifyRequests).values([
      { variantId: reading.id, contact: 'rohan@example.in' },
      { variantId: reading.id, contact: 'kabir@example.in' },
    ])

    const men = await sideImpact('men')
    expect(men).toMatchObject({
      side: 'men',
      collections: 8,
      stories: 1,
      products: ['The Reading Coat', 'The Moss Crew', 'The Merino Crew'],
      unisex: ['The Driving Gloves'],
      fabrics: ['Loden', 'Lambswool'],
      thenSells: { own: 7, unisex: 1, categoriesWithItems: 4 },
      bags: 1,
      wishlists: 1,
      notifyWaiting: 2,
      // Size 44 is sold out, so nobody is told yet.
      notifyToSend: 0,
    })
    const women = await sideImpact('women')
    expect(women).toMatchObject({ products: expect.arrayContaining(['The Ink Coat']), thenSells: { own: 3, unisex: 1, categoriesWithItems: 3 }, fabrics: ['Double-faced wool', 'Washed silk'] })
    expect(women.products).toHaveLength(7)

    const words = await as('owner', () => sideDialogAction('men', false))
    expect(words.ok).toBe(true)
    if (!words.ok) return
    const lines = words.words.sections.flatMap((s) => s.lines.map((l) => l.parts.map((p) => p.text).join('')))
    expect(lines).toContain('The shop will then sell 8 products: 7 women’s and the Driving Gloves, in 4 categories with items.')
    expect(lines).toContain('1 bag and 1 wishlist hold these products. Customers see them as no longer available, and checkout leaves them out. Nothing is removed.')
    expect(lines).toContain('2 Notify me requests wait until Men is on again.')
  })

  it('lists what is worth reading again with the starting content, and nothing that reads well', async () => {
    const men = (await worthReadingFor('men')).map((w) => w.text)
    expect(men).toContain('Wool that lasts: one photograph shows the Reading Coat, so it will not show.')
    expect(men).toContain('Shirts & blouses and Trousers & skirts have no items, so two of the six links in the women’s menu lead to an empty page. You can hide them in Categories until they have something in them.')
    expect(men.some((t) => /Read next is a men’s story/.test(t))).toBe(true)
    // "Tailoring roles" is the craft, and Loden is also a colour on sale: neither is listed.
    expect(men.some((t) => /tailoring roles/i.test(t))).toBe(false)
    expect(men.some((t) => /“Loden”/.test(t))).toBe(false)

    const women = (await worthReadingFor('women')).map((w) => w.text)
    expect(women).toContain('What happens at a fitting: one photograph shows the Ink Coat, so it will not show.')
    expect(women).toContain('Why we still cut one layer at a time: no piece in Shop the story stays on sale, so the story ends with Read next.')
    expect(women).toContain('Tailoring, Shirts and Trousers have no items, so three of the six links in the men’s menu lead to an empty page. You can hide them in Categories until they have something in them.')
  })
})

describe('turning Men off and on again (§18.1, §19, §20.5, §20.6)', () => {
  it('turns Men off for the owner: the setting, its revision, the audit entry with the numbers, every tag', async () => {
    const before = await readSides()
    const result = await turn('owner', 'men', false, 'Between seasons, until March')
    expect(result).toMatchObject({ ok: true, message: 'Men is off. The shop now shows Women only.', state: 'women' })
    const after = await readSides()
    expect(after.sides).toEqual({ women: true, men: false })
    expect(after.version).toBe(before.version + 1)
    expect((await getShopScope()).state).toBe('women')
    expect((await listProducts({ side: 'men' })).length).toBe(0)

    const audit = await lastAudit()
    expect(audit!.action).toBe('sides.turned_off')
    expect(audit!.detail).toMatchObject({
      side: 'men',
      state: 'women',
      note: 'Between seasons, until March',
      version: after.version,
      counts: { products: 3, collections: 8, stories: 1, fabrics: 2, bags: 1, wishlists: 1, notifyWaiting: 2, notifySent: 0 },
    })
    const [revision] = await db.select().from(contentRevisions).where(and(eq(contentRevisions.ref, 'settings.sides'), eq(contentRevisions.version, after.version)))
    expect(revision).toMatchObject({ kind: 'document', state: 'published', snapshot: { women: true, men: false }, note: 'Between seasons, until March' })

    const expired = cache.tags.filter((t) => typeof t[1] === 'object').map((t) => t[0])
    for (const tag of SIDE_TAGS) expect(expired, tag).toContain(tag)
    expect(expired).toContain(SIDES_TAG)
    expect(cache.refreshed).toBe(1)

    // Nothing is deleted: the bag line and the wishlist entry are kept.
    expect((await db.select().from(cartLines)).length).toBe(1)
    expect((await db.select().from(wishlistItems)).length).toBe(1)

    const screen = await loadSidesScreen()
    expect(screen.rows.find((r) => r.side === 'men')).toMatchObject({ open: false, waiting: { bags: 1, wishlists: 1, notify: 2 } })
    expect(screen.history[0]).toMatchObject({ side: 'men', open: false, by: 'Priya Nair', note: 'Between seasons, until March' })
  })

  it('refuses turning off the last side open, a change to what is already so, and a form older than the setting', async () => {
    const lastSide = await turn('owner', 'women', false)
    expect(lastSide).toMatchObject({ ok: false, message: 'Keep Women or Men open: the shop needs at least one.' })
    expect((await turn('owner', 'men', false)).ok).toBe(false)
    const { version } = await readSides()
    const stale = await as('owner', () => turnSideAction(null, form({ side: 'men', open: 'on', version: version - 1 })))
    expect(stale.ok).toBe(false)
    expect(stale.message).toMatch(/^Priya Nair changed this .+\. Open the latest version to see their change\.$/)
    expect((await readSides()).sides).toEqual({ women: true, men: false })
  })

  it('turns Men on again, answering the waiting requests in stock once, in the same change', async () => {
    const reading = await variantOf('the-reading-coat', '44')
    // Stock arrived while Men was off: nobody was told.
    await db.update(variants).set({ stock: 3 }).where(eq(variants.id, reading.id))
    expect((await sideImpact('men')).notifyToSend).toBe(2)
    const words = await as('owner', () => sideDialogAction('men', true))
    expect(words.ok && words.words.sections[0]!.lines.map((l) => l.parts.map((p) => p.text).join(''))).toContain(
      '2 customers asked to hear when a size is back, and it is in stock now. Each is sent one message, as promised.',
    )

    const result = await turn('owner', 'men', true, 'New season')
    expect(result).toMatchObject({ ok: true, message: 'Men is on again. The shop shows Women and Men.', state: 'both' })
    const sent = await db.select().from(outbox).where(eq(outbox.template, 'back-in-stock'))
    expect(sent.map((m) => m.recipient).sort()).toEqual(['kabir@example.in', 'rohan@example.in'])
    expect(await db.select().from(notifyRequests).where(isNull(notifyRequests.notifiedAt))).toEqual([])
    const audit = await lastAudit()
    expect(audit).toMatchObject({ action: 'sides.turned_on', detail: { side: 'men', state: 'both', note: 'New season', counts: { notifySent: 2 } } })

    // Everything is back as it was (§19).
    expect((await listProducts({ side: 'men' })).map((p) => p.slug).sort()).toEqual(['the-driving-gloves', 'the-merino-crew', 'the-moss-crew', 'the-reading-coat'])
    const screen = await loadSidesScreen()
    expect(screen.rows.every((r) => r.open)).toBe(true)
    expect(screen.history.map((h) => [h.side, h.open])).toEqual([
      ['men', true],
      ['men', false],
    ])
    // A second turn on is refused, and sends nothing again.
    expect((await turn('owner', 'men', true)).ok).toBe(false)
    expect((await db.select().from(outbox).where(eq(outbox.template, 'back-in-stock'))).length).toBe(2)
    await db.update(variants).set({ stock: reading.stock }).where(eq(variants.id, reading.id))
  })

  it('goes from one side to the other in two changes, never both off', async () => {
    expect((await turn('owner', 'women', false)).ok).toBe(true)
    expect((await readSides()).scope.state).toBe('men')
    expect((await turn('owner', 'men', false)).ok).toBe(false)
    expect((await turn('owner', 'women', true)).ok).toBe(true)
    expect((await readSides()).scope.state).toBe('both')
  })
})
