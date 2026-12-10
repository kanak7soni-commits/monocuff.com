import { expect, test, type Page } from '@playwright/test'
import postgres from 'postgres'

/*
 * The second job of spec/SIDES.md §23.3: a production build made while Men is stored off, then Men
 * turned on in the office. The men's home, a men's collection and a men's product answer 200 with
 * their content at once, and /sitemap.xml lists them: turning a side on needs no rebuild (§18.3),
 * because every address is prerendered from the unfiltered reads whatever the state at build time.
 *
 * It runs only in that job, which stores Men off before the build and before the tests
 * (tests/e2e/fixtures.ts, `storeSidesForBuild`), on a build folder and port of its own:
 *
 *   E2E_SIDES_STORED=women E2E_PORT=3210 E2E_DIST_DIR=.next-e2e-sides-build \
 *     npx playwright test tests/e2e/sides-build.spec.ts --project=desktop
 *
 * In the ordinary run it is skipped. It leaves Men on (the job's database is reseeded each run).
 */

const db = postgres(process.env.TEST_DATABASE_URL ?? 'postgres://tenter:tenter@127.0.0.1:5432/tenter_test', { max: 1 })

test.skip(process.env.E2E_SIDES_STORED !== 'women', 'The second job only: a build made with Men stored off (E2E_SIDES_STORED=women)')
test.beforeEach(() => test.skip(test.info().project.name !== 'desktop', 'Fetched without JavaScript: once is enough'))

test.afterAll(async () => {
  await db.end()
})

const CLOSED_PAGE = 'This page is not available'

async function signInAsOwner(page: Page) {
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
  await page.goto('/admin/sides')
  await expect(page).toHaveURL(/\/admin\/sign-in/)
  await page.getByLabel('Email address').fill('priya@monocuff.com')
  await page.getByLabel('Password', { exact: true }).fill('monocuff-office-2026')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).toHaveURL(/\/admin\/sides/)
}

test('a build made with Men off serves the men’s pages as soon as Men is turned on, with no rebuild', async ({ page, request }) => {
  test.setTimeout(180_000)
  const [stored] = await db<{ published: { women: boolean; men: boolean } }[]>`select published from site_documents where key = 'settings.sides'`
  expect(stored!.published).toEqual({ women: true, men: false })

  // As built: the men's addresses answer the closed-side page, and the sitemap leaves them out.
  for (const path of ['/men', '/men/coats-jackets', '/products/the-reading-coat']) {
    const response = await request.get(path, { maxRedirects: 0 })
    expect(response.status(), path).toBe(404)
    expect(await response.text(), path).toContain(CLOSED_PAGE)
  }
  expect(await (await request.get('/sitemap.xml')).text()).not.toContain('/men/coats-jackets')

  // The owner turns Men on (the office kept from loading shop pages, so the next requests are the test's).
  await page.route((url) => url.pathname === '/' || /^\/(women|men|journal|products|fabrics|search|help|legal|about|unavailable)(\/|$)/.test(url.pathname), (route) => route.abort())
  await signInAsOwner(page)
  await page.getByRole('button', { name: 'Turn on Men', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Turn on Men?' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Turn on Men', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Men is on again. The shop shows Women and Men.' })).toBeVisible()

  // The first requests after it: 200 with the men's content, and the sitemap lists them.
  const home = await request.get('/men', { maxRedirects: 0 })
  expect(home.status()).toBe(200)
  const homeHtml = await home.text()
  expect(homeHtml).not.toContain(CLOSED_PAGE)
  expect(homeHtml).toContain('<title>Men’s clothing | monocuff</title>')
  const collection = await request.get('/men/coats-jackets', { maxRedirects: 0 })
  expect(collection.status()).toBe(200)
  const collectionHtml = await collection.text()
  expect(collectionHtml).toContain('The Reading Coat')
  expect(collectionHtml).not.toContain(CLOSED_PAGE)
  const product = await request.get('/products/the-reading-coat', { maxRedirects: 0 })
  expect(product.status()).toBe(200)
  const productHtml = await product.text()
  expect(productHtml).toMatch(/<h1[^>]*>[\s\S]*?The Reading Coat/)
  expect(productHtml).not.toContain(CLOSED_PAGE)
  const sitemap = await (await request.get('/sitemap.xml')).text()
  for (const path of ['/men<', '/men/coats-jackets<', '/products/the-reading-coat<']) expect(sitemap).toContain(path)

  // And in a browser: the switch is back in the header of the men's home.
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await page.goto('/men')
  await expect(page.getByRole('group', { name: 'Shop for' }).first()).toBeAttached()
})
