import { execFileSync } from 'node:child_process'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import './setup'
import { setProductStatus } from '@/server/admin/products'
import { readDocument, saveDocument } from '@/server/admin/site/documents'
import type { Actor } from '@/server/admin/site/engine'
import { listOfficePages, unpublishPage } from '@/server/admin/site/pages'
import { listOfficeStories, unpublishStory } from '@/server/admin/site/stories'
import { db } from '@/server/db/client'
import { categories, products, staff } from '@/server/db/schema'
import type { DocumentKey, DocumentValue } from '@/lib/site/documents'
import { publishEverything } from './site-everything'

/*
 * Whatever the owner switches off, hides or removes, every document, page and story can still be saved:
 * a change is never refused over words, links or products its author did not touch.
 */

let actor: Actor & { name: string }

beforeEach(async () => {
  execFileSync('npx', ['tsx', 'scripts/seed.ts'], { env: process.env, stdio: 'pipe' })
  actor = (await db.select({ id: staff.id, role: staff.role, name: staff.name }).from(staff).where(eq(staff.role, 'owner')))[0]!
}, 120_000)

async function change<K extends DocumentKey>(key: K, next: (value: DocumentValue<K>) => DocumentValue<K>) {
  const { value, info } = await readDocument(key)
  expect(await saveDocument(actor, key, next(value), info.version, { publish: true })).toMatchObject({ ok: true })
}

describe('every document, page and story can be published', () => {
  it('as the shop starts', async () => {
    expect(await publishEverything(actor)).toEqual([])
  })

  it('with what a shop may not offer switched off', async () => {
    await change('settings.policies', (policies) => ({ ...policies, expressOn: false, codOn: false, returnsBy: 'customer' }))
    await change('settings.contact', (contact) => ({ ...contact, whatsapp: { ...contact.whatsapp, on: false } }))
    await change('journal.index', (index) => ({ ...index, shown: false }))
    await change('fabrics.index', (index) => ({ ...index, shown: false }))
    expect(await publishEverything(actor)).toEqual([])
  })

  it('with the products, the categories, a story and a page out of the shop', async () => {
    const [story] = await listOfficeStories()
    await change('home.men', (home) => ({ ...home, journal: [story!.slug], look: ['the-oxford-shirt'] }))
    for (const { slug } of await db.select({ slug: products.slug }).from(products)) expect(await setProductStatus(actor, slug, 'archived')).toMatchObject({ ok: true })
    await db.update(categories).set({ hidden: true })
    expect(await unpublishStory(actor, story!.id, story!.version)).toMatchObject({ ok: true })
    const page = (await listOfficePages()).find((one) => !one.fixed)!
    expect(await unpublishPage(actor, page.id, page.version)).toMatchObject({ ok: true })
    // Saving puts a page or a story back in the shop, so what is out is left out of the round.
    expect(await publishEverything(actor, [story!.slug, page.href])).toEqual([])
  })
})
