/**
 * Addresses that change: a page, story, product, category or fabric given another address, and the
 * old addresses that send visitors on (Site, Old addresses). Pure: the proxy, the office's engine
 * (src/server/admin/site/addresses.ts) and the unit tests share it.
 */

import { pagePath } from './links'

/** An address and where it leads now, as paths: "/help/shipping" → "/help/delivery". */
export interface AddressMove {
  from: string
  to: string
}

/** First parts of addresses that belong to the shop itself, never an old address: the bag, checkout, accounts, the office and the site's own files. */
export const SHOP_OWN_SEGMENTS: ReadonlySet<string> = new Set([
  'search',
  'wishlist',
  'bag',
  'checkout',
  'pay',
  'order',
  'sign-in',
  'account',
  'invoice',
  'track',
  'unsubscribe',
  'closed',
  'styleguide',
  'admin',
  'api',
  'images',
  'uploads',
  'textures',
  'robots.txt',
  'sitemap.xml',
  'favicon.ico',
  'manifest.webmanifest',
  '_next',
  '_not-found',
])

const OLD_ADDRESS = /^(?:\/[a-z0-9][a-z0-9._~-]*)+$/

/** A website's address typed as it is printed, without https: "stitchford.com/diwali", "www.example.in". A file's name in an old address ("index.php/shirts") is not one. */
const WEBSITE = /^(?:www\.[^/]+|[a-z0-9.-]+\.(?:com|in|co|net|org|shop|store))(?::\d+)?(?:[/?#]|$)/i

/**
 * An old address as it is kept, from what the owner typed or pasted ("Diwali", "/Diwali/",
 * "https://stitchford.in/diwali?x=1", "stitchford.in/diwali" → "/diwali"), or why it cannot be one. Whether a page answers
 * there is the server's to check. `site` is the shop's own address ("https://stitchford.in").
 */
export function oldAddressFrom(typed: string, site: string): { ok: true; path: string } | { ok: false; message: string } {
  let text = typed.trim()
  if (!text) return { ok: false, message: 'Enter the old address, for example /festive.' }
  const { host } = new URL(site)
  if (WEBSITE.test(text) || text.toLowerCase().startsWith(`${host}/`)) text = `https://${text}`
  if (/^https?:\/\//i.test(text)) {
    if (!URL.canParse(text) || new URL(text).host.replace(/^www\./, '') !== host.replace(/^www\./, '')) {
      return { ok: false, message: 'This address belongs to another website. Enter an address of this shop, for example /festive.' }
    }
    text = new URL(text).pathname
  }
  const path = pagePath(text.startsWith('/') ? text : `/${text}`).toLowerCase()
  if (path === '/') return { ok: false, message: 'This is the home page. Enter an address that shows Page not found, for example /festive.' }
  if (path.length > 200 || !OLD_ADDRESS.test(path)) return { ok: false, message: 'Use letters, numbers and hyphens, for example /festive or /help/delivery-times.' }
  if (SHOP_OWN_SEGMENTS.has(path.split('/')[1]!)) return { ok: false, message: `The shop uses addresses that start with /${path.split('/')[1]} itself. Please choose another.` }
  return { ok: true, path }
}

/**
 * Where each old address sends a visitor now, by address: followed through others on the way to the
 * page that answers. One whose own address answers again, one that leads nowhere at the moment, and
 * any that go round in a circle are left out, so the shop answers those as it would without them.
 */
export function addressesLeading(rows: readonly { path: string; target: string }[], answers: (path: string) => boolean): Map<string, string> {
  const targets = new Map(rows.map((row) => [row.path, row.target]))
  const leading = new Map<string, string>()
  for (const { path } of rows) {
    if (answers(path)) continue
    const seen = new Set([path])
    let target = targets.get(path)
    while (target && !answers(pagePath(target))) {
      const next = pagePath(target).toLowerCase()
      if (seen.has(next)) target = undefined
      else {
        seen.add(next)
        target = targets.get(next)
      }
    }
    if (target) leading.set(path, target)
  }
  return leading
}

/**
 * What a link at an address goes through: the address itself, then each one it is sent on to, up to the
 * page it opens. One with a page of its own is sent nowhere (`answers`), and a circle ends where it closes.
 */
export function addressesThrough(rows: readonly { path: string; target: string }[], answers: (path: string) => boolean): (path: string) => string[] {
  const targets = new Map(rows.map((row) => [row.path, pagePath(row.target)]))
  return (path) => {
    const through = [path]
    while (!answers(through.at(-1)!)) {
      const next = targets.get(through.at(-1)!)
      if (!next || through.includes(next)) break
      through.push(next)
    }
    return through
  }
}

/** The fields of the site's content that hold the last part of an address rather than a link, by what lives under the address. */
const NAMED_IN: readonly { prefix: string; fields: RegExp }[] = [
  { prefix: '/products/', fields: /(?:^|\.)(?:look|productSlugs|picks|products|slugs)\.\d+$|(?:^|\.)(?:categoryFeature|panel|blocks\.\d+)\.slug$/ },
  { prefix: '/men/', fields: /(?:^|\.)(?:sections\.\d+\.category|blocks\.\d+\.collection|lookRows\.\d+\.slug|categoryList\.leftOut\.\d+)$|(?:^|\.)blocks\.(?:.*\.)?category$/ },
  { prefix: '/journal/', fields: /^(?:readNext|journal\.\d+)$/ },
  { prefix: '/fabrics/', fields: /^fabric$/ },
]

/** The parts of the collections' words held by collection. */
const KEPT_BY_COLLECTION: ReadonlySet<string> = new Set(['introductions', 'pictures', 'sorts', 'search'])

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * A stored document, page or story with every link and choice of a moved address following it: a
 * link's address, the links inside words, and a product, collection, story or fabric chosen by its
 * address. What follows the address (a heading link, a search) stays, and so does the old address in a
 * text that `stays` (./within-checks.ts), by its path. The value itself when it holds none.
 */
export function withAddressesMoved<T>(value: T, moves: readonly AddressMove[], stays: (path: string) => boolean = () => false): T {
  const changes = moves
    .filter((move) => move.from !== move.to)
    .map(({ from, to }) => {
      const named = NAMED_IN.find((entry) => from.startsWith(entry.prefix) && to.startsWith(entry.prefix))
      return {
        whole: new RegExp(`^${escaped(from)}/?(?=[?#]|$)`),
        inline: new RegExp(`(\\]\\()${escaped(from)}/?(?=[?#)])`, 'g'),
        to,
        named: named && { fields: named.fields, from: from.slice(named.prefix.length), to: to.slice(named.prefix.length) },
        key: from.startsWith('/men/') && to.startsWith('/men/') ? { from: from.slice(1), to: to.slice(1) } : null,
      }
    })
  const text = (at: string, stored: string) => {
    let now = stored
    for (const change of changes) {
      if (change.named && now === change.named.from && change.named.fields.test(at)) now = change.named.to
      now = now.replace(change.whole, () => change.to).replace(change.inline, (_, open: string) => `${open}${change.to}`)
    }
    return now !== stored && stays(at) ? stored : now
  }
  const walk = (item: unknown, at: string): unknown => {
    if (typeof item === 'string') return text(at, item)
    if (Array.isArray(item)) {
      const next = item.map((part, index) => walk(part, at ? `${at}.${index}` : String(index)))
      return next.some((part, index) => part !== item[index]) ? next : item
    }
    if (item && typeof item === 'object') {
      let same = true
      const next = Object.entries(item).map(([key, part]) => {
        // The introduction, picture, opening order and search words of a collection are kept by its address: "men/oxford-shirts".
        const moved = KEPT_BY_COLLECTION.has(at) ? changes.reduce((name, change) => (change.key?.from === name ? change.key.to : name), key) : key
        const result = walk(part, at ? `${at}.${key}` : key)
        if (moved !== key || result !== part) same = false
        return [moved, result] as const
      })
      return same ? item : Object.fromEntries(next)
    }
    return item
  }
  return walk(value, '') as T
}
