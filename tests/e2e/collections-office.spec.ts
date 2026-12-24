import { readFile } from 'node:fs/promises'
import { expect, test, tick, type Browser, type Page } from './base'
import { db, main, openOffice, putBack, save, toast } from './office'
import { closeDb, expectNoOverflow, expectProfessionalCopy, interactive, restorePolicies, setPolicies } from './helpers'

/*
 * What the owner decides about the range, at 1440 px (desktop) and 390 px (phone): a collection picked
 * by hand, the order of a collection's products (one first, one straight to a position), New in and the
 * Fabrics section taken off the shop, All products shown without a menu link, a collection's opening
 * order and filters, a sold-out item last or in its place, a name put back from the History with its links, the menu in the categories'
 * order, a size chart for another garment, a sale on several products, reviews not shown, and prices
 * and stock from a spreadsheet. Each is changed in the office, seen in the shop at once, and put back
 * through the office.
 */

test.setTimeout(120_000)

const SCREENS = { collections: '/admin/site/collections/shared', 'fabrics.index': '/admin/site/fabrics', 'settings.menus': '/admin/site/menus', 'size-charts': '/admin/size-guide' } as const

test.beforeEach(async () => {
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
})

test.afterAll(async ({ browser }) => {
  await tidyCollections(browser)
  await putBack(browser, SCREENS)
  const page = await browser.newPage()
  await publishDraft(page)
  await page.close()
  await restorePolicies(browser)
  await db.end()
  await closeDb()
})

/** Removes a hand-picked collection a test left behind, shows New in again and hides All products. */
async function tidyCollections(browser: Browser) {
  const left = await db<{ slug: string; picked: boolean }[]>`select slug, picked from collections where picked or (slug = 'new-in' and hidden) or (slug = 'all' and not hidden)`
  if (!left.length) return
  const page = await browser.newPage()
  for (const { slug, picked } of left) {
    await openOffice(page, `/admin/site/collections/men/${slug}`)
    if (picked) {
      await page.getByRole('button', { name: 'Remove collection' }).click()
      await page.getByRole('dialog').getByRole('button', { name: /^Remove / }).click()
    } else {
      const back = slug === 'all' ? { trigger: 'Hide from the shop', button: /^Hide / } : { trigger: 'Show in the shop', button: /^Show / }
      await confirm(page, back.trigger, back.button)
    }
    await expect(toast(page, /removed|shown|hidden/).first()).toBeVisible()
  }
  await page.close()
}

const visitor = (browser: Browser, page: Page) => browser.newPage({ viewport: page.viewportSize() ?? undefined })

/** The names of the products a collection shows, in order. */
async function shown(shop: Page, path: string) {
  await shop.goto(path)
  await expect(main(shop).getByRole('heading', { level: 1 })).toBeVisible()
  await expect(main(shop).locator('article').first()).toBeVisible()
  return main(shop).locator('article > a[href^="/products/"] [class*="name"]').allInnerTexts()
}

/** The shop's header navigation: in the header from 1080 px, in the Menu drawer below. */
async function shopNav(shop: Page) {
  if (shop.viewportSize()!.width >= 1080) return shop.getByRole('banner').getByRole('navigation', { name: 'Shop', exact: true })
  const menu = shop.getByRole('button', { name: 'Menu', exact: true })
  await interactive(menu)
  await menu.click()
  return shop.getByRole('dialog', { name: 'Menu' }).getByRole('navigation', { name: 'Shop', exact: true })
}

async function confirm(page: Page, trigger: string | RegExp, button: string | RegExp) {
  await page.getByRole('button', { name: trigger }).first().click()
  await page.getByRole('dialog').getByRole('button', { name: button }).click()
}

