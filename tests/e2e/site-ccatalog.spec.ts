import { readFileSync } from 'node:fs'
import { expect, signedIn, test, tick, type Browser, type Page } from './base'
import { db } from './db'
import { OXFORD_SHIRTS } from './fixtures'
import { interactive } from './helpers'

/*
 * The catalogue lists, the appearance and the newsletter in the browser, at 1440 px (desktop) and
 * 390 px (phone), on a production build: a category added with its menu link, given a product in
 * the product editor, open on the shop with its header link, hidden (404 at once) and removed; a
 * fabric added with a swatch from the library, on /fabrics and its own page, then removed (404); a
 * fabric's words and a category's name changed and seen on the first visit after saving, with more
 * products made in the fabric than its page shows at once; a size chart edited and seen in the size guide on a product page, then restored; a colour changed
 * and seen on the shop, a pair too faint refused, the house typeface changed and seen in the
 * headline, then the starting appearance restored; the newsletter list downloaded; a manager who
 * reads the appearance but cannot change it. Every test puts back what it changed through the
 * office, so the shop's cache follows; afterAll does it again for a test that stopped half way.
 * The shop sells men's clothing only: every category is the men's, at /men/<address>.
 */

const PASSWORD = 'stitchford-office-2026'
const EMAIL = { owner: 'priya@stitchford.com', manager: 'arjun@stitchford.com', assistant: 'neha@stitchford.com' } as const

/** A dark look that passes the contrast check. */
const DARK_LOOK = {
  Oxford: '#14181a',
  'Oxford deep': '#101314',
  Poplin: '#1c2123',
  Sky: '#26323c',
  Ink: '#f2f4f3',
  Graphite: '#b8c0bc',
  Rule: '#3a4340',
  Pencil: '#8a948f',
  'Madras green': '#86c8a6',
  'Bengal red': '#ff8a80',
  'Marker paper': '#1c2123',
  Buttons: '#f2f4f3',
}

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
      const moved = await db`select id from products where slug = 'the-band-collar-linen' and category_id = ${category.id}`
      if (moved.length) await moveProduct(page, 'the-band-collar-linen', 'Linen shirts')
      await removeFrom(page, `/admin/categories/${category.id}`, 'Remove category')
    }
    if (fabric) await removeFrom(page, `/admin/fabrics/${fabric.id}`, 'Remove fabric')
    await context.close()
  }
  // Oxford cotton's products and "Used for" or Formal shirts' name, left changed by a test that stopped half way.
  await fileUnder(null)
  const [oxford] = await db<{ id: number; usedFor: string | null }[]>`select id, used_for as "usedFor" from fabrics where slug = 'oxford-cotton'`
  const [formal] = await db<{ id: number; name: string }[]>`select id, name from categories where slug = 'formal-shirts'`
  if ((oxford && oxford.usedFor !== 'Oxford shirts') || (formal && formal.name !== 'Formal shirts')) {
    const context = await browser.newContext()
    const page = await context.newPage()
    await db`delete from rate_limit_hits where bucket like 'staff-%'`
    await signIn(page, 'manager', '/admin/fabrics')
    if (oxford && oxford.usedFor !== 'Oxford shirts') {
      await page.goto(`/admin/fabrics/${oxford.id}`)
      await fill(page, 'Used for', 'Oxford shirts')
      await save(page, 'Oxford cotton saved.')
    }
    if (formal && formal.name !== 'Formal shirts') {
      await page.goto(`/admin/categories/${formal.id}`)
      await fill(page, 'Name', 'Formal shirts')
      await save(page, 'Formal shirts saved.')
    }
    await context.close()
  }
  await db`delete from newsletter_subscribers where email like '%@e2e.example.in'`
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
  await signedIn(page)
}

function toast(page: Page, text: string | RegExp) {
  return page.getByRole('region', { name: 'Notifications' }).getByText(text)
}

/** Types into a field of a screen opened by its address, once the screen listens: words typed before that are not a change. */
async function fill(page: Page, name: string, value: string) {
  const field = page.getByRole('textbox', { name, exact: true })
  await interactive(field)
  await field.fill(value)
}

/**
 * Saves the screen open in `page` (one Save button, in its bar) and waits until the save is done: a
 * confirmation from an earlier save may still be showing (a toast stays six seconds), so the line
 * about unsaved changes, which goes once the saved version has come back, is awaited too.
 */
