import { readdirSync } from 'node:fs'
import { sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SHOP_OWN_SEGMENTS } from '@/lib/site/addresses'
import { isShopPath, SHOP_PATHS } from '@/lib/site/shop-paths'

/*
 * The forms of address the proxy lets through to a page (src/lib/site/shop-paths.ts), against the routes there are: one left
 * out would close a page, and one too many would let made-up addresses be taken for collections of the shop.
 */

/** The framework's own files, by the address each answers. */
const FILES: Record<string, string> = { 'robots.ts': 'robots.txt', 'sitemap.ts': 'sitemap.xml', 'manifest.ts': 'manifest.webmanifest', 'favicon.ico': 'favicon.ico', 'page.tsx': '', 'route.ts': '' }

/** Every route of src/app outside the office, in the forms of the list. */
const routes = readdirSync('src/app', { recursive: true, encoding: 'utf8' }).flatMap((file) => {
  const parts = file.split(sep).filter((part) => !/^\(.*\)$/.test(part))
  const own = FILES[parts.at(-1)!]
  if (own === undefined || parts[0] === 'admin' || parts.at(-1) === parts.at(-2)) return []
  const path = [...parts.slice(0, -1), own].filter(Boolean).map((part) => (part.startsWith('[...') ? '**' : part.startsWith('[') ? '*' : part))
  return [`/${path.join('/')}`]
})
const asked = (path: string) => isShopPath(path.split('/').filter(Boolean))

describe('the forms of address the shop answers to', () => {
  it('are the routes there are', () => {
    // The home page is answered before; the closed page only in place of another; /men and its collections are the two routes of a side.
    const known = routes.filter((route) => !['/', '/closed'].includes(route)).map((route) => (route === '/*' ? '/men' : route === '/*/*' ? '/men/*' : route))
    expect(known.length).toBeGreaterThan(35)
    const listed: readonly string[] = SHOP_PATHS
    // A page of its own under one of the forms (/invoice/unavailable) needs no line.
    expect(known.filter((route) => !listed.includes(route) && !asked(route))).toEqual([])
    expect(listed.filter((path) => !known.includes(path))).toEqual(['/images/**', '/textures/**', '/_not-found'])
  })

  it('hold for whatever stands in a part, and for every file of the shop', () => {
    for (const path of ['/men/oxford-shirts', '/products/the-oxford-shirt', '/account/orders/SF-0396/review/12', '/uploads/products/7/photo.jpg', '/images/brand/share.png', '/invoice/SF-0396/credit-notes/3']) expect(asked(path), path).toBe(true)
    for (const name of readdirSync('public')) expect(asked(`/${name}/a-file.png`), name).toBe(true)
  })

  it('leave out what has no page', () => {
    for (const path of ['/bag/x', '/search/x', '/track/x', '/sign-in/x', '/wishlist/x', '/checkout/x', '/robots.txt/x', '/order', '/pay', '/unsubscribe', '/api', '/api/x', '/images', '/products', '/help', '/men/a/b', '/order/SF-0396/x', '/account/x', '/women', '/services', '/closed', '/x'])
      expect(asked(path), path).toBe(false)
  })

  it('begin with a part no old address may take, apart from the sections with pages of the owner’s own', () => {
    const owners = new Set(['men', 'products', 'fabrics', 'journal', 'help', 'legal', 'about', 'credits', 'offers'])
    expect(SHOP_PATHS.map((path) => path.split('/')[1]!).filter((first) => !owners.has(first) && !SHOP_OWN_SEGMENTS.has(first))).toEqual([])
  })
})
