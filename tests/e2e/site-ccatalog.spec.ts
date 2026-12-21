import { readFileSync } from 'node:fs'
import { expect, test, type Browser, type Page } from '@playwright/test'
import postgres from 'postgres'

/*
 * The catalogue lists, the appearance and the newsletter in the browser, at 1440 px (desktop) and
 * 390 px (phone), on a production build: a category added with its menu link, given a product in
 * the product editor, open on the shop with its header link, hidden (404 at once) and removed; a
 * fabric added with a swatch from the library, on /fabrics and its own page, then removed (404); a
 * fabric's words and a category's name changed and seen on the first visit after saving; a
 * size chart edited and seen in the size guide on a product page, then restored; a colour changed
 * and seen on the shop, a pair too faint refused, the house typeface changed and seen in the
 * headline, then the starting appearance restored; the newsletter list downloaded; a manager who
 * reads the appearance but cannot change it. Every test puts back what it changed through the
 * office, so the shop's cache follows; afterAll does it again for a test that stopped half way.
 * The shop sells men's shirts only: every category is the men's, at /men/<address>.
 */

const db = postgres(process.env.TEST_DATABASE_URL ?? 'postgres://tenter:tenter@127.0.0.1:5432/tenter_test', { max: 1 })
const PASSWORD = 'stitchford-office-2026'
const EMAIL = { owner: 'priya@stitchford.com', manager: 'arjun@stitchford.com', assistant: 'neha@stitchford.com' } as const

/** The documents this spec changes and restores, by their screens. */
const SCREENS = { 'size-charts': '/admin/size-guide', 'settings.appearance': '/admin/settings/appearance' } as const

/**
 * The history's row for the starting content. The history lists the latest ten versions first: in a
 * whole run, after every spec's changes to the same screen, the starting version may be among the
 * older ones, shown with "Show all".
 */
async function startingVersion(page: Page) {
  const starting = page.getByRole('listitem').filter({ hasText: 'Starting content' })
  const showAll = page.getByRole('button', { name: /^Show all \d+ versions$/ })
  await expect(starting.or(showAll).first()).toBeVisible()
  if (!(await starting.count())) await showAll.click()
  return starting
}

test.beforeEach(async () => {
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
})

test.afterAll(async ({ browser }) => {
  for (const [key, path] of Object.entries(SCREENS)) if (await changed(key)) await putBack(browser, path)
  // A category or fabric a test left behind: its product goes back, then it is removed through the office.
  const [category] = await db<{ id: number }[]>`select id from categories where slug like 'mandarin-collar-%'`
  const [fabric] = await db<{ id: number }[]>`select id from fabrics where slug like 'seersucker-%'`
  if (category || fabric) {
    const context = await browser.newContext()
    const page = await context.newPage()
    await signIn(page, 'manager', '/admin/categories')
    if (category) {
      await moveProduct(page, 'the-band-collar-linen', 'Linen shirts')
      await removeFrom(page, `/admin/categories/${category.id}`, 'Remove category')
    }
    if (fabric) await removeFrom(page, `/admin/fabrics/${fabric.id}`, 'Remove fabric')
    await context.close()
  }
  // Oxford cotton's "What we make from it" or Formal shirts' name, left changed by a test that stopped half way.
  const [oxford] = await db<{ id: number; usedFor: string | null }[]>`select id, used_for as "usedFor" from fabrics where slug = 'oxford-cotton'`
  const [formal] = await db<{ id: number; name: string }[]>`select id, name from categories where slug = 'formal-shirts'`
  if ((oxford && oxford.usedFor !== 'Oxford shirts') || (formal && formal.name !== 'Formal shirts')) {
    const context = await browser.newContext()
    const page = await context.newPage()
    await db`delete from rate_limit_hits where bucket like 'staff-%'`
    await signIn(page, 'manager', '/admin/fabrics')
    if (oxford && oxford.usedFor !== 'Oxford shirts') {
      await page.goto(`/admin/fabrics/${oxford.id}`)
      await page.getByRole('textbox', { name: 'What we make from it', exact: true }).fill('Oxford shirts')
      await save(page, 'Oxford cotton saved. The shop shows it now.')
    }
    if (formal && formal.name !== 'Formal shirts') {
      await page.goto(`/admin/categories/${formal.id}`)
      await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Formal shirts')
      await save(page, 'Formal shirts saved. The shop shows it now.')
    }
    await context.close()
  }
  await db`delete from newsletter_subscribers where email like '%@e2e.example.in'`
  await db.end()
})

