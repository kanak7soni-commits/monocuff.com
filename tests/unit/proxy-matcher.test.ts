import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { isShopPath } from '@/lib/site/shop-paths'
import { config } from '@/proxy'

/*
 * Which addresses reach src/proxy.ts, compiled by Next.js's own matcher code, so the test reads the
 * matcher exactly as a build does. Only the three upload route handlers skip it (photographs,
 * and the store's logo and icon: their bodies are too large for the proxy to hold); every other office address gets the proxy's
 * sign-in redirect and its X-Robots-Tag.
 */

type Matcher = { regexp: string }
const require = createRequire(import.meta.url)
const { getMiddlewareMatchers } = require('next/dist/build/analysis/get-page-static-info.js') as {
  getMiddlewareMatchers: (matcher: unknown, nextConfig: Record<string, unknown>) => Matcher[]
}
const matchers = getMiddlewareMatchers(config.matcher, {})
const reachesProxy = (path: string) => matchers.some((m) => new RegExp(m.regexp).test(path))

describe('the proxy matcher', () => {
  it('leaves out only Next’s own files and the three upload routes', () => {
    expect(reachesProxy('/_next/static/chunks/main.js')).toBe(false)
    expect(reachesProxy('/_next/image')).toBe(false)
    expect(reachesProxy('/admin/site/photographs/upload')).toBe(false)
    expect(reachesProxy('/admin/products/the-oxford-shirt/photographs')).toBe(false)
    expect(reachesProxy('/admin/settings/store/upload')).toBe(false)
  })

  it('sends every other office address through the proxy, including ones that start like an upload route', () => {
    for (const path of [
      '/admin',
      '/admin/site/photographs',
      '/admin/site/photographs/1',
      '/admin/site/photographs/uploads',
      '/admin/site/photographs/upload1',
      '/admin/site/photographs/upload/more',
      '/admin/settings/store',
      '/admin/settings/store/upload/more',
      '/admin/products/the-oxford-shirt',
      '/admin/products/the-oxford-shirt/photographsX',
      '/admin/products/the-oxford-shirt/photographs/1',
    ]) {
      expect(reachesProxy(path), path).toBe(true)
    }
  })

  it('sends made-up addresses that begin like Next’s own through the proxy, which answers them with the 404 page', () => {
    for (const path of ['/_next', '/_next/x', '/_next/anything/else', '/_next/static', '/_next/images', '/_next/image/x', '/_nextx/static/y']) {
      expect(reachesProxy(path), path).toBe(true)
      expect(isShopPath(path.slice(1).split('/')), path).toBe(false)
    }
  })

  it('sends the shop’s pages through the proxy', () => {
    for (const path of ['/', '/women', '/products/the-oxford-shirt', '/men/oxford-shirts.rsc']) expect(reachesProxy(path), path).toBe(true)
  })
})
