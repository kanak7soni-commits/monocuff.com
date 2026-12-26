/**
 * A database loaded while the shop was called monocuff (STITCHFORD.md §1; migration 0014): its
 * settings, pages, stories and pictures take the new name, drafts included, and its orders the new
 * number, while links to other sites, earlier versions and the seller on an order stay as they were.
 */
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { and, eq, sql } from 'drizzle-orm'
import { beforeAll, describe, expect, it } from 'vitest'
import { db } from '@/server/db/client'
import { contentPages, contentRevisions, journalStories, orders, productImages, siteDocuments, staffActions } from '@/server/db/schema'

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: process.env, stdio: 'pipe' })
})

/** What the shop was called, spelt as each place spelt it. The entry `stitchford_note` in the browser's storage came later, and never had another name. */
const older = (words: string) =>
  words
    .replaceAll('Stitchford Clothing', 'Monocuff Clothing')
    .replaceAll('Stitchford', 'monocuff')
    .replaceAll(/stitchford(?!_note\b)/g, 'monocuff')

const document = async (key: string) => (await db.select().from(siteDocuments).where(eq(siteDocuments.key, key)))[0]!
const page = async (href: string) => (await db.select().from(contentPages).where(eq(contentPages.href, href)))[0]!

describe('a database loaded while the shop was called monocuff', () => {
  it('takes the new name everywhere the site’s words hold it, and keeps its history, with migration 0014', async () => {
    const now = { store: await document('settings.store'), contact: await document('settings.contact'), menus: await document('settings.menus'), cookies: await page('/legal/cookies') }
    expect(JSON.stringify([now.store.published, now.contact.published, now.cookies.published])).toMatch(/stitchford/i)

    // As the earlier starting content stored it, with staff's own words and links beside it.
    const back = (value: unknown) => JSON.parse(older(JSON.stringify(value))) as never
    const menus = now.menus.published as { menuLinks: { label: string; href: string }[] }
    const links = (name: string, handle: string) => [
      { label: `${name} on Instagram`, href: `https://www.instagram.com/${handle}` },
      { label: 'Write to us', href: `mailto:hello@${handle === 'monocuff' && name === 'monocuff' ? 'monocuff' : 'stitchford'}.com` },
    ]
    await db.update(siteDocuments).set({ published: back(now.store.published), draft: { ...(now.store.published as object), name: 'monocuff', titleLine: 'shirts from monocuff' } }).where(eq(siteDocuments.key, 'settings.store'))
    await db.update(siteDocuments).set({ published: back(now.contact.published) }).where(eq(siteDocuments.key, 'settings.contact'))
    await db.update(siteDocuments).set({ published: { ...menus, menuLinks: [...menus.menuLinks, ...links('monocuff', 'monocuff')] } }).where(eq(siteDocuments.key, 'settings.menus'))
    await db.update(contentPages).set({ published: back(now.cookies.published) }).where(eq(contentPages.href, '/legal/cookies'))
    const [story] = await db.select().from(journalStories).where(eq(journalStories.slug, 'caring-for-cotton-and-linen'))
    await db.update(journalStories).set({ draft: { ...(story!.published as object), title: 'Monocuff’s guide to cotton. MONOCUFF' } as never }).where(eq(journalStories.id, story!.id))
    await db.update(productImages).set({ credit: 'monocuff' })
    await db.update(orders).set({ number: sql`'MC-' || substr(${orders.number}, 4)` })
    await db.update(staffActions).set({ entityId: sql`'MC-' || substr(${staffActions.entityId}, 4)` }).where(eq(staffActions.entity, 'order'))
    const [order] = await db.select().from(orders).where(eq(orders.number, 'MC-0396'))
    await db.update(orders).set({ seller: back(order!.seller) }).where(eq(orders.id, order!.id))
    const [version] = await db.select().from(contentRevisions).where(and(eq(contentRevisions.kind, 'document'), eq(contentRevisions.ref, 'settings.store')))
    await db.update(contentRevisions).set({ snapshot: back(version!.snapshot) }).where(eq(contentRevisions.id, version!.id))

    // The migration's statements on one connection, as scripts/migrate.ts runs them; a second run changes nothing.
    const statements = readFileSync('drizzle/0014_stitchford.sql', 'utf8').split('--> statement-breakpoint')
    for (const run of [1, 2]) {
      await db.transaction(async (tx) => {
        for (const statement of statements) await tx.execute(sql.raw(statement))
      })
      const store = await document('settings.store')
      // The wordmark was the name as written; the drawn one, in small letters, came later (migration 0023).
      expect(store.published, `run ${run}`).toEqual({ ...(now.store.published as object), wordmark: 'Stitchford' })
      expect(store.draft).toMatchObject({ name: 'Stitchford', titleLine: 'shirts from Stitchford' })
      expect((await document('settings.contact')).published).toEqual(now.contact.published)
      // The shop's own address changes; a page on another site keeps the address it has.
      expect(((await document('settings.menus')).published as typeof menus).menuLinks.slice(-2)).toEqual(links('Stitchford', 'monocuff'))
      expect((await page('/legal/cookies')).published).toEqual(now.cookies.published)
      expect((await db.select().from(journalStories).where(eq(journalStories.id, story!.id)))[0]!.draft).toMatchObject({ title: 'Stitchford’s guide to cotton. Stitchford' })
      expect(new Set((await db.select({ credit: productImages.credit }).from(productImages)).map((i) => i.credit))).toEqual(new Set(['Stitchford']))
      expect((await db.select({ number: orders.number }).from(orders)).map((o) => o.number).sort()).toEqual(['SF-0287', 'SF-0322', 'SF-0371', 'SF-0396'])
      expect((await db.select().from(staffActions).where(eq(staffActions.entity, 'order'))).map((a) => a.entityId)).toEqual(['SF-0371'])
      // Records of what was: the seller an order was placed with, and the first version of the settings.
      expect((await db.select().from(orders).where(eq(orders.id, order!.id)))[0]!.seller).toMatchObject({ legalName: 'Monocuff Clothing Private Limited' })
      expect((await db.select().from(contentRevisions).where(eq(contentRevisions.id, version!.id)))[0]!.snapshot).toMatchObject({ name: 'monocuff' })
    }
  })
})