test('a collection picked by hand: named, filled in order, shown with its menu link, given another address, and removed (404)', async ({ page, browser }, testInfo) => {
  const slug = `office-edit-${testInfo.project.name}`
  await openOffice(page, '/admin/categories')
  await page.getByRole('link', { name: 'Add hand-picked collection' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Add hand-picked collection' })).toBeVisible()
  await expectNoOverflow(page, 'Add hand-picked collection')
  await page.getByRole('textbox', { name: 'Name' }).fill('The Office Edit')
  await page.getByRole('textbox', { name: 'Web address' }).fill(slug)
  await page.getByRole('textbox', { name: 'Introduction' }).fill('Shirts for the working week, from Oxford cotton to crisp poplin.')
  await page.getByRole('button', { name: 'Add collection' }).click()
  await expect(toast(page, /The Office Edit added\. It is hidden until you show it\./)).toBeVisible()

  const shop = await visitor(browser, page)
  expect((await shop.goto(`/men/${slug}`))?.status()).toBe(404)

  const picker = page.getByRole('group', { name: 'Products in The Office Edit' }).first()
  // Both ticked in one visit, each from its own search, and added in the order they were ticked.
  await picker.getByRole('button', { name: 'Add products' }).click()
  const drawer = page.getByRole('dialog', { name: 'Add products' })
  await expect(drawer.getByText('You can add 200 more products.')).toBeVisible()
  await expect(drawer.getByRole('button', { name: 'Add products' })).toBeDisabled()
  for (const name of ['The Poplin Shirt', 'The Oxford Shirt']) {
    await drawer.getByLabel('Search products').fill(name)
    await tick(drawer.getByRole('checkbox', { name: new RegExp(`^${name}`) }))
  }
  await expect(drawer.getByText('You can add 198 more products.')).toBeVisible()
  await drawer.getByRole('button', { name: 'Add 2 products' }).click()
  await expect(drawer).toHaveCount(0)
  await expect(picker.getByRole('button', { name: 'Add products' })).toBeFocused()
  // Opened again, those in the list are marked and cannot be added twice.
  await picker.getByRole('button', { name: 'Add products' }).click()
  await drawer.getByLabel('Search products').fill('The Oxford Shirt')
  await expect(drawer.getByRole('checkbox', { name: /^The Oxford Shirt Already added/ })).toBeDisabled()
  await expectNoOverflow(page, 'Add products')
  // In a search with words in it, Esc clears them first, as browsers do. The next one closes the drawer.
  await page.keyboard.press('Escape')
  await expect(drawer.getByLabel('Search products')).toHaveValue('')
  await page.keyboard.press('Escape')
  await expect(drawer).toHaveCount(0)
  await page.getByRole('button', { name: 'Save products' }).click()
  await expect(toast(page, 'Products of The Office Edit saved.')).toBeVisible()
  await expectNoOverflow(page, 'The Office Edit in the office')
  await confirm(page, 'Show in the shop', 'Show The Office Edit')
  await expect(toast(page, /The Office Edit shown in the shop/)).toBeVisible()

  expect(await shown(shop, `/men/${slug}`)).toEqual(['The Poplin Shirt', 'The Oxford Shirt'])
  await expect(main(shop).getByText('Shirts for the working week, from Oxford cotton to crisp poplin.')).toBeVisible()
  await expectProfessionalCopy(shop)
  await expect((await shopNav(shop)).getByRole('link', { name: /^The Office Edit/ }).first()).toBeVisible()
  // Each product keeps its own category on its page.
  await shop.goto('/products/the-oxford-shirt')
  await expect(shop.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Oxford shirts' })).toBeVisible()

  // Another address: its screen, its menu link and visitors to the old one move with it.
  const moved = `office-wear-${testInfo.project.name}`
  await page.getByRole('button', { name: 'Change address' }).click()
  const address = page.getByRole('dialog', { name: 'Change web address' })
  await address.getByRole('textbox', { name: 'New web address' }).fill(moved)
  await address.getByRole('button', { name: 'Change address' }).click()
  await expect(toast(page, new RegExp(`^The web address is now /men/${moved}\\.`))).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`/admin/site/collections/men/${moved}$`))
  await expect(page.getByRole('button', { name: 'Remove collection' })).toBeVisible()
  await shop.goto(`/men/${slug}`)
  await expect(shop).toHaveURL(new RegExp(`/men/${moved}$`))
  await expect((await shopNav(shop)).getByRole('link', { name: /^The Office Edit/ }).first()).toHaveAttribute('href', `/men/${moved}`)

  await confirm(page, 'Remove collection', 'Remove The Office Edit')
  await expect(page).toHaveURL(/\/admin\/categories$/)
  for (const gone of [slug, moved]) expect((await shop.goto(`/men/${gone}`))?.status()).toBe(404)
  await db`delete from old_addresses where path = ${`/men/${slug}`}`
  await shop.goto('/men/oxford-shirts')
  await expect((await shopNav(shop)).getByRole('link', { name: /^The Office Edit/ })).toHaveCount(0)
  await shop.close()
})

test('the order of a collection’s products: moved in the office, the same in the shop', async ({ page, browser }) => {
  const shop = await visitor(browser, page)
  const before = await shown(shop, '/men/formal-shirts')
  expect(before.length).toBeGreaterThan(1)
  const last = before.at(-1)!
  await openOffice(page, '/admin/site/collections/men/formal-shirts')
  await page.getByRole('button', { name: `Move ${last} first` }).click()
  await expect(toast(page, `${last} moved to position 1 of ${before.length}.`)).toBeVisible()
  expect(await shown(shop, '/men/formal-shirts')).toEqual([last, ...before.slice(0, -1)])
  for (const name of [...before].reverse()) {
    if ((await shown(shop, '/men/formal-shirts'))[0] === name) continue
    await page.reload()
    const first = page.getByRole('button', { name: `Move ${name} first` })
    await interactive(first)
    await first.click()
    await expect(toast(page, `${name} moved to position 1 of ${before.length}.`).last()).toBeVisible()
  }
  expect(await shown(shop, '/men/formal-shirts')).toEqual(before)
  await shop.close()
})

test('a product moved straight to a position in All products, seen in its category, and moved back', async ({ page, browser }) => {
  const shop = await visitor(browser, page)
  const before = await shown(shop, '/men/linen-shirts')
  const last = before.at(-1)!
  await openOffice(page, '/admin/site/collections/men/all')
  const opens = page.getByRole('button', { name: `Move ${last} to a position` })
  const move = async (position: number) => {
    await opens.click()
    const place = main(page).getByLabel('Move to position')
    await expect(place).toBeFocused()
    await place.selectOption({ value: String(position - 1) })
    await main(page).getByRole('button', { name: `Move ${last.replace(/^The /, 'the ')}`, exact: true }).click()
    await expect(toast(page, new RegExp(`^${last} moved to position ${position} of \\d+\\.$`)).last()).toBeVisible()
    await expect(place).toHaveCount(0)
    await expect(opens).toBeFocused()
  }
  // First, Up, Down and Move to fit on the narrowest phone too.
  const window = page.viewportSize()!
  await page.setViewportSize({ width: 320, height: window.height })
  await expectNoOverflow(page, 'Move to')
  await page.setViewportSize(window)
  const rows = main(page).locator('tbody tr')
  await expect(rows.filter({ hasText: last })).toBeVisible()
  const place = 1 + (await rows.evaluateAll((all, name) => all.findIndex((row) => row.textContent?.includes(name)), last))
  expect(place).toBeGreaterThan(1)
  await move(1)
  expect(await shown(shop, '/men/linen-shirts')).toEqual([last, ...before.slice(0, -1)])
  await move(place)
  expect(await shown(shop, '/men/linen-shirts')).toEqual(before)
  await shop.close()
})

test('New in taken off the shop with its links, and shown again', async ({ page, browser }) => {
  const shop = await visitor(browser, page)
  await openOffice(page, '/admin/site/collections/men/new-in')
  await confirm(page, 'Hide from the shop', 'Hide New in')
  await expect(toast(page, /New in hidden from the shop/)).toBeVisible()
  expect((await shop.goto('/men/new-in'))?.status()).toBe(404)
  await shop.goto('/')
  await expect(shop.locator('a[href^="/men/new-in"]')).toHaveCount(0)
  await confirm(page, 'Show in the shop', 'Show New in')
  await expect(toast(page, 'New in shown in the shop at /men/new-in, with its menu links.')).toBeVisible()
  expect((await shop.goto('/men/new-in'))?.status()).toBe(200)
  await shop.close()
})

test('All products shown while no menu links to it: the office says so, and where to add a link', async ({ page, browser }) => {
  const shop = await visitor(browser, page)
  await openOffice(page, '/admin/site/collections/men/all')
  await expect(main(page).getByText('It is not linked from the menus. To add a link, open Site, Menus and footer.')).toBeVisible()
  await confirm(page, 'Show in the shop', 'Show All products')
  await expect(toast(page, 'All products shown in the shop at /men/all. It has no menu link of its own yet. To add one, open Site, Menus and footer.')).toBeVisible()
  await expectNoOverflow(page, 'All products in the office')
  expect((await shop.goto('/men/all'))?.status()).toBe(200)
  await shop.goto('/men/oxford-shirts')
  await expect(shop.locator('a[href^="/men/all"]')).toHaveCount(0)
  await confirm(page, 'Hide from the shop', 'Hide All products')
  await expect(toast(page, /All products hidden from the shop/)).toBeVisible()
  expect((await shop.goto('/men/all'))?.status()).toBe(404)
  await shop.close()
})

test('a collection’s opening order and the shop’s filters, published and restored', async ({ page, browser }) => {
  const shop = await visitor(browser, page)
  await openOffice(page, '/admin/site/collections/men/formal-shirts')
  await page.getByLabel('Opens with').selectOption({ label: 'Price: high to low' })
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(toast(page, /published/i).first()).toBeVisible()
  await openOffice(page, '/admin/site/collections/shared')
  await tick(page.getByRole('checkbox', { name: /^Colour/ }), false)
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(toast(page, /published/i).first()).toBeVisible()

  expect((await shown(shop, '/men/formal-shirts'))[0]).toBe('The Pinstripe Shirt')
  const sheet = shop.getByRole('button', { name: 'Filter and sort' })
  const phone = (page.viewportSize()?.width ?? 1440) < 768
  if (phone) await sheet.click()
  const filters = shop.getByRole(phone ? 'dialog' : 'form', { name: 'Filter and sort' })
  await expect(filters.getByText('Price: high to low').first()).toBeAttached()
  await expect(filters.getByText('Size', { exact: true }).first()).toBeVisible()
  await expect(filters.getByText('Colour', { exact: true })).toHaveCount(0)

  await putBack(browser, { collections: SCREENS.collections })
  await publishDraft(page)
  expect((await shown(shop, '/men/formal-shirts'))[0]).toBe('The Poplin Shirt')
  await shop.close()
})

test('a sold-out item last in its category, or in its place once the owner turns that off', async ({ page, browser }) => {
  const slug = 'the-poplin-shirt'
  const shop = await visitor(browser, page)
  const before = await shown(shop, '/men/formal-shirts')
  expect(before[0]).toBe('The Poplin Shirt')
  const stock = await db<{ id: number; stock: number }[]>`select v.id, v.stock from variants v join products p on p.id = v.product_id where p.slug = ${slug} order by v.id`
  const [one, ...rest] = stock
  // The last piece leaves through the office, and comes back through it. The shop's lists follow the
  // stock in the background, so the first visit after it may still show the order before.
  const now = (names: string[]) => expect.poll(() => shown(shop, '/men/formal-shirts')).toEqual(names)
  const change = async (reason: string) => {
    await openOffice(page, `/admin/products/${slug}/stock`)
    const form = page.getByRole('form', { name: 'Update stock' })
    await form.getByLabel('Reason').selectOption({ label: reason })
    await form.locator(`input[name="quantity.${one!.id}"]`).fill('1')
    await form.getByRole('button', { name: 'Save 1 size' }).click()
    await expect(page.getByText('Stock of the Poplin Shirt updated in 1 size.').first()).toBeVisible()
  }
  const last = page.getByRole('switch', { name: 'Show sold-out items last' })
  const publish = async () => {
    const button = page.getByRole('button', { name: 'Publish', exact: true })
    await button.click()
    await expect(toast(page, /published/i).first()).toBeVisible()
    // The message of the publication before may still be there: the button is back once this one is done.
    await expect(button).toBeVisible()
  }
  try {
    await db`update variants set stock = case when id = ${one!.id} then 1 else 0 end where id in ${db(stock.map((size) => size.id))}`
    await change('Damaged or lost')
    await now([...before.slice(1), before[0]!])
    await expect(main(shop).locator('article').last()).toContainText('Sold out')

    await openOffice(page, SCREENS.collections)
    await expect(last).toHaveAttribute('aria-checked', 'true')
    await last.click()
    await publish()
    expect(await shown(shop, '/men/formal-shirts')).toEqual(before)
    await last.click()
    await publish()
    expect((await shown(shop, '/men/formal-shirts')).at(-1)).toBe('The Poplin Shirt')
  } finally {
    for (const size of rest) await db`update variants set stock = ${size.stock} where id = ${size.id}`
    await db`update variants set stock = ${one!.stock - 1} where id = ${one!.id}`
    await change('Received')
  }
  await now(before)
  await shop.close()
})

/** A restored collections document waits as a draft: publishes it. */
async function publishDraft(page: Page) {
  await openOffice(page, SCREENS.collections)
  const publish = page.getByRole('button', { name: 'Publish', exact: true })
  if (await publish.isEnabled()) {
    await publish.click()
    await expect(toast(page, /published/i).first()).toBeVisible()
  }
}

test('a category renamed with its links, and put back from its History', async ({ page, browser }) => {
  const shop = await visitor(browser, page)
  const [row] = await db<{ id: number }[]>`select id from categories where slug = 'linen-shirts'`
  await openOffice(page, `/admin/categories/${row!.id}`)
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Summer linen')
  await save(page, 'Summer linen')
  await expect(toast(page, /Summer linen saved\. Links named “Linen shirts” were also renamed in .*Menus and footer/)).toBeVisible()
  await shop.goto('/men/linen-shirts')
  await expect(main(shop).getByRole('heading', { level: 1, name: 'Summer linen' })).toBeVisible()
  await expect((await shopNav(shop)).getByRole('link', { name: /^Summer linen/ }).first()).toBeVisible()

  await page.reload()
  await expect(page.getByText('from “Linen shirts” to “Summer linen”').first()).toBeVisible()
  await page.getByRole('button', { name: 'Restore name “Linen shirts”' }).first().click()
  await expect(page.getByRole('heading', { level: 1, name: 'Linen shirts' })).toBeVisible()
  await shop.goto('/men/linen-shirts')
  await expect(main(shop).getByRole('heading', { level: 1, name: 'Linen shirts' })).toBeVisible()
  await expect((await shopNav(shop)).getByRole('link', { name: /^Linen shirts/ }).first()).toBeVisible()
  await shop.close()
})

test('the menu arranged in the categories’ order', async ({ page }) => {
  await openOffice(page, '/admin/site/menus')
  const arrange = page.getByRole('button', { name: 'Use the categories’ order' })
  await expect(arrange).toHaveCount(0)
  const links = main(page).getByRole('list').first().getByLabel('Link text')
  const texts = () => links.evaluateAll((fields) => fields.map((field) => (field as HTMLInputElement).value))
  const before = await texts()
  await page.getByRole('button', { name: /^Move Linen shirts up/ }).first().click()
  await arrange.click()
  await expect(arrange).toHaveCount(0)
  expect(await texts()).toEqual(before)
})

test('the Fabrics section and one fabric, taken off the shop and shown again', async ({ page, browser }) => {
  const shop = await visitor(browser, page)
  // Every product in Cotton jersey is a T-shirt: while T-shirts are hidden, so is the fabric, and the list says so.
  await openOffice(page, '/admin/fabrics')
  const jersey = page.getByRole('row').filter({ hasText: 'Cotton jersey' })
  await expect(jersey).toContainText('Hidden')
  await expect(jersey).toContainText('Its products are in T-shirts, which is hidden.')
  await expect(page.getByRole('row').filter({ hasText: 'Chambray' })).toContainText('Visible')
  const [row] = await db<{ id: number }[]>`select id from fabrics where slug = 'chambray'`
  await openOffice(page, `/admin/fabrics/${row!.id}`)
  await confirm(page, 'Hide from the shop', 'Hide Chambray')
  await expect(toast(page, /Chambray hidden/)).toBeVisible()
  expect((await shop.goto('/fabrics/chambray'))?.status()).toBe(404)
  await shop.goto('/fabrics')
  await expect(main(shop).getByRole('heading', { name: 'Chambray' })).toHaveCount(0)
  await confirm(page, 'Show in the shop', 'Show Chambray')
  await expect(toast(page, /Chambray shown in the shop/)).toBeVisible()
  expect((await shop.goto('/fabrics/chambray'))?.status()).toBe(200)

  await openOffice(page, '/admin/site/fabrics')
  await expectNoOverflow(page, 'Fabrics page in the office')
  await page.getByRole('textbox', { name: 'Title' }).fill('Our fabrics')
  await save(page, 'Fabrics page')
  await shop.goto('/fabrics')
  await expect(main(shop).getByRole('heading', { level: 1, name: 'Our fabrics' })).toBeVisible()
  await page.getByRole('switch', { name: 'Show the Fabrics section' }).click()
  await save(page, 'Fabrics page')
  expect((await shop.goto('/fabrics'))?.status()).toBe(404)
  expect((await shop.goto('/fabrics/oxford-cotton'))?.status()).toBe(404)
  await shop.goto('/')
  await expect(shop.locator('a[href^="/fabrics"]')).toHaveCount(0)
  await putBack(browser, { 'fabrics.index': SCREENS['fabrics.index'] })
  expect((await shop.goto('/fabrics'))?.status()).toBe(200)
  await expect(main(shop).getByRole('heading', { level: 1, name: 'Fabrics' })).toBeVisible()
  await shop.close()
})

test('a size chart for another garment: added, used by a product, seen in its size guide, and removed', async ({ page, browser }) => {
  await openOffice(page, '/admin/size-guide')
  await page.getByRole('button', { name: 'Add a size chart' }).click()
  const chart = page.getByRole('region', { name: 'New size chart' })
  await chart.getByLabel('Chart name').fill('Kurta sizes')
  const named = page.getByRole('region', { name: 'Kurta sizes' })
  await named.getByLabel('Measurement 1', { exact: true }).fill('Kurta length')
  await named.getByRole('button', { name: 'Remove length' }).click()
  const lengths = named.getByRole('textbox', { name: /^Kurta length/ })
  for (let row = 0; row < (await lengths.count()); row++) await lengths.nth(row).fill(String(98 + row * 2))
  await expectNoOverflow(page, 'Size guide with an added chart')
  // What is refused is said beside its cell, once, until the cell is corrected.
  await lengths.first().fill('long')
  const refused = named.getByRole('alert')
  await main(page).getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(refused).toHaveCount(1)
  await expect(lengths.first()).toBeFocused()
  await lengths.first().fill('98')
  await expect(refused).toHaveCount(0)
  await save(page, 'Size charts')

  await openOffice(page, '/admin/products/the-denim-shirt/details')
  const form = page.getByRole('form', { name: 'Product details' })
  const system = form.getByLabel('Size system')
  const before = await system.inputValue()
  await system.selectOption({ label: 'Kurta sizes' })
  await form.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(toast(page, /saved/).first()).toBeVisible()
  const shop = await visitor(browser, page)
  await shop.goto('/help/size-guide')
  await expect(main(shop).getByRole('heading', { name: 'Kurta sizes' })).toBeVisible()
  await expect(main(shop).getByText('Kurta length').first()).toBeVisible()

  await openOffice(page, '/admin/products/the-denim-shirt/details')
  await page.getByRole('form', { name: 'Product details' }).getByLabel('Size system').selectOption(before)
  await page.getByRole('form', { name: 'Product details' }).getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(toast(page, /saved/).first()).toBeVisible()
  await putBack(browser, { 'size-charts': SCREENS['size-charts'] })
  await shop.goto('/help/size-guide')
  await expect(main(shop).getByRole('heading', { name: 'Kurta sizes' })).toHaveCount(0)
  await shop.close()
})

test('one sale on two products ticked in the list, seen in the shop, and ended', async ({ page, browser }, testInfo) => {
  // Each project has products of its own: one already sold at this price in the last 30 days is not a reduction a second time.
  const phone = testInfo.project.name === 'phone'
  const names = phone ? ['The Linen Shirt', 'The Cuban Collar Shirt'] : ['The Oxford Shirt', 'The Poplin Shirt']
  await openOffice(page, '/admin/products')
  for (const name of names) await tick(page.getByRole('checkbox', { name: `Choose ${name}` }))
  const bar = page.getByRole('region', { name: 'Change the chosen products' })
  await expect(bar.getByText('2 products chosen')).toBeVisible()
  await expectNoOverflow(page, 'Products with two chosen')
  await bar.getByLabel('Change to make').selectOption({ label: 'Set a sale' })
  await bar.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Set a sale' })).toBeVisible()
  await page.getByLabel('Percentage off').fill('20')
  await expectNoOverflow(page, 'Set a sale')
  await page.getByRole('button', { name: 'Set the sale on 2 products' }).click()
  await expect(page).toHaveURL(/\/admin\/site\/collections\/men\/sale$/)

  const shop = await visitor(browser, page)
  expect(await shown(shop, '/men/sale')).toEqual(expect.arrayContaining(names))
  await shop.goto(`/products/${phone ? 'the-linen-shirt' : 'the-oxford-shirt'}`)
  await expect(main(shop).getByText(phone ? '₹959' : '₹799').first()).toBeVisible()
  for (const name of names) {
    await page.reload()
    await interactive(page.getByRole('button', { name: `End the sale of ${name}` }))
    await page.getByRole('button', { name: `End the sale of ${name}` }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'End the sale' }).click()
    await expect(page.getByRole('button', { name: `End the sale of ${name}` })).toHaveCount(0)
  }
  expect(await shown(shop, '/men/sale')).not.toContain(names[0])
  await shop.close()
})