/** Whether a document is no longer its starting version's value. */
async function changed(key: string): Promise<boolean> {
  const [row] = await db<{ same: boolean }[]>`
    select d.published = r.snapshot as same from site_documents d
    join content_revisions r on r.kind = 'document' and r.ref = d.key and r.version = 1
    where d.key = ${key}`
  return row ? !row.same : false
}

async function signIn(page: Page, who: keyof typeof EMAIL, path: string) {
  await page.goto(path)
  await expect(page).toHaveURL(/\/admin\/sign-in/)
  await page.getByLabel('Email address').fill(EMAIL[who])
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).not.toHaveURL(/\/admin\/sign-in/)
}

function toast(page: Page, text: string | RegExp) {
  return page.getByRole('region', { name: 'Notifications' }).getByText(text)
}

/**
 * Saves the screen open in `page` (one Save button, in its bar) and waits until the save is done: a
 * confirmation from an earlier save may still be showing (a toast stays six seconds), so the line
 * about unsaved changes, which goes once the saved version has come back, is awaited too.
 */
async function save(page: Page, confirmation: string | RegExp) {
  const unsaved = page.getByText(/Changes not saved yet/)
  await expect(unsaved).toBeVisible()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(unsaved).toHaveCount(0)
  await expect(toast(page, confirmation).last()).toBeVisible()
}