async function save(page: Page, confirmation: string | RegExp) {
  const unsaved = page.getByText(/^Unsaved changes\./)
  await expect(unsaved).toBeVisible()
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()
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
  await form.getByLabel('Category', { exact: true }).selectOption({ label: category })
  await form.getByRole('button', { name: 'Save changes', exact: true }).click()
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
  // Twenty pages, one after the other.
  test.slow()
  const isPhone = testInfo.project.name === 'phone'
  const slug = `mandarin-collar-${testInfo.project.name}`
  const name = isPhone ? 'Band collar shirts' : 'Mandarin collar shirts'
  await signIn(page, 'manager', '/admin/categories')
  await page.getByRole('link', { name: 'Add category' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Add category' })).toBeVisible()
  // The shop sells men's clothing only: a category is the men's, with no Women or Men to choose.
  await expect(page.getByRole('radio', { name: /^(Women|Men|Unisex)/ })).toHaveCount(0)
  await page.getByRole('textbox', { name: 'Name' }).fill(name)
  // New in's address is refused as it is typed.
  const address = page.getByRole('textbox', { name: 'Web address' })
  await address.fill('new-in')
  await expect(page.getByText('/men/new-in is reserved for New in. Choose another web address.')).toBeVisible()
  await address.fill(slug)
  await page.getByRole('textbox', { name: 'Description' }).fill('Shirts with a short standing collar, for the heat and for weddings.')
  await expect(page.getByRole('checkbox', { name: /Add to the menu/ })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: /Show in the shop/ })).toBeChecked()
  await page.getByRole('button', { name: 'Add category' }).click()
  await expect(toast(page, `${name} added. Its page is now visible at /men/${slug}. It has been added to the menu.`)).toBeVisible()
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

  // Hidden: the collection answers 404 at once and the link leaves the header, and its product leaves the shop (STITCHFORD.md §4.6).
  await page.goto(categoryScreen)
  await page.getByRole('button', { name: 'Hide from the shop' }).click()
  await page.getByRole('dialog').getByRole('button', { name: `Hide ${name}` }).click()
  await expect(toast(page, `${name} hidden from the shop. Its page, its product and its links are no longer visible to customers.`)).toBeVisible()
  expect((await shop.goto(`/men/${slug}`))?.status()).toBe(404)
  await shop.goto('/men/oxford-shirts')
  await expect((await shopNav(shop, isPhone)).getByRole('link', { name: menuLink })).toHaveCount(0)
  expect((await shop.goto('/products/the-band-collar-linen'))?.status()).toBe(404)

  // Put back: the piece returns to Linen shirts and to the shop, and the category is removed with its menu link.
  await moveProduct(page, 'the-band-collar-linen', 'Linen shirts')
  expect((await shop.goto('/products/the-band-collar-linen'))?.status()).toBe(200)
  await page.goto(categoryScreen)
  await page.getByRole('button', { name: 'Remove category' }).click()
  await page.getByRole('dialog').getByRole('button', { name: `Remove ${name}` }).click()
  await expect(toast(page, `${name} removed. Its menu links were also removed.`)).toBeVisible()
  await expect(page).toHaveURL(/\/admin\/categories$/)
  expect((await shop.goto(`/men/${slug}`))?.status()).toBe(404)
  await shop.close()
})

