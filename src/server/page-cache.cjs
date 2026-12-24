'use strict'

/*
 * The page cache of a shop on a server of its own (Next.js `cacheHandler`, set in next.config.ts): Next.js's own
 * file-system cache, with one guard. No page is served whose words were read before a change that it shows was published:
 * a side of the shop turned on or off (spec/SIDES.md §18), or anything saved in the office (src/server/admin/shop-cache.ts).
 *
 * Next.js serves no page stored before one of its tags expired. That leaves two kinds:
 *
 * - A page that began rendering before the change was saved, so it read the sides, the words and the catalogue as they
 *   were, and is stored after it. It is dated by the moment it is stored and would count as new. ('use cache' entries are
 *   dated from the start of their work: node_modules/next/dist/server/use-cache.) A render that spans a change is rare,
 *   but a cold server draws slowly enough for it: one begun by a visit just before a publish is stored just after it.
 * - A page kept on the disk from before the server was started, or built before that. What has expired since is
 *   remembered in memory only, so the shop writes it down and hears of it again (src/server/expired-tags.ts).
 *
 * So every read of a key notes when it happened (the earliest since the key was last written: a render for it begins no
 * earlier), and a page's words count as read then; for a page this copy of the shop has not drawn, SETTLE_MS before it was
 * stored, and for one drawn by the build, as the build began: it reads what its pages share once and draws them all with it,
 * for as long as that takes. A page one of whose tags expired after that is served as missing, exactly as an expired tag does it, so it is
 * drawn again for the next visitor: at most one render more per page after a change. `site:sides` counts for every page,
 * since every page shows the sides. Tags revalidated in the background ('max', the stock) do not count: their pages are
 * served stale by design.
 *
 * Not used on Vercel, which keeps the pages itself: next.config.ts leaves it out there, and `expireTags`
 * (src/server/admin/shop-cache.ts) expires the tags once more a little later.
 *
 * Plain CommonJS: Next.js requires this file itself at build and start, outside the bundle.
 */

/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS, loaded by Next.js itself */
const { statSync } = require('node:fs')
const { dirname, join } = require('node:path')
const FileSystemCache = require('next/dist/server/lib/incremental-cache/file-system-cache').default
const { tagsManifest } = require('next/dist/server/lib/incremental-cache/tags-manifest.external')

/** The tag of `getShopScope()` (src/lib/site/documents.ts `SIDES_TAG`; tests/unit/page-cache.test.ts checks they match). */
const SIDES_TAG = 'site:sides'
/** The header in which Next.js stores a page's tags (next/dist/lib/constants `NEXT_CACHE_TAGS_HEADER`). */
const TAGS_HEADER = 'x-next-cache-tags'
/** How long before it was stored the words of a page may have been read, when nobody noted it. */
const SETTLE_MS = 10_000
/** The cached responses (pages, route handlers such as /sitemap.xml); data entries are left alone. */
const RESPONSES = new Set(['APP_PAGE', 'APP_ROUTE', 'PAGES'])

/** Per key: when it was first read since it was last written. */
const readSince = new Map()
/** Per key: when the words of the page written last were read, at the earliest. */
const wordsFrom = new Map()

/** When this build began (its first file), and when all its pages were drawn (the list of them). Null where its files do not tell. */
let build
function builtBetween(serverDistDir) {
  const written = (file) => statSync(join(dirname(serverDistDir), file)).mtimeMs
  try {
    build ??= { from: Math.min(written('package.json'), written('BUILD_ID')), until: written('prerender-manifest.json') }
  } catch {
    build = null
  }
  return build
}

/** The clock Next.js dates pages and expired tags by. */
const clock = () => performance.timeOrigin + performance.now()

/** A response's tags, as Next.js stores them with it. */
function tagsOf(data) {
  const header = data.headers && data.headers[TAGS_HEADER]
  return typeof header === 'string' && header ? header.split(',') : []
}

/** When one of these tags, or the sides, last expired, or 0. One that is to expire later (the stock's) has not. */
function expiredAt(tags) {
  const now = clock()
  let at = 0
  for (const tag of [SIDES_TAG, ...tags]) {
    const expired = tagsManifest.get(tag)?.expired
    if (expired > at && expired <= now) at = expired
  }
  return at
}

class OfficeAwarePageCache extends FileSystemCache {
  async get(key, ctx) {
    if (!readSince.has(key)) readSince.set(key, clock())
    const data = await super.get(key, ctx)
    if (!data || !data.value || !RESPONSES.has(data.value.kind)) return data
    const from = wordsFrom.get(key) ?? this.keptFrom(data.lastModified)
    // Treated as an expired tag is: missing, so the page is drawn again before it is served.
    return expiredAt(tagsOf(data.value)) > from ? null : data
  }

  /** When the words were read, at the earliest, of a page kept since `stored`, which this copy has not drawn. */
  keptFrom(stored) {
    const built = builtBetween(this.serverDistDir)
    return Math.min(stored - SETTLE_MS, built && stored <= built.until ? built.from : Infinity)
  }

  async set(key, data, ctx) {
    const since = readSince.get(key)
    readSince.delete(key)
    await super.set(key, data, ctx)
    if (data && RESPONSES.has(data.kind)) wordsFrom.set(key, since ?? clock() - SETTLE_MS)
  }
}

module.exports = OfficeAwarePageCache
module.exports.default = OfficeAwarePageCache
module.exports.SIDES_TAG = SIDES_TAG
module.exports.SETTLE_MS = SETTLE_MS
