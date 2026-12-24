import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SIDES_TAG } from '@/lib/site/documents'

/*
 * The page cache's guard (src/server/page-cache.cjs; src/server/admin/README.md, "Publishing and the page cache"): no page
 * is served whose words were read before a change that it shows was published. Next.js dates a stored page by the moment it
 * is stored, so one drawn with the old words and stored just after the change expired its tags would be served as fresh;
 * and it remembers what has expired in memory only, so after a new start every page on the disk would be.
 */

const require = createRequire(import.meta.url)
const HANDLER = '../../src/server/page-cache.cjs'
const NEXT = 'next/dist/server/lib/incremental-cache'

type Entry = { lastModified: number; value: { kind: string; html?: string } } | null
interface PageCache {
  get(key: string, ctx: { kind: string }): Promise<Entry>
  set(key: string, data: unknown, ctx: object): Promise<void>
  revalidateTag(tags: string | string[], durations?: { expire?: number }): Promise<void>
}
type Handler = (new (ctx: object) => PageCache) & { SIDES_TAG: string; SETTLE_MS: number }
type Expired = Map<string, { stale?: number; expired?: number }>

const disk = mkdtempSync(join(tmpdir(), 'page-cache-'))
afterAll(() => rmSync(disk, { recursive: true, force: true }))

/** The page cache of a server that has just started: nothing in memory, and on the disk what was kept from before. */
function start(name = HANDLER) {
  for (const path of Object.keys(require.cache)) if (path.includes(NEXT) || path.endsWith('page-cache.cjs')) delete require.cache[path]
  const { nodeFs } = require('next/dist/server/lib/node-fs-methods') as { nodeFs: unknown }
  const found = require(name) as Handler | { default: Handler }
  const Cache = 'default' in found ? found.default : found
  const { tagsManifest } = require(`${NEXT}/tags-manifest.external`) as { tagsManifest: Expired }
  return { Cache, expired: tagsManifest, cache: new Cache({ fs: nodeFs, serverDistDir: join(disk, 'server'), flushToDisk: true, maxMemoryCacheSize: 5_000_000, revalidatedTags: [] }) }
}

const page = (html: string, tags = 'site:settings,site:sides,_N_T_/layout') => ({
  kind: 'APP_PAGE',
  html,
  rscData: Buffer.from(html),
  headers: { 'x-next-cache-tags': tags },
  postponed: undefined,
  status: 200,
  segmentData: undefined,
})
const APP_PAGE = { kind: 'APP_PAGE' }
const AT_ONCE = { expire: 0 }
const tick = () => new Promise((resolve) => setTimeout(resolve, 5))
let n = 0
const freshKey = () => `/page-${++n}`

let shop: ReturnType<typeof start>
beforeEach(() => {
  shop = start()
})
const shown = async (key: string, cache = shop.cache) => (await cache.get(key, APP_PAGE))?.value.html ?? null

it('knows the tag that a side turned on or off expires (src/lib/site/documents.ts), written again in the CommonJS file', () => {
  expect(shop.Cache.SIDES_TAG).toBe(SIDES_TAG)
})

describe('a page drawn while a side was turned off (the race)', () => {
  it('is served as fresh by the built-in cache: it is dated when it is stored, after the tags expired', async () => {
    const { cache } = start(`${NEXT}/file-system-cache`)
    const key = freshKey()
    await cache.get(key, APP_PAGE) // the render begins (a miss)
    await tick()
    await cache.revalidateTag(['site:sides', 'site:settings'], AT_ONCE) // the toggle
    await tick()
    await cache.set(key, page('Women and Men'), {}) // the render, drawn with the old sides, is stored
    expect(await shown(key, cache)).toBe('Women and Men')
  })

  it('is drawn again before it is served by the shop’s page cache', async () => {
    const { cache } = shop
    const key = freshKey()
    await cache.get(key, APP_PAGE)
    await tick()
    await cache.revalidateTag(['site:sides', 'site:settings'], AT_ONCE)
    await tick()
    await cache.set(key, page('Women and Men'), {})
    expect(await shown(key)).toBeNull()
    // The page drawn for that visit, after the change, is trusted.
    await tick()
    await cache.set(key, page('Women only'), {})
    expect(await shown(key)).toBe('Women only')
  })

  it('counts for every page, whatever its tags, and trusts one whose render began after the change', async () => {
    const { cache } = shop
    const begun = freshKey()
    await cache.get(begun, APP_PAGE)
    await tick()
    await cache.revalidateTag('site:sides', AT_ONCE)
    await tick()
    await cache.set(begun, page('begun before', 'catalog'), {})
    expect(await shown(begun)).toBeNull()
    const after = freshKey()
    await cache.get(after, APP_PAGE)
    await cache.set(after, page('begun after'), {})
    expect(await shown(after)).toBe('begun after')
  })
})