test('a category of another kind of clothing: what one item is called is asked when it is added, and named missing until it is entered', async ({ page }, testInfo) => {
  const add = async (name: string, type: string) => {
    await page.goto('/admin/categories/new')
    await page.getByRole('textbox', { name: 'Name' }).fill(name)
    await page.getByRole('textbox', { name: 'Web address' }).fill(`e2e-${name.toLowerCase()}-${testInfo.project.name}`)
    await page.getByRole('textbox', { name: /^Product type/ }).fill(type)
    // Hidden from the start, so the shop is as it was. The box is drawn over the field by its label.
    for (const box of [/Add to the menu/, /Show in the shop/]) await tick(page.getByRole('checkbox', { name: box }), false)
    await page.getByRole('button', { name: 'Add category' }).click()
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
  }
  const point = page.getByRole('region', { name: 'Ready for the shop' }).getByRole('listitem').filter({ has: page.getByRole('heading', { name: /^Product type/ }) })
  const field = page.getByRole('textbox', { name: /^Product type/ })
  await signIn(page, 'manager', '/admin/categories')
  try {
    await add('Kurtas', 'kurta')
    await expect(field).toHaveValue('Kurta')
    await expect(point.getByRole('heading')).toHaveText('Product type: done')
    await expect(point).toContainText('Customers see “Kurta” in Product details, the size guide and delivery information.')

    // Without one, customers would read "Shirt": the page says so, and leads to the field.
    await add('Waistcoats', '')
    await expect(point.getByRole('heading')).toHaveText('Product type: missing')
    await expect(point).toContainText('Customers see “Shirt” in Product details, the size guide and delivery information. Enter another product type if these are not shirts.')
    // As often as it is pressed: the second time the address already names the field.
    for (let press = 0; press < 2; press++) {
      await point.getByRole('link', { name: 'Edit the product type' }).click()
      await expect(field).toBeInViewport()
      await page.getByRole('heading', { level: 1 }).scrollIntoViewIfNeeded()
      await expect(field).not.toBeInViewport()
    }
    await field.fill('Waistcoat')
    await page.getByRole('button', { name: 'Save changes', exact: true }).click()
    await expect(toast(page, /^Waistcoats saved\./)).toBeVisible()
    await expect(point.getByRole('heading')).toHaveText('Product type: done')
  } finally {
    await db`delete from categories where slug like 'e2e-%'`
  }
})

test('a fabric: added with a swatch from the library, on /fabrics and its own page, then removed (404)', async ({ page, browser }, testInfo) => {
  const slug = `seersucker-${testInfo.project.name}`
  await signIn(page, 'manager', '/admin/fabrics')
  await page.getByRole('link', { name: 'Add fabric' }).click()
  await page.getByRole('textbox', { name: 'Name' }).fill('Seersucker')
  await page.getByRole('textbox', { name: 'Web address' }).fill(slug)
  await page.getByRole('textbox', { name: 'Origin' }).fill('Salem, Tamil Nadu')
  await page.getByRole('textbox', { name: 'Weight' }).fill('130 g per square metre')
  await page.getByRole('textbox', { name: 'Description', exact: true }).fill('A cotton woven with puckered stripes, so it stands off the skin and dries quickly in the heat.')
  await page.getByRole('textbox', { name: 'Used for', exact: true }).fill('Summer shirts')

  const swatch = page.getByRole('group', { name: 'Swatch photograph' })
  await swatch.getByRole('button', { name: 'Choose photograph' }).click()
  const drawer = page.getByRole('dialog', { name: 'Choose photograph' })
  await drawer.getByLabel('Search photographs').fill('chambray')
  await drawer.getByRole('button', { name: /chambray/i }).first().click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await swatch.getByRole('textbox', { name: 'Description', exact: true }).fill('Seersucker in blue and white stripes, close up.')
  await page.getByRole('button', { name: 'Add fabric' }).click()
  await expect(toast(page, `Seersucker added. Its page is now visible at /fabrics/${slug}.`)).toBeVisible()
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
  await expect(toast(page, `Seersucker removed. Its page at /fabrics/${slug} is no longer available.`)).toBeVisible()
  expect((await shop.goto(`/fabrics/${slug}`))?.status()).toBe(404)
  await shop.goto('/fabrics')
  await expect(shop.getByRole('heading', { level: 2, name: 'Seersucker' })).toHaveCount(0)
  await shop.close()
})