test('ratings and reviews not shown in the shop, kept in the office, and shown again', async ({ page, browser }) => {
  const shop = await visitor(browser, page)
  await shop.goto('/products/the-oxford-shirt')
  await expect(main(shop).getByRole('heading', { name: 'Reviews' })).toBeVisible()
  await setPolicies(browser, {}, { 'Ratings and reviews': 'Not shown' })
  await shop.goto('/products/the-oxford-shirt')
  await expect(main(shop).getByRole('heading', { level: 1 })).toBeVisible()
  await expect(main(shop).getByRole('heading', { name: 'Reviews' })).toHaveCount(0)
  await expect(shop.getByText(/out of 5/)).toHaveCount(0)
  await shop.goto('/legal/terms')
  await expect(main(shop).getByRole('heading', { name: 'Website content' })).toBeVisible()
  await expect(main(shop).getByRole('heading', { name: 'Customer reviews' })).toHaveCount(0)
  await openOffice(page, '/admin/reviews')
  await expect(page.getByText('Ratings and reviews are not shown in the shop.')).toBeVisible()
  await expect(page.getByRole('link', { name: /The Oxford Shirt/ })).toBeVisible()
  await restorePolicies(browser)
  await shop.goto('/products/the-oxford-shirt')
  await expect(main(shop).getByRole('heading', { name: 'Reviews' })).toBeVisible()
  await shop.goto('/legal/terms')
  await expect(main(shop).getByRole('heading', { name: 'Customer reviews' })).toBeVisible()
  await shop.close()
})