/** Restores the starting version of the screen open in `page`. */
async function restoreStarting(page: Page) {
  await (await startingVersion(page)).getByRole('button', { name: 'Restore' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Restore version 1' }).click()
  await expect(toast(page, /version 1 restored/)).toBeVisible()
}

async function putBack(browser: Browser, path: string) {
  const context = await browser.newContext()
  const page = await context.newPage()
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
  await signIn(page, 'owner', path)
  await restoreStarting(page)
  await context.close()
}

/** Gives a product another category in the product editor. */
async function moveProduct(page: Page, slug: string, category: string) {
  await page.goto(`/admin/products/${slug}/details`)
  const form = page.getByRole('form', { name: 'Product details' })
  await form.getByLabel('Category').selectOption({ label: category })
  await form.getByRole('button', { name: 'Save details' }).click()
  await expect(toast(page, /saved|changed/i).first()).toBeVisible()
}

/** Opens a screen and confirms its Remove. */
async function removeFrom(page: Page, path: string, trigger: string) {
  await page.goto(path)
  await page.getByRole('button', { name: trigger }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: /^Remove / }).click()
  await expect(page).toHaveURL(/\/admin\/(categories|fabrics)$/)
}

/** The shop's header navigation: in the header from 1080 px, in the Menu drawer below. */
async function shopNav(shop: Page, isPhone: boolean) {
  if (isPhone) {
    await shop.getByRole('button', { name: 'Menu' }).click()
    return shop.getByRole('dialog', { name: 'Menu' }).getByRole('navigation', { name: 'Shop', exact: true })
  }
  return shop.getByRole('banner').getByRole('navigation', { name: 'Shop', exact: true })
}

test('a category: added with its menu link, given a product, open on the shop, hidden (404) and removed', async ({ page, browser }, testInfo) => {
  const isPhone = testInfo.project.name === 'phone'
  const slug = `mandarin-collar-${testInfo.project.name}`
  const name = isPhone ? 'Band collar shirts' : 'Mandarin collar shirts'
  await signIn(page, 'manager', '/admin/categories')
  await page.getByRole('link', { name: 'Add a category' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Add a category' })).toBeVisible()
  // The shop sells men's shirts only: a category is the men's, with no Women or Men to choose.
  await expect(page.getByRole('radio', { name: /^(Women|Men|Unisex)/ })).toHaveCount(0)
  await page.getByRole('textbox', { name: 'Name' }).fill(name)
  // New in's address is refused as it is typed.
  const address = page.getByRole('textbox', { name: 'Address' })
  await address.fill('new-in')
  await expect(page.getByText('/men/new-in is the address of New in, which the shop always has. Choose another address.')).toBeVisible()
  await address.fill(slug)
  await page.getByRole('textbox', { name: 'Description' }).fill('Shirts with a short standing collar, for the heat and for weddings.')
  await expect(page.getByRole('checkbox', { name: /Add to the menu/ })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: /Show it on the shop now/ })).toBeChecked()
  await page.getByRole('button', { name: 'Add category' }).click()
  await expect(toast(page, `${name} added. Its page is on the shop at /men/${slug}. It is in the menu.`)).toBeVisible()
  await expect(page).toHaveURL(/\/admin\/categories\/\d+$/)
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
  const categoryScreen = page.url()

  // The product editor offers it; the Band-Collar Linen Shirt moves into it.
  await moveProduct(page, 'the-band-collar-linen', name)

  // The shop: the collection answers at once, with the piece and the header's link.
  const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
  const opened = await shop.goto(`/men/${slug}`)
  expect(opened?.status()).toBe(200)
  await expect(shop.getByRole('heading', { level: 1, name })).toBeVisible()
  await expect(shop.getByRole('main').getByRole('link', { name: /The Band-Collar Linen Shirt/ }).first()).toBeVisible()
  // The phone menu says how many items each category holds after its name.
  const menuLink = new RegExp(`^${name}( \\d+ items?)?$`)
  await expect((await shopNav(shop, isPhone)).getByRole('link', { name: menuLink })).toBeVisible()

  // Hidden: the collection answers 404 at once and the link leaves the header; the piece stays on sale.
  await page.goto(categoryScreen)
  await page.getByRole('button', { name: 'Hide from the shop' }).click()
  await page.getByRole('dialog').getByRole('button', { name: `Hide ${name}` }).click()
  await expect(toast(page, `${name} is hidden. Its page and menu links are off the shop; its products are still on sale.`)).toBeVisible()
  expect((await shop.goto(`/men/${slug}`))?.status()).toBe(404)
  await shop.goto('/men/oxford-shirts')
  await expect((await shopNav(shop, isPhone)).getByRole('link', { name: menuLink })).toHaveCount(0)
  expect((await shop.goto('/products/the-band-collar-linen'))?.status()).toBe(200)
  // Its breadcrumb leaves the hidden collection out instead of leading to "not found".
  const crumbs = shop.getByRole('navigation', { name: 'Breadcrumb' })
  await expect(crumbs.getByRole('link', { name: 'Home', exact: true }).first()).toBeAttached()
  await expect(crumbs.getByRole('link', { name })).toHaveCount(0)

  // Put back: the piece returns to Linen shirts, and the category is removed with its menu link.
  await moveProduct(page, 'the-band-collar-linen', 'Linen shirts')
  await page.goto(categoryScreen)
  await page.getByRole('button', { name: 'Remove category' }).click()
  await page.getByRole('dialog').getByRole('button', { name: `Remove ${name}` }).click()
  await expect(toast(page, `${name} removed. Its menu links have gone with it.`)).toBeVisible()
  await expect(page).toHaveURL(/\/admin\/categories$/)
  expect((await shop.goto(`/men/${slug}`))?.status()).toBe(404)
  await shop.close()
})

test('a fabric: added with a swatch from the library, on /fabrics and its own page, then removed (404)', async ({ page, browser }, testInfo) => {
  const slug = `seersucker-${testInfo.project.name}`
  await signIn(page, 'manager', '/admin/fabrics')
  await page.getByRole('link', { name: 'Add a fabric' }).click()
  await page.getByRole('textbox', { name: 'Name' }).fill('Seersucker')
  await page.getByRole('textbox', { name: 'Address' }).fill(slug)
  await page.getByRole('textbox', { name: 'Woven in' }).fill('Salem, Tamil Nadu')
  await page.getByRole('textbox', { name: 'Weight' }).fill('130 g per square metre')
  await page.getByRole('textbox', { name: 'Description', exact: true }).fill('A cotton woven with puckered stripes, so it stands off the skin and dries quickly in the heat.')
  await page.getByRole('textbox', { name: 'What we make from it', exact: true }).fill('Summer shirts')

  const swatch = page.getByRole('group', { name: 'Swatch photograph' })
  await swatch.getByRole('button', { name: 'Choose a photograph' }).click()
  const drawer = page.getByRole('dialog', { name: 'Choose a photograph' })
  await drawer.getByLabel('Find a photograph').fill('chambray')
  await drawer.getByRole('button', { name: /chambray/i }).first().click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await swatch.getByRole('textbox', { name: 'Description', exact: true }).fill('Seersucker in blue and white stripes, close up.')
  await page.getByRole('button', { name: 'Add fabric' }).click()
  await expect(toast(page, `Seersucker added. Its page is on the shop at /fabrics/${slug}.`)).toBeVisible()
  await expect(page).toHaveURL(/\/admin\/fabrics\/\d+$/)
  const fabricScreen = page.url()

  const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
  await shop.goto('/fabrics')
  await expect(shop.getByRole('heading', { level: 2, name: 'Seersucker' })).toBeVisible()
  await expect(shop.getByRole('img', { name: 'Seersucker in blue and white stripes, close up.' })).toBeVisible()
  const opened = await shop.goto(`/fabrics/${slug}`)
  expect(opened?.status()).toBe(200)
  await expect(shop.getByRole('heading', { level: 1, name: 'Seersucker' })).toBeVisible()
  await expect(shop.getByText('Salem, Tamil Nadu', { exact: true })).toBeVisible()

  await page.goto(fabricScreen)
  await page.getByRole('button', { name: 'Remove fabric' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remove Seersucker' }).click()
  await expect(toast(page, `Seersucker removed. Its page at /fabrics/${slug} is off the shop.`)).toBeVisible()
  expect((await shop.goto(`/fabrics/${slug}`))?.status()).toBe(404)
  await shop.goto('/fabrics')
  await expect(shop.getByRole('heading', { level: 2, name: 'Seersucker' })).toHaveCount(0)
  await shop.close()
})

/**
 * Keeps the office page from prefetching shop pages, so the shop's visit after a save is the first
 * the server answers (the route's shared shell must carry the content's tag: src/server/site/README.md).
 */
async function keepOfficeOffShop(page: Page) {
  await page.route((url) => url.pathname === '/' || /^\/(men|journal|products|fabrics|search|help)(\/|$)/.test(url.pathname), (route) => route.abort())
}

test('a fabric’s words and a category’s name: changed and seen on the first visit after saving, then put back', async ({ page, browser }, testInfo) => {
  const isPhone = testInfo.project.name === 'phone'
  const usedFor = isPhone ? 'Oxford and button-down shirts' : 'Oxford shirts and more'
  const renamed = isPhone ? 'Work shirts' : 'Office shirts'
  // The pages as the shop has them before the changes, so each visit after saving is the first after it.
  const before = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
  for (const path of ['/fabrics', '/fabrics/oxford-cotton', '/men/formal-shirts']) await before.goto(path)
  await before.close()

  await keepOfficeOffShop(page)
  await signIn(page, 'manager', '/admin/fabrics')
  await page.getByRole('link', { name: 'Oxford cotton', exact: true }).first().click()
  await expect(page.getByRole('heading', { level: 1, name: 'Oxford cotton' })).toBeVisible()
  const fabricScreen = page.url()
  await page.getByRole('textbox', { name: 'What we make from it', exact: true }).fill(usedFor)
  await save(page, 'Oxford cotton saved. The shop shows it now.')

  await page.goto('/admin/categories')
  await page.getByRole('link', { name: 'Formal shirts', exact: true }).first().click()
  await expect(page.getByRole('heading', { level: 1, name: 'Formal shirts' })).toBeVisible()
  const categoryScreen = page.url()
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill(renamed)
  await save(page, `${renamed} saved. The shop shows it now.`)

  const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
  await shop.goto('/fabrics/oxford-cotton')
  await expect(shop.getByText(usedFor, { exact: true }).first()).toBeVisible()
  await shop.goto('/fabrics')
  await expect(shop.getByText(usedFor, { exact: true }).first()).toBeVisible()
  await shop.goto('/men/formal-shirts')
  await expect(shop.getByRole('heading', { level: 1, name: renamed })).toBeVisible()
  await expect((await shopNav(shop, isPhone)).getByRole('link', { name: new RegExp(`^${renamed}( \\d+ items?)?$`) })).toBeVisible()
  await shop.close()

  // Put back.
  await page.goto(fabricScreen)
  await page.getByRole('textbox', { name: 'What we make from it', exact: true }).fill('Oxford shirts')
  await save(page, 'Oxford cotton saved. The shop shows it now.')
  await page.goto(categoryScreen)
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Formal shirts')
  await save(page, 'Formal shirts saved. The shop shows it now.')
})

test('a size chart: a measurement out of order explained, a change and a measurement of the shop’s own saved and seen in the size guide, then restored', async ({ page, browser }) => {
  // The product page as the shop has it before the change, so the visit after saving is the first after it.
  const before = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
  await before.goto('/products/the-oxford-shirt')
  await before.close()
  await keepOfficeOffShop(page)
  await signIn(page, 'manager', '/admin/size-guide')
  await expect(page.getByRole('heading', { level: 1, name: 'Size guide' })).toBeVisible()
  const from = page.getByRole('textbox', { name: 'Fits a chest from, in centimetres, size M' })
  await expect(from).toHaveValue('98')
  await from.fill('90')
  await from.blur()
  await expect(page.getByText('The chest for size M must start higher than for size S.')).toBeVisible()
  await from.fill('99')
  await from.blur()
  await expect(page.getByText('The chest for size M must start higher than for size S.')).toHaveCount(0)
  // A measurement of the shop's own: a column after the chart's, a number for every size.
  await page.getByRole('button', { name: 'Add a measurement to shirts' }).click()
  await expect(page.getByRole('textbox', { name: 'Measurement 1', exact: true })).toBeFocused()
  await page.getByRole('textbox', { name: 'Measurement 1', exact: true }).fill('Collar')
  const collars = page.getByRole('textbox', { name: /^Collar in centimetres, size / })
  await expect(collars).toHaveCount(6)
  for (const [index, value] of ['37', '39', '41', '43', '45', '47'].entries()) await collars.nth(index).fill(value)
  await save(page, 'Size charts: saved and on the shop now.')

  // The first visit after saving already draws the new chart in the drawer.
  const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
  // Until the page is interactive, pressing Size guide does nothing (as in pdp.spec.ts).
  await shop.goto('/products/the-oxford-shirt', { waitUntil: 'networkidle' })
  await shop.getByRole('button', { name: /size guide/i }).first().click()
  const guide = shop.getByRole('dialog', { name: 'Size guide' })
  await expect(guide).toBeVisible()
  await guide.getByRole('button', { name: 'cm', exact: true }).click()
  const sizeM = guide.getByRole('table', { name: 'All measurements in centimetres' }).getByRole('row').filter({ has: shop.getByRole('rowheader', { name: 'M', exact: true }) })
  await expect(sizeM.getByText('99–102', { exact: true })).toBeVisible()
  await expect(guide.getByRole('columnheader', { name: 'Collar' })).toBeVisible()
  await expect(sizeM.getByText('39', { exact: true })).toBeVisible()
  // The size guide page draws the same chart.
  await shop.goto('/help/size-guide')
  await expect(shop.getByRole('columnheader', { name: 'Collar' }).first()).toBeAttached()
  await shop.close()

  await restoreStarting(page)
  await expect(from).toHaveValue('98')
})

test('the appearance: a colour changed and seen on the shop, a pair too faint refused, the house typeface changed, then the starting appearance restored', async ({ page, browser }) => {
  await signIn(page, 'owner', '/admin/settings/appearance')
  await expect(page.getByRole('heading', { level: 1, name: 'Appearance' })).toBeVisible()
  await expect(page.getByText(/Every pair of colours is easy to read/)).toBeVisible()

  // A deeper red and a warmer page: both pass the contrast check.
  await page.getByLabel('Bengal red', { exact: true }).fill('#8a2b22')
  await page.getByLabel('Oxford', { exact: true }).fill('#f2f0ec')
  await page.getByRole('radio', { name: /Castoro/ }).check()
  await save(page, 'Appearance: saved and on the shop now.')

  const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
  await shop.goto('/')
  const style = await shop.evaluate(() => {
    const root = getComputedStyle(document.documentElement)
    return { sale: root.getPropertyValue('--sale').trim(), ground: root.getPropertyValue('--ground').trim(), body: getComputedStyle(document.body).backgroundColor }
  })
  expect(style).toMatchObject({ sale: '#8a2b22', ground: '#f2f0ec' })
  expect(style.body).toBe('rgb(242, 240, 236)')
  await expect(shop.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#f2f0ec')
  const headline = shop.getByRole('heading', { level: 1 }).first()
  await expect.poll(() => headline.evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(/Castoro/)
  // The office keeps its own palette and typeface.
  const officeGround = await page.evaluate(() => getComputedStyle(document.querySelector('[data-palette="office"]')!).getPropertyValue('--ground').trim())
  expect(officeGround).toBe('#eef0ee')

  // Muted text too faint to read: said as it is chosen, and refused on saving.
  await page.getByLabel('Graphite', { exact: true }).fill('#9aa0b0')
  const faint = /^Muted text on the page background is too faint to read: \d(\.\d)? to 1, it needs 4\.5 to 1\.$/
  await expect(page.getByText(faint).first()).toBeVisible()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText(/too faint to read: .* Nothing has been saved yet\. The problems are shown beside the fields\./)).toBeVisible()
  await expect(page.getByLabel('Graphite', { exact: true })).toHaveAttribute('aria-invalid', 'true')
  await shop.reload()
  expect(await shop.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--ink-muted').trim())).not.toBe('#9aa0b0')
  await page.getByRole('button', { name: 'Back to the starting graphite' }).click()
  await expect(page.getByText(/Every pair of colours is easy to read/)).toBeVisible()

  // Back to the starting appearance: nothing is set on the shop's page any more.
  await page.reload()
  await restoreStarting(page)
  await shop.reload()
  expect(await shop.evaluate(() => document.documentElement.getAttribute('style'))).toBeNull()
  await expect(shop.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#eef0ee')
  await expect.poll(() => shop.getByRole('heading', { level: 1 }).first().evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(/Albert.Sans/)
  await shop.close()
})

test('a manager reads the appearance but cannot change it', async ({ page }) => {
  await signIn(page, 'manager', '/admin/settings/appearance')
  await expect(page.getByRole('heading', { level: 1, name: 'Appearance' })).toBeVisible()
  await expect(page.getByText('You can see the appearance but not change it. Only owners can.').first()).toBeVisible()
  await expect(page.getByLabel('Bengal red', { exact: true })).toBeDisabled()
  await expect(page.getByRole('radio', { name: /Castoro/ })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Restore the starting colours' })).toHaveCount(0)
})

test('the newsletter list is downloaded as a spreadsheet, safe to open', async ({ page }, testInfo) => {
  const who = testInfo.project.name
  await db`delete from newsletter_subscribers where email like '%@e2e.example.in'`
  await db`insert into newsletter_subscribers (email, source, consent_at) values
    (${`meera.${who}@e2e.example.in`}, 'footer', now() - interval '2 days'),
    (${`=cmd.${who}@e2e.example.in`}, 'checkout', now() - interval '5 days')`
  await signIn(page, 'manager', '/admin/newsletter')
  await expect(page.getByRole('heading', { level: 1, name: 'Newsletter' })).toBeVisible()
  await page.getByRole('searchbox', { name: 'Email address' }).fill('e2e.example.in')
  await page.getByRole('button', { name: 'Apply filters' }).click()
  await expect(page.getByRole('cell', { name: `meera.${who}@e2e.example.in` }).or(page.getByText(`meera.${who}@e2e.example.in`)).first()).toBeVisible()
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: /Download these as a spreadsheet/ }).click()])
  expect(download.suggestedFilename()).toMatch(/^newsletter-subscribers-\d{4}-\d{2}-\d{2}\.csv$/)
  const text = readFileSync((await download.path())!, 'utf8').replace(/^﻿/, '')
  const lines = text.split('\r\n')
  expect(lines[0]).toBe('Email address,Signed up,Where,Left')
  expect(lines).toContain(`'=cmd.${who}@e2e.example.in,${lines.find((l) => l.startsWith("'=cmd"))?.split(',')[1]},At checkout,`)
  expect(lines.some((line) => line.startsWith('='))).toBe(false)
  await db`delete from newsletter_subscribers where email like ${`%.${who}@e2e.example.in`}`
})