/** Files the Oxford shirts the tests add under this fabric, or none, as they start (tests/e2e/fixtures.ts). */
async function fileUnder(fabric: string | null) {
  await db`update products set fabric_id = (select id from fabrics where slug = ${fabric}) where slug like 'the-everyday-oxford-%'`
}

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
  // Used for the shirts the tests add as well, more than its page shows at once; saving its words brings the page up to date.
  await fileUnder('oxford-cotton')
  await fill(page, 'Used for', usedFor)
  await save(page, 'Oxford cotton saved.')

  await page.goto('/admin/categories')
  await page.getByRole('link', { name: 'Formal shirts', exact: true }).first().click()
  await expect(page.getByRole('heading', { level: 1, name: 'Formal shirts' })).toBeVisible()
  const categoryScreen = page.url()
  await fill(page, 'Name', renamed)
  await save(page, `${renamed} saved.`)

  const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
  await shop.goto('/fabrics/oxford-cotton', { waitUntil: 'networkidle' })
  await expect(shop.getByText(usedFor, { exact: true }).first()).toBeVisible()
  const made = shop.getByRole('region', { name: 'Styles in Oxford cotton' })
  await expect(made.getByText(`${OXFORD_SHIRTS} items`, { exact: true })).toBeVisible()
  await expect(made.locator('article')).toHaveCount(12)
  await expect(made.getByText(`Showing 12 of ${OXFORD_SHIRTS} items`).first()).toBeVisible()
  await made.getByRole('button', { name: 'Load more' }).click()
  await expect(shop).toHaveURL(/\/fabrics\/oxford-cotton\?page=2$/)
  await expect(made.locator('article')).toHaveCount(OXFORD_SHIRTS)
  await expect(made.locator('article').nth(12).locator('a[href^="/products/"]')).toBeFocused()
  await expect(made.getByRole('button', { name: 'Load more' })).toHaveCount(0)
  await shop.goto('/fabrics')
  await expect(shop.getByText(usedFor, { exact: true }).first()).toBeVisible()
  await shop.goto('/men/formal-shirts')
  await expect(shop.getByRole('heading', { level: 1, name: renamed })).toBeVisible()
  await expect((await shopNav(shop, isPhone)).getByRole('link', { name: new RegExp(`^${renamed}( \\d+ items?)?$`) })).toBeVisible()
  await shop.close()

  // Put back.
  await fileUnder(null)
  await page.goto(fabricScreen)
  await fill(page, 'Used for', 'Oxford shirts')
  await save(page, 'Oxford cotton saved.')
  // Its products state their own fabric line and fabric details: a new weight asks to check them.
  const weight = page.getByRole('textbox', { name: 'Weight' })
  const stored = await weight.inputValue()
  const check = 'Oxford cotton saved. Each product states its own fabric line and fabric details, so please check the 2 products in this fabric.'
  await weight.fill('150 g per square metre')
  await save(page, check)
  await page.getByRole('link', { name: 'View products' }).first().click()
  await expect(page).toHaveURL(/#products-in-fabric$/)
  await expect(page.getByRole('region', { name: 'Products in this fabric' }).getByRole('link', { name: 'The Oxford Shirt' })).toBeInViewport()
  await weight.fill(stored)
  await save(page, check)
  // The link leads there a second time too, with the address already on that part.
  await page.getByRole('link', { name: 'View products' }).last().click()
  await expect(page.getByRole('region', { name: 'Products in this fabric' }).getByRole('link', { name: 'The Oxford Shirt' })).toBeInViewport()
  await page.goto(categoryScreen)
  await fill(page, 'Name', 'Formal shirts')
  await save(page, 'Formal shirts saved.')
})

