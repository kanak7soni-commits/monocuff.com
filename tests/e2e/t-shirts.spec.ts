import { expect, test, type Page } from './base'
import postgres from 'postgres'
import { closeDb, expectNoEmptyColumn, expectNoOverflow, expectProfessionalCopy, expectSharpPhotographs, RAILS } from './helpers'

/*
 * The T-shirts section (design/STITCHFORD.md §4.6) at 1440 px (desktop) and 390 px (phone), on a
 * production build: complete in the starting catalogue and hidden, so nothing on the shop leads to
 * it or mentions it; shown by the owner with one button in Catalogue, Categories, and at once in
 * the menu, on its own page, in search, in the size guide and in the bag; hidden again, and gone
 * from the shop at once, with the bag saying what is no longer available. While it is shown, every
 * page that gains T-shirts keeps its layout: full rows, sharp photographs, nothing scrolling
 * sideways, and the shop's own words. The test leaves the section hidden, as it was.
 */

const db = postgres(process.env.TEST_DATABASE_URL ?? 'postgres://tenter:tenter@127.0.0.1:5432/tenter_test', { max: 1 })
const T_SHIRTS = ['The Crew Neck T-Shirt', 'The Heavyweight T-Shirt', 'The Striped T-Shirt'] as const
/** Every address of the section. */
const ADDRESSES = ['/men/t-shirts', '/products/the-crew-neck-t-shirt', '/products/the-heavyweight-t-shirt', '/products/the-striped-t-shirt', '/fabrics/cotton-jersey']

const isHidden = async () => (await db<{ hidden: boolean }[]>`select hidden from categories where slug = 't-shirts'`)[0]?.hidden

test.beforeEach(async () => {
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
})

test.afterAll(async ({ browser }) => {
  // A test that stopped half way: the section is hidden through the office, so the shop's cache follows.
  if ((await isHidden()) === false) {
    const context = await browser.newContext()
    const page = await context.newPage()
    await signIn(page)
    await setVisibility(page, 'Hide')
    await context.close()
  }
  await db.end()
  await closeDb()
})

async function signIn(page: Page) {
  await page.goto('/admin/categories')
  await page.getByLabel('Email address').fill('priya@stitchford.com')
  await page.getByLabel('Password', { exact: true }).fill('stitchford-office-2026')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Categories' })).toBeVisible()
}

/** Shows or hides T-shirts from the list of categories, as the owner does. */
async function setVisibility(page: Page, verb: 'Show' | 'Hide') {
  await page.goto('/admin/categories')
  await page.getByRole('button', { name: verb === 'Show' ? 'Show T-shirts in the shop' : 'Hide T-shirts from the shop' }).click()
  const dialog = page.getByRole('dialog')
  for (const name of T_SHIRTS) await expect(dialog).toContainText(name)
  await dialog.getByRole('button', { name: `${verb} T-shirts` }).click()
  const said = verb === 'Show' ? 'T-shirts shown in the shop at /men/t-shirts, with its 3 products and its menu links.' : 'T-shirts hidden from the shop. Its page, its 3 products and its links are no longer visible to customers.'
  await expect(page.getByRole('region', { name: 'Notifications' }).getByText(said)).toBeVisible()
}

/** The menu's link: in the header from 1080 px, in the Menu drawer below. */
async function menuLink(shop: Page, isPhone: boolean) {
  if (isPhone) await shop.getByRole('button', { name: 'Menu' }).click()
  const nav = (isPhone ? shop.getByRole('dialog', { name: 'Menu' }) : shop.getByRole('banner')).getByRole('navigation', { name: 'Shop', exact: true })
  await expect(nav.getByRole('link', { name: /^Oxford shirts/ }).first()).toBeVisible()
  return nav.getByRole('link', { name: /^T-shirts/ })
}

async function expectOffTheShop(shop: Page, isPhone: boolean) {
  for (const path of ADDRESSES) expect((await shop.request.get(path)).status(), path).toBe(404)
  await shop.goto('/men')
  await expect(await menuLink(shop, isPhone)).toHaveCount(0)
  await shop.goto('/help/size-guide')
  await expect(shop.getByRole('heading', { name: 'Shirt sizes', exact: true })).toBeVisible()
  await expect(shop.getByRole('heading', { name: 'T-shirt sizes' })).toHaveCount(0)
  await shop.goto('/search?q=crew+neck')
  await expect(shop.getByRole('main').getByRole('link', { name: /T-Shirt/ })).toHaveCount(0)
  await shop.goto('/men/new-in')
  await expect(shop.getByRole('main').getByRole('link', { name: /T-Shirt/ })).toHaveCount(0)
  for (const path of ADDRESSES) expect(await (await shop.request.get('/sitemap.xml')).text(), path).not.toContain(path)
}

