import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { expectProfessionalCopy } from './helpers'

test.describe('page not found', () => {
  test('explains, offers search and four routes back, with a 404 status', async ({ page }) => {
    const response = await page.goto('/the-old-autumn-lookbook')
    expect(response?.status()).toBe(404)
    await expect(page).toHaveTitle('Page not found | monocuff')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('We can’t find that page')
    await expect(page.getByText('The link may be out of date, or the page may have moved.')).toBeVisible()

    const links = page.getByRole('navigation', { name: 'Helpful links' }).getByRole('link')
    // New in, the first category with shirts in it, tracking and customer care.
    await expect(links).toHaveText(['New in', 'Oxford shirts', 'Track an order', 'Contact client services'])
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

  test('publishes robots.txt and the sitemap', async ({ request }) => {
    const robots = await (await request.get('/robots.txt')).text()
    for (const path of ['/account', '/checkout', '/bag', '/pay', '/api/', '/styleguide']) expect(robots).toContain(`Disallow: ${path}`)
    expect(robots).toMatch(/Sitemap: https?:\/\/\S+\/sitemap\.xml/)

    const sitemap = await (await request.get('/sitemap.xml')).text()
    for (const path of ['/', '/men/new-in', '/men/oxford-shirts', '/products/the-oxford-shirt', '/fabrics', '/journal', '/help/delivery', '/legal/terms']) {
      expect(sitemap).toContain(`${path}</loc>`)
    }
    expect(sitemap).not.toContain('/checkout</loc>')
    // The shop sells men's shirts only: no women's address, and the home page at / rather than /men.
    expect(sitemap).not.toContain('/women')
    expect(sitemap).not.toContain('/men</loc>')
  })
})
