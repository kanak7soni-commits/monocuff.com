/**
 * Shops loaded by an earlier version, brought up to date by the steps that move stored content: the
 * pages that name the payment methods (migration 0022), the T-shirts section and the drawn wordmark
 * (0023), and the pages that state delivery in fixed words (0024). Each step changes only words the
 * shop was loaded with, and a second run changes nothing. The home page (0018), search words (0019)
 * and photograph colours (0021) are tested with their screens; the shop's name (0014) in
 * former-name.test.ts.
 */
import { execSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { and, eq, isNotNull, sql } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { CATEGORIES, FABRICS } from '@/server/data/catalogue'
import { db } from '@/server/db/client'
import { categories, contentPages, fabrics, products, siteDocuments } from '@/server/db/schema'
import { loadStartingContent } from '@/server/site/load'

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: process.env, stdio: 'pipe' })
})

beforeEach(async () => {
  await loadStartingContent(db, { reset: true })
})

/** A migration's statements on one connection, as scripts/migrate.ts runs them. */
async function run(file: string) {
  const statements = readFileSync(`drizzle/${file}.sql`, 'utf8').split('--> statement-breakpoint')
  await db.transaction(async (tx) => {
    for (const statement of statements) await tx.execute(sql.raw(statement))
  })
}

/** The steps that move words the shop was loaded with. */
const STEPS_OF_WORDS = readdirSync('drizzle')
  .filter((file) => /^00(?:2[2-9]|[3-9]\d)_\w+\.sql$/.test(file))
  .map((file) => file.replace('.sql', ''))
  .filter((file) => /"(?:content_pages|site_documents|journal_stories)"/.test(readFileSync(`drizzle/${file}.sql`, 'utf8')))

const page = async (href: string) => (await db.select().from(contentPages).where(eq(contentPages.href, href)))[0]!
const text = async (href: string) => JSON.stringify((await page(href)).published)

describe('pages that name the payment methods, with migration 0022', () => {
  /** A page as the earlier version loaded it, or as the owner has written it since. */
  const write = (href: string, change: (words: string) => string, column: 'published' | 'draft' = 'published') =>
    page(href).then((row) => db.update(contentPages).set({ [column]: JSON.parse(change(JSON.stringify(row.published))) as never }).where(eq(contentPages.href, href)))
  const NOW = 'You can pay by {{paymentMethods}}.'

  it('list the methods offered on the About page, in both of its earlier wordings and in a draft', async () => {
    expect(await text('/about')).toContain(NOW)
    const now = (await page('/about')).published
    for (const earlier of ['You can pay by UPI, credit or debit card, net banking or cash on delivery.', 'You can pay by UPI, credit or debit card, or net banking. {{cashOnDelivery}}.']) {
      await write('/about', (words) => words.replace(NOW, earlier))
      await db.update(contentPages).set({ draft: sql`${contentPages.published}` }).where(eq(contentPages.href, '/about'))
      expect(await text('/about')).toContain(earlier)
      for (const again of [1, 2]) {
        await run('0022_payment_words')
        const row = await page('/about')
        expect(row.published, `run ${again}`).toEqual(now)
        expect(row.draft, `run ${again}`).toEqual(now)
      }
      await loadStartingContent(db, { reset: true })
    }
  })

  it('show a question about one method only while it is offered, and leave the owner’s own words alone', async () => {
    const now = (await page('/help/faqs')).published
    const question = (words: string) => words.replace(',"offered":"upi"', '').replace('At checkout, you can pay by {{paymentMethods}}.', 'We also accept credit and debit cards (RuPay, Visa, Mastercard and American Express) and net banking.')
    // The keys of a stored value are in the database's own order, so the starting words are taken back from the page itself.
    await write('/help/faqs', (words) => {
      const document = JSON.parse(words) as object
      return JSON.stringify(document, (_, value: unknown) => {
        if (!value || typeof value !== 'object' || !('question' in value)) return value
        const rest = { ...value } as { offered?: string; question: string; answer: string }
        delete rest.offered
        return rest.question === 'Can I pay with UPI?' ? { ...rest, answer: question(rest.answer) } : value
      })
    })
    expect(await text('/help/faqs')).toContain('We also accept credit and debit cards')
    await run('0022_payment_words')
    expect((await page('/help/faqs')).published).toEqual(now)

    await write('/help/faqs', (words) => words.replaceAll('At checkout, you can pay by {{paymentMethods}}.', 'We take every card.'))
    const own = (await page('/help/faqs')).published
    await run('0022_payment_words')
    expect((await page('/help/faqs')).published).toEqual(own)
  })
})

