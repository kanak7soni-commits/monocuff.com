'use strict'

/*
 * The page cache (Next.js `cacheHandler`, set in next.config.ts): Next.js's own file-system cache,
 * with one guard for changes made in the office: a side of the shop turned on or off (spec/SIDES.md
 * §18), and every publish that expires a tag at once (src/server/admin/shop-cache.ts). The race is
 * explained in src/server/admin/README.md, "The sides and the cache".
 *
 * The race. A page that began rendering before the change was committed (so it read the sides, the
 * words and the catalogue as they were) and is stored after the change expired its tags is dated by
 * the moment it is stored, not the moment its render began, so the tags' expiry does not catch it and
 * the page would be served with the old words until it next expires. ('use cache' entries are dated
 * from the start of their work and are not affected: node_modules/next/dist/server/use-cache.) A
 * render that spans a publish is rare, but a cold server draws slowly enough for it: a background
 * render begun by a visit just before the publish is stored just after it.
 *
 * The guard. Every read of a key notes when it happened (the earliest read since the key was last
 * written: a render for it begins no earlier). When a tag is expired at once, that moment is the
 * tag's fence; `site:sides` fences every page, since every page shows the sides. A page written
 * afterwards, carrying a fenced tag, whose first read came before the fence (or, if it was never
 * read, written within SETTLE_MS of the fence) may have been drawn with the old words: it is kept,
 * but the next read treats it as missing, exactly as an expired tag does, so the next visitor gets a
 * page drawn after the change. Precise, whatever a render's length, and at most one render more per
 * page after each change. Tags revalidated in the background ('max', the stock) set no fence: their
 * pages are served stale by design.
 *
 * Not used on Vercel, which keeps the pages itself: next.config.ts leaves it out there, and
 * `expireTags` (src/server/admin/shop-cache.ts) expires the tags once more a little later.
 *
 * Plain CommonJS: Next.js requires this file itself at build and start, outside the bundle.
 */

// eslint-disable-next-line @typescript-eslint/no-require-imports -- CommonJS, loaded by Next.js itself
const FileSystemCache = require('next/dist/server/lib/incremental-cache/file-system-cache').default

/** The tag of `getShopScope()` (src/lib/site/documents.ts `SIDES_TAG`; tests/unit/sides-page-cache.test.ts checks they match). */
const SIDES_TAG = 'site:sides'
/** The header in which Next.js stores a page's tags (next/dist/lib/constants `NEXT_CACHE_TAGS_HEADER`). */
const TAGS_HEADER = 'x-next-cache-tags'
/** For a page written without a read of its own: how long after the fence it is not trusted. */
const SETTLE_MS = 10_000
/** The cached responses (pages, route handlers such as /sitemap.xml); data entries are left alone. */
const RESPONSES = new Set(['APP_PAGE', 'APP_ROUTE', 'PAGES'])

/** Per tag: when it was last expired at once on this server (ms since 1970). Module state: one per process, as the tags are. */
const fences = new Map()
/** Per key: when it was first read since it was last written. */
const readSince = new Map()
/** Keys written by a render that may have begun before a change to one of their tags. */
const suspect = new Set()

/** These tags were expired now: renders of their pages already under way are not trusted. */
function noteTagsExpired(tags, now = Date.now()) {
  for (const tag of tags) fences.set(tag, now)
}

/** The sides changed now: renders of every page already under way are not trusted. */
function noteSidesChanged(now = Date.now()) {
  noteTagsExpired([SIDES_TAG], now)
}

/** The latest fence that covers a page with these tags (every page is covered by the sides' fence), or 0. */
function fenceFor(tags) {
  let at = fences.get(SIDES_TAG) ?? 0
  for (const tag of tags) {
    const fence = fences.get(tag)
    if (fence !== undefined && fence > at) at = fence
  }
  return at
}

/**
 * Whether a page written at `now`, first read at `since` (undefined: not read), may have been drawn
 * before the change at `fenceAt` (by default, the sides' last change).
 */
function drawnBeforeFence(since, now, fenceAt = fences.get(SIDES_TAG) ?? 0) {
  if (!fenceAt || now < fenceAt) return false
  if (since === undefined) return now - fenceAt <= SETTLE_MS
  return since < fenceAt
}

/** A response's tags, as Next.js stores them with it. */
function tagsOf(data) {
  const header = data && data.headers && data.headers[TAGS_HEADER]
  return typeof header === 'string' && header ? header.split(',') : []
}

/** Whether a revalidation expires its tags at once (no durations, or `{ expire: 0 }`), as Next.js's own cache decides. */
function expiresAtOnce(durations) {
  return !durations || durations.expire === 0
}

class OfficeAwarePageCache extends FileSystemCache {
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
    if (data && RESPONSES.has(data.kind) && drawnBeforeFence(since, Date.now(), fenceFor(tagsOf(data)))) suspect.add(key)
    else suspect.delete(key)
  }

  async revalidateTag(tags, durations) {
    await super.revalidateTag(tags, durations)
    const list = typeof tags === 'string' ? [tags] : tags
    if (expiresAtOnce(durations) || list.includes(SIDES_TAG)) noteTagsExpired(list)
  }
}

module.exports = OfficeAwarePageCache
module.exports.default = OfficeAwarePageCache
module.exports.SIDES_TAG = SIDES_TAG
module.exports.SETTLE_MS = SETTLE_MS
module.exports.drawnBeforeFence = drawnBeforeFence
module.exports.noteSidesChanged = noteSidesChanged
module.exports.noteTagsExpired = noteTagsExpired
/** For tests: forget every fence and note. */
module.exports.resetForTests = function resetForTests() {
  fences.clear()
  readSince.clear()
  suspect.clear()
}