test('prices and stock from a spreadsheet: downloaded, changed, checked and put back', async ({ page, browser }) => {
  const downloaded = async () => {
    await openOffice(page, '/admin/products?q=the-denim-shirt')
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Download these products as a spreadsheet' }).click()])
    expect(download.suggestedFilename()).toMatch(/^products-\d{4}-\d\d-\d\d\.csv$/)
    return (await readFile(await download.path(), 'utf8')).trim().split('\r\n').map((line) => line.split(','))
  }
  const original = await downloaded()
  const at = (name: string) => original[0]!.indexOf(name)
  const price = Number(original[1]![at('Price')])
  const stock = Number(original[1]![at('Stock')])
  const rupees = (amount: number) => `₹${amount.toLocaleString('en-IN')}`
  /** A downloaded file with a price typed for every size, and a stock for the first. */
  const edited = (rows: string[][], typed: { price?: number; stock?: number } = {}, extra: string[] = []) => ({
    name: 'products.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      rows
        .map((cells, row) => cells.map((cell, i) => (row > 0 && i === at('Price') ? String(typed.price ?? cell) : row === 1 && i === at('Stock') ? String(typed.stock ?? cell) : cell)).join(','))
        .concat(extra)
        .join('\r\n'),
    ),
  })
  const upload = async (file: ReturnType<typeof edited>) => {
    await openOffice(page, '/admin/products/spreadsheet')
    const field = page.getByLabel('Spreadsheet (CSV)')
    await interactive(field)
    await field.setInputFiles(file)
    return page.getByRole('region', { name: 'Changes in the file' })
  }

  const changes = await upload(edited(original, { price: price + 100, stock: stock + 3 }, [`${','.repeat(5)}NO-SUCH-SKU,100`]))
  await expect(changes.getByText('1 row to check. Nothing listed here will be changed.')).toBeVisible()
  await expect(changes.getByText('No product has the SKU NO-SUCH-SKU.')).toBeVisible()
  await expect(changes.getByRole('heading', { name: '1 price will change' })).toBeVisible()
  await expect(changes.getByRole('heading', { name: 'Stock of 1 size will change' })).toBeVisible()
  await expectNoOverflow(page, 'Changes in a spreadsheet')
  const shop = await visitor(browser, page)
  await shop.goto('/products/the-denim-shirt')
  await expect(main(shop).getByText(rupees(price), { exact: true }).filter({ visible: true }).first()).toBeVisible()
  await changes.getByRole('button', { name: 'Make 2 changes' }).click()
  await expect(toast(page, '2 changes saved.')).toBeVisible()
  await shop.goto('/products/the-denim-shirt')
  await expect(main(shop).getByText(rupees(price + 100), { exact: true }).filter({ visible: true }).first()).toBeVisible()

  // The first download again: as it was, it undoes nothing; a price typed in it is from a figure the shop no longer has.
  await expect((await upload(edited(original))).getByText('There are no changes in this file.')).toBeVisible()
  const outdated = await upload(edited(original, { price: price + 200 }))
  await expect(outdated.getByText(`Price was ${rupees(price)} when the file was downloaded and is ${rupees(price + 100)} now. Download the file again to change it.`)).toBeVisible()
  await expect(outdated.getByText('There are no other changes in this file.')).toBeVisible()
  await expect(outdated.getByRole('button', { name: /^Make / })).toHaveCount(0)

  await (await upload(edited(await downloaded(), { price, stock }))).getByRole('button', { name: 'Make 2 changes' }).click()
  await expect(toast(page, '2 changes saved.')).toBeVisible()
  await shop.goto('/products/the-denim-shirt')
  await expect(main(shop).getByText(rupees(price), { exact: true }).filter({ visible: true }).first()).toBeVisible()
  await shop.close()
})

