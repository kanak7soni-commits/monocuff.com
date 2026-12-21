import { expect, test, type APIRequestContext } from '@playwright/test'

/*
 * The shop sells men's shirts only (design/STITCHFORD.md §3), on a production build: the home page is
 * /, /men answers 308 to / with its query, every /women address is the ordinary 404 (no
 * closed-side page), a closed-side header sent from a browser changes nothing, the side cookie of
 * the two-sided shop is deleted, robots.txt and the sitemap keep to the men's addresses, and search
 * reads "men's" as the shop's own word. Nothing here can turn Women on: the office has no such
 * screen. tests/e2e/no-women.spec.ts walks every page for words and links of women.
 */

test.beforeEach(() => test.skip(test.info().project.name !== 'desktop', 'Fetched without JavaScript: once is enough'))

const NOT_FOUND = 'We can’t find that page'

interface Answer {
  status: number
  html: string
  location: string | null
  setCookie: string
}

async function fetchPage(request: APIRequestContext, path: string, headers: Record<string, string> = {}): Promise<Answer> {
  const response = await request.get(path, { maxRedirects: 0, headers })
  return { status: response.status(), html: await response.text(), location: response.headers()['location'] ?? null, setCookie: response.headers()['set-cookie'] ?? '' }
}

test('the home page is /, and /men answers 308 to it with the query kept', async ({ request }) => {
  const home = await fetchPage(request, '/?utm_source=letter')
  expect(home.status).toBe(200)
  expect(home.html).toContain('<title>Men’s shirts | Stitchford</title>')
  const men = await fetchPage(request, '/men?utm_source=letter')
  expect(men.status).toBe(308)
  expect(men.location).toMatch(/\/\?utm_source=letter$/)
  // The shirt types stay under /men.
  for (const path of ['/men/oxford-shirts', '/men/new-in', '/men/sale']) expect((await fetchPage(request, path)).status, path).toBe(200)
})

test('every women’s address is the ordinary 404, and a closed-side header from a browser changes nothing', async ({ page, request }) => {
  for (const path of ['/women', '/women/new-in', '/women/coats-jackets', '/women/sale', '/unavailable/women', '/products/the-unknown-shirt']) {
    const answer = await fetchPage(request, path)
    expect(answer.status, path).toBe(404)
    expect(answer.html.includes(NOT_FOUND), `${path} is the ordinary 404`).toBe(true)
    expect(answer.html.includes('This page is not available'), `${path} is no closed-side page`).toBe(false)
  }
  const forged = await fetchPage(request, '/nothing-here', { 'x-shop-closed-side': 'women' })
  expect(forged.status).toBe(404)
  expect(forged.html).toContain(NOT_FOUND)
  const forgedOpen = await fetchPage(request, '/men/new-in', { 'x-shop-closed-side': 'men' })
  expect(forgedOpen.status).toBe(200)
  expect(forgedOpen.html).not.toContain('This page is not available')

  // In a browser: the 404's ways on lead into the men's shop.
  const response = await page.goto('/women/dresses')
  expect(response?.status()).toBe(404)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(NOT_FOUND)
  const links = await page.getByRole('main').locator('a[href]').evaluateAll((anchors) => anchors.map((a) => a.getAttribute('href') ?? ''))
  expect(links.length).toBeGreaterThan(0)
  expect(links.filter((href) => href.startsWith('/women'))).toEqual([])
})

test('the side cookie of the two-sided shop is deleted, and robots.txt and the sitemap keep to the men’s addresses', async ({ request, playwright }) => {
  const withCookie = await fetchPage(request, '/men/new-in', { cookie: 'stitchford_side=women' })
  expect(withCookie.status).toBe(200)
  expect(withCookie.setCookie).toMatch(/stitchford_side=;.*Max-Age=0/i)
  // A visitor without the cookie is sent nothing about it.
  const fresh = await playwright.request.newContext({ baseURL: test.info().project.use.baseURL })
  const without = await fresh.get('/men/new-in', { maxRedirects: 0 })
  expect(without.headers()['set-cookie'] ?? '').not.toMatch(/stitchford_side/)
  await fresh.dispose()

  const robots = await (await request.get('/robots.txt')).text()
  expect(robots).not.toMatch(/Disallow: \/(men|women)/)
  const sitemap = await (await request.get('/sitemap.xml')).text()
  expect(sitemap).toContain('/men/oxford-shirts</loc>')
  expect(sitemap).toContain('/products/the-oxford-shirt</loc>')
  expect(sitemap).not.toMatch(/\/women|\/men<\/loc>/)
})

test('search reads “men’s” as the shop’s own word, and finds nothing for women', async ({ page }) => {
  const count = async (query: string) => {
    await page.goto(`/search?q=${encodeURIComponent(query)}`, { waitUntil: 'networkidle' })
    return page.getByRole('main').getByText(/^\d+ items?$/).first().innerText()
  }
  const shirts = await count('shirts')
  expect(shirts).toMatch(/^\d+ items$/)
  expect(await count('men’s shirts')).toBe(shirts)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Results for “men’s shirts”')
  await page.goto(`/search?q=${encodeURIComponent('women’s shirts')}`, { waitUntil: 'networkidle' })
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('No results for “women’s shirts”')
  // No results list; the page offers the newest shirts instead.
  await expect(page.getByRole('list', { name: /^Results for/ })).toHaveCount(0)
  await expect(page.getByRole('list', { name: 'New in' }).locator('article')).not.toHaveCount(0)
  await expect(page.getByText(/not selling/)).toHaveCount(0)
})