describe('the T-shirts section and the drawn wordmark, with migration 0023', () => {
  const tShirts = and(eq(categories.side, 'men'), eq(categories.slug, 't-shirts'))
  const jersey = eq(fabrics.slug, 'cotton-jersey')

  it('are added to a shop loaded without them, hidden, and never twice', async () => {
    const [starting, fabric] = [CATEGORIES.find((c) => c.slug === 't-shirts')!, FABRICS.find((f) => f.slug === 'cotton-jersey')!]
    await db.delete(products).where(sql`${products.categoryId} = (select id from ${categories} where ${tShirts})`)
    await db.delete(categories).where(tShirts)
    await db.delete(fabrics).where(jersey)
    const before = { categories: await db.select().from(categories), fabrics: await db.select().from(fabrics) }
    for (const again of [1, 2]) {
      await run('0023_t_shirts')
      const rows = await db.select().from(categories).where(tShirts)
      expect(rows, `run ${again}`).toHaveLength(1)
      expect(rows[0]).toMatchObject({ name: starting.name, description: starting.description, hidden: true, version: 1, updatedBy: null })
      // Last in the list of categories, as in a new shop.
      expect(rows[0]!.sort).toBeGreaterThan(Math.max(...before.categories.map((c) => c.sort)))
      expect(await db.select().from(fabrics).where(jersey)).toMatchObject([{ name: fabric.name, origin: fabric.origin, weight: fabric.weight, usedFor: fabric.usedFor, description: fabric.description, swatchImage: fabric.swatchImage, version: 1, updatedBy: null }])
      expect(await db.select().from(categories)).toHaveLength(before.categories.length + 1)
      expect(await db.select().from(fabrics)).toHaveLength(before.fabrics.length + 1)
    }
  })

  it('stay as the owner has them, shown and renamed', async () => {
    await db.update(categories).set({ name: 'Tees', hidden: false, version: 3 }).where(tShirts)
    await run('0023_t_shirts')
    expect(await db.select().from(categories).where(tShirts)).toMatchObject([{ name: 'Tees', hidden: false, version: 3 }])
    expect(await db.select().from(categories).where(isNotNull(categories.id))).toHaveLength(CATEGORIES.length)
  })

  it('draw the wordmark in place of the name set as text, in a draft too, and leave a wordmark of the owner’s own', async () => {
    const store = eq(siteDocuments.key, 'settings.store')
    const wordmarks = async () => {
      const [row] = await db.select().from(siteDocuments).where(store)
      return [row!.published, row!.draft].map((value) => (value as { wordmark: string } | null)?.wordmark ?? null)
    }
    const write = (wordmark: string) =>
      db
        .update(siteDocuments)
        .set({ published: sql`jsonb_set(${siteDocuments.published}, '{wordmark}', to_jsonb(${wordmark}::text))`, draft: sql`jsonb_set(${siteDocuments.published}, '{wordmark}', to_jsonb(${wordmark}::text))` })
        .where(store)
    for (const [stored, shown] of [['Stitchford', 'stitchford'], ['Stitchford Men', 'Stitchford Men']] as const) {
      await write(stored)
      await run('0023_t_shirts')
      expect(await wordmarks()).toEqual([shown, shown])
    }
  })
})

