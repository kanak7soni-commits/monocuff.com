import AxeBuilder from '@axe-core/playwright'
import sharp from 'sharp'
import { expect, test } from './base'
import { expectProfessionalCopy } from './helpers'

test.describe('page not found', () => {
  test('explains, offers search and four routes back, with a 404 status', async ({ page }) => {
    const response = await page.goto('/the-old-autumn-lookbook')
    expect(response?.status()).toBe(404)
    await expect(page).toHaveTitle('Page not found | Stitchford')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found')
    await expect(page.getByText('The page you are looking for may have moved or is no longer available.')).toBeVisible()

    const links = page.getByRole('navigation', { name: 'Helpful links' }).getByRole('link')
    // New in, the first category with shirts in it, tracking and customer care.
    await expect(links).toHaveText(['New in', 'Oxford shirts', 'Track an order', 'Contact customer care'])
    await expect(links.nth(0)).toHaveAttribute('href', '/men/new-in')
    await expect(links.nth(1)).toHaveAttribute('href', '/men/oxford-shirts')
    await expect(links.nth(3)).toHaveAttribute('href', '/help/contact')
    await expectProfessionalCopy(page)

    // A title streams in just after a client-side navigation: check the page once it has settled.
    await expect(page).not.toHaveTitle('')
    // @axe-core/playwright types its Page against an older Playwright; the object is the same.
    const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).analyze()
    expect(results.violations.map((v) => v.id)).toEqual([])

    const search = page.getByRole('search').getByRole('searchbox', { name: 'Search' })
    await search.fill('oxford shirt')
    await search.press('Enter')
    await expect(page).toHaveURL(/\/search\?q=oxford\+shirt$/)
  })
})

test.describe('platform', () => {
  test('sends the security headers', async ({ request }) => {
    const res = await request.get('/the-old-autumn-lookbook')
    const headers = res.headers()
    expect(headers['x-content-type-options']).toBe('nosniff')
    expect(headers['x-frame-options']).toBe('DENY')
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin')
    expect(headers['permissions-policy']).toBe('camera=(), microphone=(), geolocation=()')
    const csp = headers['content-security-policy'] ?? ''
    expect(csp).toContain("default-src 'self'")
    expect(csp).toContain("frame-ancestors 'none'")
    expect(csp).toContain("object-src 'none'")
    expect(csp).not.toContain('unsafe-eval')
  })

  test('answers health checks without caching', async ({ request }) => {
    const res = await request.get('/api/health')
    expect(res.status()).toBe(200)
    expect(res.headers()['cache-control']).toBe('no-store')
    expect(await res.json()).toEqual({ ok: true })
  })

  test('refuses scheduled jobs without the bearer token', async ({ request }) => {
    const res = await request.post('/api/cron/expire-orders')
    expect([401, 503]).toContain(res.status())
    expect(await res.json()).toMatchObject({ ok: false })
  })

  test('serves the icons drawn from the mark, the manifest and the brand’s share image', async ({ page, request }) => {
    await page.goto('/help/delivery')
    const links = await page
      .locator('link[rel="icon"], link[rel="apple-touch-icon"], link[rel="manifest"]')
      .evaluateAll((all) => all.map((l) => ({ rel: l.getAttribute('rel') ?? '', href: l.getAttribute('href') ?? '', type: l.getAttribute('type') })))
    expect(links.map((l) => l.rel)).toEqual(expect.arrayContaining(['icon', 'apple-touch-icon', 'manifest']))
    expect(links.some((l) => l.rel === 'icon' && l.type === 'image/svg+xml')).toBe(true)
    for (const { href } of links) expect((await request.get(href)).status(), href).toBe(200)
    expect((await request.get('/favicon.ico')).status()).toBe(200)

    const manifest = await (await request.get('/manifest.webmanifest')).json()
    expect(manifest).toMatchObject({ name: 'Stitchford', start_url: '/', theme_color: '#eef0ee', background_color: '#eef0ee' })
    for (const icon of manifest.icons as { src: string }[]) {
      const response = await request.get(icon.src)
      expect(response.status(), icon.src).toBe(200)
      expect(response.headers()['content-type'], icon.src).toBe('image/png')
    }
    // A page without a photograph of its own shares the wordmark and "Menswear, made in India", as the home page does.
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /\/images\/brand\/share\.png$/)
    await expect(page.locator('meta[property="og:image:width"]')).toHaveAttribute('content', '1200')
    await page.goto('/')
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /\/images\/brand\/share\.png$/)
  })

  test('a story, a fabric and a product share a photograph at a size WhatsApp shows', async ({ page, request }) => {
    for (const path of ['/journal/how-a-shirt-should-fit', '/journal/oxford-poplin-or-linen', '/fabrics/cotton-linen', '/products/the-linen-shirt']) {
      expect((await page.goto(path))!.status(), path).toBe(200)
      const [src, width, height] = await Promise.all(['og:image', 'og:image:width', 'og:image:height'].map((name) => page.locator(`meta[property="${name}"]`).getAttribute('content')))
      // As WhatsApp asks for it: any kind of picture.
      const picture = await request.get(new URL(src!).pathname + new URL(src!).search, { headers: { accept: '*/*' } })
      expect(picture.status(), path).toBe(200)
      expect(picture.headers()['content-type'], path).toBe('image/jpeg')
      const file = await picture.body()
      expect(file.length, path).toBeLessThan(600_000)
      const size = await sharp(file).metadata()
      expect({ path, width: size.width, height: size.height }).toEqual({ path, width: Number(width), height: Number(height) })
    }
  })

  test('publishes robots.txt and the sitemap', async ({ request }) => {
    const robots = await (await request.get('/robots.txt')).text()
    for (const path of ['/account', '/checkout', '/bag', '/pay', '/api/', '/styleguide']) expect(robots).toContain(`Disallow: ${path}`)
    expect(robots).toMatch(/Sitemap: https?:\/\/\S+\/sitemap\.xml/)

    const sitemap = await (await request.get('/sitemap.xml')).text()
    for (const path of ['/', '/men/new-in', '/men/oxford-shirts', '/products/the-oxford-shirt', '/fabrics', '/journal', '/help/delivery', '/legal/terms']) {
      expect(sitemap).toContain(`${path}</loc>`)
    }
    expect(sitemap).not.toContain('/checkout</loc>')
    // The shop sells men's clothing only: no women's address, and the home page at / rather than /men.
    expect(sitemap).not.toContain('/women')
    expect(sitemap).not.toContain('/men</loc>')
  })
})