describe('a page drawn while the office published new words (the same race, for every tag expired at once)', () => {
  const RETURNS = 'site:pages,site:settings,_N_T_/layout,_N_T_/help/returns'

  it('is drawn again before it is served, when the page carries the tag the publish expired', async () => {
    const { cache } = shop
    const key = freshKey()
    await cache.get(key, APP_PAGE) // a visit just before the publish begins a render
    await tick()
    await cache.revalidateTag('site:pages', AT_ONCE) // Publish
    await tick()
    await cache.set(key, page('Couriers collect returns', RETURNS), {}) // stored after it, with the old words
    expect(await shown(key)).toBeNull()
    await tick()
    await cache.set(key, page('The starting words', RETURNS), {})
    expect(await shown(key)).toBe('The starting words')
  })

  it('leaves pages without the tag alone, and those of a tag revalidated in the background', async () => {
    const { cache } = shop
    const other = freshKey()
    const stocked = freshKey()
    await cache.get(other, APP_PAGE)
    await cache.get(stocked, APP_PAGE)
    await tick()
    await cache.revalidateTag('site:pages', AT_ONCE)
    await cache.revalidateTag('stock', { expire: 31_536_000 })
    await tick()
    await cache.set(other, page('a product page', 'catalog,site:settings,_N_T_/layout'), {})
    expect(await shown(other)).toBe('a product page')
    // The stock ('max'): its pages are served stale by design.
    await cache.set(stocked, page('Only 2 left in M', 'stock,catalog'), {})
    expect(await shown(stocked)).toBe('Only 2 left in M')
  })

  it('is not trusted for a short while after the change when nobody noted when its render began', async () => {
    const { cache, expired, Cache } = shop
    const clock = performance.timeOrigin + performance.now()
    expired.set('catalog', { expired: clock - Cache.SETTLE_MS + 1_000 })
    expired.set('site:pages', { expired: clock - Cache.SETTLE_MS - 1_000 })
    const recent = freshKey()
    const settled = freshKey()
    await cache.set(recent, page('₹849', 'catalog'), {})
    await cache.set(settled, page('Returns', 'site:pages'), {})
    expect(await shown(recent)).toBeNull()
    expect(await shown(settled)).toBe('Returns')
  })
})

describe('a page kept on the disk from before the server was started again', () => {
  const SETTLED = 60_000

  it('is served as it was when nothing it shows has changed since', async () => {
    const key = freshKey()
    await shop.cache.get(key, APP_PAGE)
    await shop.cache.set(key, page('The Oxford Shirt', 'catalog'), {})
    shop = start()
    shop.expired.set('site:pages', { expired: performance.timeOrigin + performance.now() })
    shop.expired.set('catalog', { expired: performance.timeOrigin + performance.now() - SETTLED })
    expect(await shown(key)).toBe('The Oxford Shirt')
  })

  it('is drawn again when a change to it was published after it was drawn, as the shop hears at the start', async () => {
    const key = freshKey()
    await shop.cache.get(key, APP_PAGE)
    await shop.cache.set(key, page('The Oxford Shirt', 'catalog'), {})
    await tick()
    const published = performance.timeOrigin + performance.now()
    shop = start()
    // Nobody tells it: Next.js itself has forgotten.
    expect(await shown(key)).toBe('The Oxford Shirt')
    shop = start()
    shop.expired.set('catalog', { expired: published })
    expect(await shown(key)).toBeNull()
    await shop.cache.set(key, page('The New Oxford Shirt', 'catalog'), {})
    expect(await shown(key)).toBe('The New Oxford Shirt')
  })

  it('is drawn again too when it was stored just after the change, with words that may be of before', async () => {
    const key = freshKey()
    const published = performance.timeOrigin + performance.now()
    await tick()
    await shop.cache.get(key, APP_PAGE)
    await shop.cache.set(key, page('The Oxford Shirt', 'catalog'), {})
    shop = start()
    shop.expired.set('catalog', { expired: published })
    expect(await shown(key)).toBeNull()
  })
})

describe('a page drawn by the build, which reads what its pages share once and then draws for as long as they take', () => {
  const now = () => performance.timeOrigin + performance.now()
  /** The files of a build that began `began` ms ago: its first one, its id, and the list of the pages it has drawn. */
  const written = (file: string, at: number) => {
    writeFileSync(join(disk, file), '')
    utimesSync(join(disk, file), new Date(at), new Date(at))
  }
  const built = (began: number) => {
    written('package.json', now() - began)
    written('BUILD_ID', now() - began / 2)
    written('prerender-manifest.json', now() + 1)
  }
  afterEach(() => ['package.json', 'BUILD_ID', 'prerender-manifest.json'].forEach((file) => rmSync(join(disk, file), { force: true })))

  it('is drawn again when a change was saved while the shop was being built, however long before the page was stored', async () => {
    const [changed, unchanged] = [freshKey(), freshKey()]
    await shop.cache.set(changed, page('The Oxford Shirt', 'catalog'), {})
    await shop.cache.set(unchanged, page('Returns', 'site:pages'), {})
    built(120_000)
    shop = start()
    // As the shop hears at its start: one change of the minute before the page was stored, one of before the build.
    shop.expired.set('catalog', { expired: now() - 60_000 })
    shop.expired.set('site:pages', { expired: now() - 130_000 })
    expect(await shown(changed)).toBeNull()
    expect(await shown(unchanged)).toBe('Returns')
  })

  it('is told apart from one drawn later, for a visit to a copy of the shop that ran before', async () => {
    built(120_000)
    const key = freshKey()
    await tick()
    await shop.cache.set(key, page('The Oxford Shirt', 'catalog'), {})
    shop = start()
    shop.expired.set('catalog', { expired: now() - 60_000 })
    expect(await shown(key)).toBe('The Oxford Shirt')
  })
})
