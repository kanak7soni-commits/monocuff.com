import { execSync } from 'node:child_process'
import { sql } from 'drizzle-orm'
import { tagsManifest } from 'next/dist/server/lib/incremental-cache/tags-manifest.external'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import './setup'
import { catalogueChangedAt, pathsChangedAt } from '@/lib/catalogue-changes'
import { db } from '@/server/db/client'
import { expiredTags } from '@/server/db/schema'
import { noteExpired } from '@/server/expired-tags'

/*
 * A shop on a server of its own, run as more than one copy or started again: what one publishes is written down, and every
 * other hears of it before it answers (src/server/expired-tags.ts). tests/e2e/two-copies.spec.ts shows it with real servers.
 */

/** Another running copy of the shop, which has heard of nothing yet. The framework's memory of expired tags is its own too. */
async function startCopy(): Promise<() => Promise<void>> {
  vi.resetModules()
  tagsManifest.clear()
  await import('./setup')
  return (await import('@/server/expired-tags')).hearExpired
}

const clock = () => performance.timeOrigin + performance.now()
const HOUR_MS = 3_600_000

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts', { env: process.env, stdio: 'pipe' })
})
beforeEach(async () => {
  await db.delete(expiredTags)
})
afterAll(async () => {
  tagsManifest.clear()
  await db.delete(expiredTags)
})

describe('a copy of the shop that starts', () => {
  it('hears how long ago each tag expired, so that only the pages of before are drawn again', async () => {
    await noteExpired(['catalog', 'site:pages'])
    await db.execute(sql`update expired_tags set at = at - interval '1 hour' where tag = 'catalog'`)
    const hear = await startCopy()
    await hear()
    expect(Math.abs(clock() - HOUR_MS - tagsManifest.get('catalog')!.expired!)).toBeLessThan(5_000)
    expect(clock() - tagsManifest.get('site:pages')!.expired!).toBeLessThan(5_000)
    expect(tagsManifest.get('site:pages')!.expired!).toBeLessThanOrEqual(clock())
  })

  it('starts with nothing where nothing was ever published', async () => {
    const hear = await startCopy()
    await hear()
    expect(tagsManifest.size).toBe(0)
  })
})

describe('a copy of the shop that is running', () => {
  it('counts everything it has as older than a change it has just heard of, once', async () => {
    const hear = await startCopy()
    await hear()
    tagsManifest.set('stock', { stale: 5 })
    await noteExpired(['stock', 'catalog'])
    const before = clock()
    await hear()
    const heardAt = tagsManifest.get('catalog')!.expired!
    expect(heardAt).toBeGreaterThanOrEqual(before)
    expect(tagsManifest.get('stock')).toEqual({ stale: 5, expired: heardAt })
    // Looked for again: the same change expires nothing drawn since.
    await hear()
    expect(tagsManifest.get('catalog')!.expired).toBe(heardAt)
    // The next change does.
    await noteExpired(['catalog'])
    await hear()
    expect(tagsManifest.get('catalog')!.expired).toBeGreaterThan(heardAt)
    expect(tagsManifest.get('stock')!.expired).toBe(heardAt)
  })

  it('hears of a change written down a little later than one made after it', async () => {
    const hear = await startCopy()
    await noteExpired(['catalog'])
    await hear()
    await db.execute(sql`insert into expired_tags select 'site:menus', at - interval '20 seconds' from expired_tags`)
    await hear()
    expect(clock() - tagsManifest.get('site:menus')!.expired!).toBeLessThan(5_000)
  })

  it('reads its lists of addresses again, for a product or a page added or taken away, only when there is news', async () => {
    const hear = await startCopy()
    await hear()
    await noteExpired(['catalog'])
    const before = Date.now()
    await hear()
    const read = catalogueChangedAt()
    expect(read).toBeGreaterThanOrEqual(before)
    expect(pathsChangedAt('collections')).toBeGreaterThanOrEqual(before)
    await new Promise((resolve) => setTimeout(resolve, 5))
    await hear()
    expect(catalogueChangedAt()).toBe(read)
  })
})

describe('what is written down', () => {
  it('holds one line for each tag, whoever publishes at the same moment', async () => {
    const tags = ['catalog', 'site:pages', 'site:menus', 'reviews', 'discounts']
    await Promise.all(Array.from({ length: 30 }, (_, i) => noteExpired(i % 2 ? tags : [...tags].reverse())))
    const rows = await db.select().from(expiredTags)
    expect(rows.map((row) => row.tag).sort()).toEqual([...tags].sort())
  })

  it('is tried again when the database does not answer', async () => {
    const insert = vi.spyOn(db, 'insert').mockImplementationOnce(() => {
      throw new Error('no answer')
    })
    await noteExpired(['catalog'])
    expect(insert).toHaveBeenCalledTimes(2)
    insert.mockRestore()
    expect((await db.select().from(expiredTags)).map((row) => row.tag)).toEqual(['catalog'])
  })

  it('never fails the change itself', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const insert = vi.spyOn(db, 'insert').mockImplementation(() => {
      throw new Error('no answer')
    })
    await noteExpired(['catalog'])
    expect(insert).toHaveBeenCalledTimes(3)
    expect(error).toHaveBeenCalledTimes(1)
    insert.mockRestore()
    error.mockRestore()
  })
})