test('T-shirts: hidden to start with, shown and hidden again by the owner', async ({ page, browser }, testInfo) => {
  test.setTimeout(300_000)
  const isPhone = testInfo.project.name === 'phone'
  const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
  expect(await isHidden()).toBe(true)
  await expectOffTheShop(shop, isPhone)

  // Until then the office says why customers cannot see a product that is published.
  await signIn(page)
  await page.goto('/admin/products/the-crew-neck-t-shirt')
  await expect(page.getByRole('main')).toContainText('Published, but not in the shop, because its category, T-shirts, is hidden. Customers can view and buy it once the category is shown.')
  await page.goto('/admin/products?q=crew+neck')
  await expect(page.getByRole('main')).toContainText('Not in the shop: its category is hidden')

  // Shown: one button in Catalogue, Categories puts the whole section on the shop at once.
  await setVisibility(page, 'Show')
  await page.goto('/admin/products/the-crew-neck-t-shirt')
  await expect(page.getByRole('main')).toContainText('Published. Customers can view and buy this product.')
  await shop.goto('/men')
  await (await menuLink(shop, isPhone)).click()
  await expect(shop).toHaveURL(/\/men\/t-shirts$/)
  await expect(shop.getByRole('heading', { level: 1, name: 'T-shirts' })).toBeVisible()
  for (const name of T_SHIRTS) await expect(shop.getByRole('main').getByRole('link', { name: new RegExp(name) }).first()).toBeVisible()
  await shop.goto('/search?q=crew+neck')
  await expect(shop.getByRole('main').getByRole('link', { name: /The Crew Neck T-Shirt/ }).first()).toBeVisible()
  // However customers write the word, search finds the T-shirts and their category, and no shirt.
  for (const typed of ['tshirt', 't shirt', 'tee']) {
    await shop.goto(`/search?q=${encodeURIComponent(typed)}`)
    const results = shop.getByRole('main')
    await expect(results.getByRole('link', { name: /The Crew Neck T-Shirt/ }).first()).toBeVisible()
    await expect(results.getByRole('link', { name: /^T-shirts/ }).first()).toBeVisible()
    await expect(results.getByRole('link', { name: /Oxford|Linen|Denim|Cuban/ })).toHaveCount(0)
  }
  await shop.getByRole('button', { name: 'Search', exact: true }).first().click()
  const panel = shop.getByRole('dialog', { name: 'Search' })
  await panel.getByRole('searchbox').fill('tees')
  await expect(panel.getByRole('link', { name: /The Crew Neck T-Shirt/ }).first()).toBeVisible()
  await expect(panel.getByRole('link', { name: /^T-shirts/ })).toBeVisible()
  await expect(panel.getByRole('link', { name: /^Oxford shirts/ })).toHaveCount(0)

  // The pages it joins keep their layout.
  for (const path of [...ADDRESSES, '/', '/men', '/men/new-in', '/men/oxford-shirts', '/fabrics', '/search?q=t-shirt', '/help/size-guide']) {
    await shop.goto(path)
    await shop.waitForLoadState('networkidle')
    await expectNoOverflow(shop, path)
    await expectProfessionalCopy(shop)
    for (const id of RAILS) {
      const rail = shop.locator(`section[aria-labelledby="${id}"]`)
      await expectNoEmptyColumn(rail, `${path} #${id}`)
      await expectSharpPhotographs(rail, `${path} #${id}`)
    }
    // Below 768 px /fabrics keeps two columns whatever the count.
    if (path === '/fabrics' && !isPhone) await expectNoEmptyColumn(shop.getByRole('main').locator('ul[role="list"]').first(), path)
  }

  // Its own size guide, on the page and on a product.
  await shop.goto('/help/size-guide')
  await expect(shop.getByRole('heading', { name: 'T-shirt sizes' })).toBeVisible()
  await expect(shop.getByRole('table', { name: 'T-shirt sizes, measurements in centimetres' })).toBeVisible()
  await shop.goto('/products/the-crew-neck-t-shirt')
  await expect(shop.getByRole('heading', { level: 1, name: /The Crew Neck T-Shirt/ })).toBeVisible()
  await shop.waitForLoadState('networkidle')
  await shop.getByRole('button', { name: 'Size guide', exact: true }).first().click()
  const guide = shop.getByRole('dialog', { name: 'Size guide' })
  await expect(guide.getByRole('columnheader', { name: 'T-shirt measurements, laid flat' })).toBeVisible()
  await expect(guide.getByText(/the T-shirt is 2 to 3½ inches bigger around the chest/)).toBeVisible()
  await shop.keyboard.press('Escape')

  // One goes into the bag.
  const box = shop.getByRole('main')
  await box.getByRole('button', { name: 'Navy', exact: true }).click()
  await expect(box.getByRole('button', { name: 'Navy', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await box.getByRole('group', { name: /^Size/ }).getByRole('button', { name: /^M\b/ }).click()
  await expect(box.getByRole('group', { name: 'Size: M' })).toBeVisible()
  await box.getByRole('button', { name: 'Add to bag' }).first().click()
  const bag = shop.getByRole('dialog', { name: /bag/i })
  await expect(bag.getByRole('link', { name: /The Crew Neck T-Shirt/ })).toBeVisible()

  // Hidden: the whole section leaves the shop at once, and the bag says the T-shirt is no longer available.
  await setVisibility(page, 'Hide')
  await expectOffTheShop(shop, isPhone)
  await shop.goto('/bag')
  const main = shop.getByRole('main')
  await expect(main.getByText(/The Crew Neck T-Shirt/).first()).toBeVisible()
  await expect(main.getByText(/no longer available/i).first()).toBeVisible()
  await expect(main.getByRole('link', { name: /The Crew Neck T-Shirt/ })).toHaveCount(0)
  await shop.close()
})