describe('pages that state delivery in fixed words, with migration 0024', () => {
  /** Each sentence the step replaces: the page it is on (or the home page), as it was and as it is now. */
  const STEPS = readFileSync('drizzle/0024_delivery_words.sql', 'utf8')
    .split('--> statement-breakpoint')
    .map((statement) => {
      const words = /replace\("published"::text, '((?:[^']|'')*)', '((?:[^']|'')*)'\)/.exec(statement)!
      const [was, now] = [words[1]!, words[2]!].map((text) => text.replaceAll("''", "'")) as [string, string]
      return { was, now, href: /"href" = '([^']*)'/.exec(statement)?.[1] ?? null }
    })
  const HOME = sql`${siteDocuments.key} = 'home.men'`
  const published = async (href: string | null) =>
    (href ? (await page(href)).published : (await db.select().from(siteDocuments).where(HOME))[0]!.published) as object
  /** Puts one sentence in place of another in what is stored, as the database writes it. */
  async function put(href: string | null, from: string, to: string) {
    if (href) await db.update(contentPages).set({ published: sql`replace(${contentPages.published}::text, ${from}, ${to})::jsonb` }).where(eq(contentPages.href, href))
    else await db.update(siteDocuments).set({ published: sql`replace(${siteDocuments.published}::text, ${from}, ${to})::jsonb` }).where(HOME)
  }

  it('follow Settings, Delivery afterwards, word for word as a new shop does', async () => {
    const places = [...new Set(STEPS.map((step) => step.href))]
    expect(places).toHaveLength(6)
    const now = new Map(await Promise.all(places.map(async (href) => [href, await published(href)] as const)))
    for (const step of STEPS.toReversed().filter((s) => s.now)) await put(step.href, step.now, step.was)
    for (const href of places) expect(await published(href), String(href)).not.toEqual(now.get(href))
    for (const again of [1, 2]) {
      await run('0024_delivery_words')
      for (const href of places) expect(await published(href), `${href}, run ${again}`).toEqual(now.get(href))
    }
  })

  it('keep the owner’s own words', async () => {
    const own = 'Orders are dispatched within two working days and delivered across India.'
    await put('/help/delivery', 'Orders are dispatched {{dispatchTime}} and delivered across India.', own)
    await put('/about', 'Orders are dispatched {{dispatchTime}}.', 'We dispatch every order from Mumbai.')
    const before = [await published('/help/delivery'), await published('/about')]
    await run('0024_delivery_words')
    expect([await published('/help/delivery'), await published('/about')]).toEqual(before)
    expect(JSON.stringify(before)).toContain(own)
  })
})

describe('a shop loaded with this version', () => {
  it('is left exactly as it is by every step that moves stored words, with a draft of an earlier one beside it too', async () => {
    const everything = async () => ({
      pages: await db.select().from(contentPages).orderBy(contentPages.href),
      documents: await db.select().from(siteDocuments).orderBy(siteDocuments.key),
      categories: await db.select().from(categories).orderBy(categories.id),
      fabrics: await db.select().from(fabrics).orderBy(fabrics.id),
    })
    // A draft of each page waiting, the same words: a step that marks what is marked already would show in both.
    await db.update(contentPages).set({ draft: sql`${contentPages.published}` })
    const before = await everything()
    expect(before.pages.length).toBeGreaterThan(8)
    for (const step of STEPS_OF_WORDS) {
      await run(step)
      expect(await everything(), step).toEqual(before)
    }
    // Published in this version's words, the draft in the earlier ones: only the draft moves.
    const terms = eq(contentPages.href, '/legal/terms')
    const earlier = sql`replace(${contentPages.published}::text, ${'{"text": "Net banking with all major Indian banks", "offered": "netbanking"}'}, ${'"Net banking with all major Indian banks"'})::jsonb`
    await db.update(contentPages).set({ draft: earlier }).where(terms)
    expect((await page('/legal/terms')).draft).not.toEqual((await page('/legal/terms')).published)
    await run('0022_payment_words')
    const row = await page('/legal/terms')
    const { published } = before.pages.find((one) => one.href === '/legal/terms')!
    expect([row.published, row.draft]).toEqual([published, published])
  })
})

describe('an empty database', () => {
  it('is given nothing by the T-shirts step: the seed loads the whole range', async () => {
    await expect(
      db.transaction(async (tx) => {
        await tx.execute(sql`truncate ${categories}, ${fabrics} cascade`)
        for (const statement of readFileSync('drizzle/0023_t_shirts.sql', 'utf8').split('--> statement-breakpoint')) await tx.execute(sql.raw(statement))
        expect(await tx.select().from(categories)).toEqual([])
        expect(await tx.select().from(fabrics)).toEqual([])
        tx.rollback()
      }),
    ).rejects.toThrow(/rollback/i)
  })
})
