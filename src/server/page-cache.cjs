'use strict'

/*
 * The page cache (Next.js `cacheHandler`, set in next.config.ts): Next.js's own file-system cache,
 * with one guard for turning a side of the shop on or off (spec/SIDES.md §18; the race is explained
 * in src/server/admin/README.md, "The sides and the cache").
 *
 * The race. A page that began rendering before the change was committed (so it read the sides, the
 * menus and the catalogue as they were) and is stored after the change expired its tags is dated by
 * the moment it is stored, not the moment its render began, so the tags' expiry does not catch it and
 * the page would be served with the old sides until it next expires. ('use cache' entries are dated
 * from the start of their work and are not affected: node_modules/next/dist/server/use-cache.)
 *
 * The guard. Every read of a key notes when it happened (the earliest read since the key was last
 * written: a render for it begins no earlier). When `site:sides` is expired (the toggle's action,
 * src/server/admin/shop-cache.ts), that moment is the fence. A page written afterwards whose first
 * read came before the fence (or, if it was never read, written within SETTLE_MS of the fence) may
 * have been drawn with the old sides: it is kept, but the next read treats it as missing, exactly as
 * an expired tag does, so the next visitor gets a page drawn after the change. Precise, whatever a
 * render's length, and at most one render more per page after each change.
 *
 * Plain CommonJS: Next.js requires this file itself at build and start, outside the bundle.
 */

// eslint-disable-next-line @typescript-eslint/no-require-imports -- CommonJS, loaded by Next.js itself
const FileSystemCache = require('next/dist/server/lib/incremental-cache/file-system-cache').default

/** The tag of `getShopScope()` (src/lib/site/documents.ts `SIDES_TAG`; tests/unit/sides-page-cache.test.ts checks they match). */
const SIDES_TAG = 'site:sides'
/** For a page written without a read of its own: how long after the fence it is not trusted. */
const SETTLE_MS = 10_000
/** The cached responses (pages, route handlers such as /sitemap.xml); data entries are left alone. */
const RESPONSES = new Set(['APP_PAGE', 'APP_ROUTE', 'PAGES'])

/** When `site:sides` was last expired on this server (ms since 1970), or 0. Module state: one per process, as the tags are. */
let fenceAt = 0
/** Per key: when it was first read since it was last written. */
const readSince = new Map()
/** Keys written by a render that may have begun before the fence. */
const suspect = new Set()

/** The sides changed now: renders already under way are not trusted. */
function noteSidesChanged(now = Date.now()) {
  fenceAt = now
}

/** Whether a page written at `now`, first read at `since` (undefined: not read), may have been drawn before the sides changed. */
function drawnBeforeFence(since, now) {
  if (!fenceAt || now < fenceAt) return false
  if (since === undefined) return now - fenceAt <= SETTLE_MS
  return since < fenceAt
}

class SidesAwarePageCache extends FileSystemCache {
  async get(key, ctx) {
    if (!readSince.has(key)) readSince.set(key, Date.now())
    const data = await super.get(key, ctx)
    // Treated as an expired tag is: missing, so the page is drawn again before it is served.
    if (data && suspect.has(key) && RESPONSES.has(ctx && ctx.kind)) return null
    return data
  }

  async set(key, data, ctx) {
    const since = readSince.get(key)
    readSince.delete(key)
    await super.set(key, data, ctx)
    if (data && RESPONSES.has(data.kind) && drawnBeforeFence(since, Date.now())) suspect.add(key)
    else suspect.delete(key)
  }

  async revalidateTag(tags, durations) {
    await super.revalidateTag(tags, durations)
    const list = typeof tags === 'string' ? [tags] : tags
    if (list.includes(SIDES_TAG)) noteSidesChanged()
  }
}

module.exports = SidesAwarePageCache
module.exports.default = SidesAwarePageCache
module.exports.SIDES_TAG = SIDES_TAG
module.exports.SETTLE_MS = SETTLE_MS
module.exports.drawnBeforeFence = drawnBeforeFence
module.exports.noteSidesChanged = noteSidesChanged
/** For tests: forget the fence and every note. */
module.exports.resetForTests = function resetForTests() {
  fenceAt = 0
  readSince.clear()
  suspect.clear()
}