test('a size chart: a measurement out of order explained, a change and a measurement of the shop’s own saved and seen in the size guide, then restored', async ({ page, browser }) => {
  // The product page as the shop has it before the change, so the visit after saving is the first after it.
  const before = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
  await before.goto('/products/the-oxford-shirt')
  await before.close()
  await keepOfficeOffShop(page)
  await signIn(page, 'manager', '/admin/size-guide')
  await expect(page.getByRole('heading', { level: 1, name: 'Size guide' })).toBeVisible()
  const shirts = page.getByRole('region', { name: 'Shirts', exact: true })
  const from = shirts.getByRole('textbox', { name: 'Fits chest from, in centimetres, size M' })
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
  await save(page, 'Size charts saved.')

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
  await expect(page.getByText(/colour pairs are easy to read/)).toBeVisible()

  // A deeper red and a warmer page: both pass the contrast check.
  await page.getByLabel('Bengal red', { exact: true }).fill('#8a2b22')
  await page.getByLabel('Oxford', { exact: true }).fill('#f2f0ec')
  await page.getByRole('radio', { name: /Castoro/ }).check()
  await save(page, 'Appearance saved.')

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
  // The Credits page names the typeface in use, with its makers.
  await shop.goto('/credits')
  await expect(shop.getByRole('link', { name: 'Castoro', exact: true })).toHaveAttribute('href', /github\.com\/TiroTypeworks\/Castoro/)
  // The office keeps its own palette and typeface.
  const officeGround = await page.evaluate(() => getComputedStyle(document.querySelector('[data-palette="office"]')!).getPropertyValue('--ground').trim())
  expect(officeGround).toBe('#eef0ee')

  // Secondary text too faint to read: said as it is chosen, and refused on saving.
  await page.getByLabel('Graphite', { exact: true }).fill('#9aa0b0')
  const faint = /^Secondary text on the page background is too faint to read\. Contrast: \d(\.\d)? to 1 \(minimum 4\.5 to 1\)\.$/
  await expect(page.getByText(faint).first()).toBeVisible()
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(page.getByText(/too faint to read\. .* Your changes have not been saved\./)).toBeVisible()
  await expect(page.getByLabel('Graphite', { exact: true })).toHaveAttribute('aria-invalid', 'true')
  await shop.reload()
  expect(await shop.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--ink-muted').trim())).not.toBe('#9aa0b0')
  await page.getByRole('button', { name: 'Restore default graphite' }).click()
  await expect(page.getByText(/colour pairs are easy to read/)).toBeVisible()

  // A dark look: every pair can be read, but not on the light backgrounds of journal stories, which are then left out.
  const stories = page.getByText('Journal stories with a slate, sage or rust background are shown on the page background')
  await expect(stories).toBeHidden()
  for (const [name, code] of Object.entries(DARK_LOOK)) await page.getByLabel(name, { exact: true }).fill(code)
  await expect(page.getByText(/colour pairs are easy to read/)).toBeVisible()
  await expect(stories).toBeVisible()
  // Saved, the shop is dark, and a product's technical drawing, in dark lines, still lies on the light paper it was drawn for.
  await save(page, /^Appearance saved/)
  await shop.goto('/products/the-oxford-shirt')
  const drawing = shop.getByRole('main').locator('img[src$="/flat.svg"]').filter({ visible: true }).first()
  await drawing.scrollIntoViewIfNeeded()
  await expect(shop.locator('meta[name="theme-color"]')).toHaveAttribute('content', DARK_LOOK.Oxford)
  expect(await drawing.evaluate((img) => getComputedStyle(img.parentElement!).backgroundColor)).toBe('rgb(243, 245, 242)')
  // Printed on white paper, its words are in the starting ink: the light ones of a dark look can hardly be read there.
  const ink = () => shop.getByRole('main').getByRole('heading', { level: 1 }).evaluate((title) => getComputedStyle(title).color)
  expect(await ink()).toBe('rgb(242, 244, 243)')
  await shop.emulateMedia({ media: 'print' })
  const printed = await ink()
  await shop.emulateMedia({ media: 'screen' })

  // Back to the starting appearance: nothing of it is set on the shop's page any more. (The bar at the foot of a phone says there how high it is.)
  await page.reload()
  await restoreStarting(page)
  await shop.reload()
  expect(await ink()).toBe(printed)
  expect(printed).not.toBe('rgb(242, 244, 243)')
  expect(await shop.evaluate(() => [...document.documentElement.style].filter((name) => name !== '--pinned-bar'))).toEqual([])
  await expect(shop.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#eef0ee')
  await expect.poll(() => shop.getByRole('heading', { level: 1 }).first().evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(/Albert.Sans/)
  await shop.close()
})

test('a manager reads the appearance but cannot change it', async ({ page }) => {
  await signIn(page, 'manager', '/admin/settings/appearance')
  await expect(page.getByRole('heading', { level: 1, name: 'Appearance' })).toBeVisible()
  await expect(page.getByText('You can view these settings. Only owners can change them.').first()).toBeVisible()
  await expect(page.getByLabel('Bengal red', { exact: true })).toBeDisabled()
  await expect(page.getByRole('radio', { name: /Castoro/ })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Save changes', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Restore default colours' })).toHaveCount(0)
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
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: /Download filtered list as a spreadsheet/ }).click()])
  expect(download.suggestedFilename()).toMatch(/^newsletter-subscribers-\d{4}-\d{2}-\d{2}\.csv$/)
  const text = readFileSync((await download.path())!, 'utf8').replace(/^﻿/, '')
  const lines = text.split('\r\n')
  expect(lines[0]).toBe('Email address,Signed up,Source,Unsubscribed,Unsubscribe link')
  const [address, , source, left, link] = lines.find((l) => l.startsWith("'=cmd"))!.split(',')
  expect([address, source, left]).toEqual([`'=cmd.${who}@e2e.example.in`, 'Checkout', ''])
  expect(link).toMatch(/^http.*\/unsubscribe\//)
  expect(lines.some((line) => line.startsWith('='))).toBe(false)
  await db`delete from newsletter_subscribers where email like ${`%.${who}@e2e.example.in`}`
})
