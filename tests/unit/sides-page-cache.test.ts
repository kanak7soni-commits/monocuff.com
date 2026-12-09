import { createRequire } from 'node:module'
import { afterEach, describe, expect, it } from 'vitest'
import { SIDES_TAG } from '@/lib/site/documents'

/*
 * The page cache's guard for turning a side on or off (src/server/page-cache.cjs; spec/SIDES.md §18;
 * src/server/admin/README.md, "The sides and the cache"). Next.js dates a stored page by the moment
 * it is stored, so a page drawn with the old sides and stored just after the toggle expired its tags
 * would be served as fresh; the guard serves it as missing instead, so it is drawn again first.
 */

const require = createRequire(import.meta.url)
type Entry = { lastModified: number; value: { kind: string } } | null
interface PageCache {
  get(key: string, ctx: { kind: string }): Promise<Entry>
  set(key: string, data: unknown, ctx: object): Promise<void>
  revalidateTag(tags: string | string[], durations?: { expire?: number }): Promise<void>
}
const handler = require('../../src/server/page-cache.cjs') as {
  new (ctx: object): PageCache
  drawnBeforeFence(since: number | undefined, now: number): boolean
  noteSidesChanged(now?: number): void
  resetForTests(): void
  SETTLE_MS: number
  SIDES_TAG: string
}
const FileSystemCache = require('next/dist/server/lib/incremental-cache/file-system-cache').default as new (ctx: object) => PageCache

const options = { fs: undefined, serverDistDir: '/nonexistent', flushToDisk: false, maxMemoryCacheSize: 5_000_000, revalidatedTags: [] }
const page = (html: string) => ({ kind: 'APP_PAGE', html, rscData: undefined, headers: { 'x-next-cache-tags': 'site:settings,site:sides,_N_T_/layout' }, postponed: undefined, status: 200, segmentData: undefined })
const APP_PAGE = { kind: 'APP_PAGE' }
const tick = () => new Promise((resolve) => setTimeout(resolve, 5))
let n = 0
const freshKey = () => `/test/sides-page-cache/${++n}`

afterEach(() => handler.resetForTests())

describe('the guard’s tag', () => {
  it('is the tag the toggle expires (src/lib/site/documents.ts), written again in the CommonJS file', () => {
    expect(handler.SIDES_TAG).toBe(SIDES_TAG)
  })
})

describe('a page drawn while a side was turned off (the race)', () => {
  it('is served as fresh by the built-in cache: it is dated when it is stored, after the tags expired', async () => {
    const cache = new FileSystemCache(options)
    const key = freshKey()
    await cache.get(key, APP_PAGE) // the render begins (a miss)
    await tick()
    await cache.revalidateTag(['site:sides', 'site:settings'], { expire: 0 }) // the toggle
    await tick()
    await cache.set(key, page('Women and Men'), {}) // the render, drawn with the old sides, is stored
    expect((await cache.get(key, APP_PAGE))?.value.kind).toBe('APP_PAGE')
  })

  it('is drawn again before it is served by the shop’s page cache', async () => {
    const cache = new handler(options)
    const key = freshKey()
    await cache.get(key, APP_PAGE)
    await tick()
    await cache.revalidateTag(['site:sides', 'site:settings'], { expire: 0 })
    await tick()
    await cache.set(key, page('Women and Men'), {})
    expect(await cache.get(key, APP_PAGE)).toBeNull()
    // The page drawn for that visit, after the change, is trusted.
    await tick()
    await cache.set(key, page('Women only'), {})
    expect((await cache.get(key, APP_PAGE))?.value).toMatchObject({ html: 'Women only' })
  })

  it('trusts a page whose render began after the change, and leaves other tags alone', async () => {
    const cache = new handler(options)
    const before = freshKey()
    await cache.set(before, page('before'), {})
    await cache.revalidateTag('site:sides', { expire: 0 })
    await tick()
    const after = freshKey()
    await cache.get(after, APP_PAGE)
    await cache.set(after, page('after'), {})
    expect((await cache.get(after, APP_PAGE))?.value).toMatchObject({ html: 'after' })
    // A publish of anything else sets no fence.
    handler.resetForTests()
    const other = freshKey()
    await cache.get(other, APP_PAGE)
    await tick()
    await cache.revalidateTag('site:pages', { expire: 0 })
    await tick()
    await cache.set(other, page('page'), {})
    expect((await cache.get(other, APP_PAGE))?.value).toMatchObject({ html: 'page' })
  })
})

describe('the fence (drawnBeforeFence)', () => {
  it('distrusts a page first read before the fence, and one never read for a short while after it', () => {
    expect(handler.drawnBeforeFence(1_000, 2_000)).toBe(false) // no fence yet
    handler.noteSidesChanged(5_000)
    expect(handler.drawnBeforeFence(4_999, 5_100)).toBe(true)
    expect(handler.drawnBeforeFence(5_000, 5_100)).toBe(false)
    expect(handler.drawnBeforeFence(4_000, 4_500)).toBe(false) // written before the fence: the tags' expiry covers it
    expect(handler.drawnBeforeFence(undefined, 5_000 + handler.SETTLE_MS)).toBe(true)
    expect(handler.drawnBeforeFence(undefined, 5_001 + handler.SETTLE_MS)).toBe(false)
    // However long the render took.
    expect(handler.drawnBeforeFence(4_000, 5_000 + 10 * 60_000)).toBe(true)
  })
})