test('changes of a spreadsheet whose answer was lost are told of once, stay to be made again, and are made once', async ({ page }) => {
  const [size] = await db<{ id: number; sku: string; stock: number }[]>`select v.id, v.sku, v.stock from variants v join products p on p.id = v.product_id where p.slug = 'the-denim-shirt' order by v.id limit 1`
  const { id, sku, stock } = size!
  const now = async () => (await db<{ stock: number }[]>`select stock from variants where id = ${id}`)[0]!.stock
  await openOffice(page, '/admin/products/spreadsheet')
  const field = page.getByLabel('Spreadsheet (CSV)')
  await interactive(field)
  // A file made by hand holds only the columns it changes.
  await field.setInputFiles({ name: 'stock.csv', mimeType: 'text/csv', buffer: Buffer.from(`SKU,Stock\r\n${sku},${stock + 3}`) })
  const changes = page.getByRole('region', { name: 'Changes in the file' })
  const make = changes.getByRole('button', { name: 'Make 1 change' })
  await expect(make).toBeVisible()

  // The changes arrive and are made; the connection drops before the answer comes back.
  await page.route('**/admin/products/spreadsheet', async (route) => {
    await route.fetch()
    await route.abort('connectionreset')
  })
  await make.click()
  await expect(main(page).getByRole('alert')).toHaveText(['The connection was lost before your changes were confirmed. Please check your connection and try again.'])
  await expect(main(page).getByText(/could not be read/)).toHaveCount(0)
  await expect(field).not.toHaveAttribute('aria-invalid', 'true')
  await expect(changes.getByRole('heading', { name: 'Stock of 1 size will change' })).toBeVisible()
  await expect.poll(now).toBe(stock + 3)

  await page.unroute('**/admin/products/spreadsheet')
  await make.click()
  await expect(toast(page, '1 change saved.')).toBeVisible()
  await expect(changes).toHaveCount(0)
  await expect(main(page).getByRole('alert')).toHaveCount(0)
  expect(await now()).toBe(stock + 3)
  await db`update variants set stock = ${stock} where id = ${id}`
})
