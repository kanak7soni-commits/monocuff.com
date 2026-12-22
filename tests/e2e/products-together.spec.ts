import { expect, test, tick, type Browser, type Page } from './base'
import { db, main, openOffice, toast } from './office'
import { closeDb, expectNoOverflow, expectProfessionalCopy } from './helpers'

/*
 * One change to several products ticked in Catalogue, Products, at 1440 px (desktop) and 390 px
 * (phone): their prices raised and lowered together, a badge, how they are returned, a collection
 * picked by hand they are added to, and New in, left with its badge from the list and from the
 * collection's own screen. Each is asked first, seen in the shop, and put back through the office.
 */

test.setTimeout(120_000)

test.beforeEach(async () => {
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
})

test.afterAll(async () => {
  await db.end()
  await closeDb()
})

const visitor = (browser: Browser, page: Page) => browser.newPage({ viewport: page.viewportSize() ?? undefined })

/** Ticks the products in the list and chooses a change for them; those with a page of their own open it, the others ask in a dialog. */
async function choose(page: Page, names: readonly string[], change: string, list = '/admin/products') {
  await openOffice(page, list)
  for (const name of names) await tick(page.getByRole('checkbox', { name: `Choose ${name}` }))
  const bar = page.getByRole('region', { name: 'Change the chosen products' })
  await bar.getByLabel('Change to make').selectOption({ label: change })
  await bar.getByRole('button', { name: 'Continue' }).click()
}

const dialog = (page: Page) => page.getByRole('dialog')
/** A product's card, by the name of the product. */
const card = (shop: Page, name: string) => main(shop).locator('article').filter({ hasText: name }).first()

test('two prices raised together by an amount, each checked before it is saved, and lowered again', async ({ page, browser }) => {
  // The Chambray Shirt is on sale at ₹899: its regular price changes, its sale price and "was" price do not.
  const names = ['The Denim Shirt', 'The Chambray Shirt']
  const shop = await visitor(browser, page)
  const change = async (direction: 'Raise the prices' | 'Lower the prices', becomes: Record<string, string>) => {
    await choose(page, names, 'Change price')
    await expect(page.getByRole('heading', { level: 1, name: 'Change price' })).toBeVisible()
    await tick(page.getByRole('radio', { name: direction }))
    await tick(page.getByRole('radio', { name: /^An amount/ }))
    await page.getByRole('textbox', { name: 'Amount' }).fill('100')
    for (const [name, price] of Object.entries(becomes)) await expect(page.getByRole('row').filter({ hasText: name })).toContainText(price)
    await expect(page.getByRole('row').filter({ hasText: 'The Chambray Shirt' })).toContainText('Its sale price stays ₹899, was ₹1,049. The new price applies once the sale ends.')
    await expectNoOverflow(page, 'Change price')
    await page.getByRole('button', { name: 'Change the price of 2 products' }).click()
    await expect(page).toHaveURL(/\/admin\/products$/)
    await expect(toast(page, '2 products given a new price.').first()).toBeVisible()
  }
  await change('Raise the prices', { 'The Denim Shirt': '₹1,249', 'The Chambray Shirt': '₹1,149' })
  await shop.goto('/products/the-denim-shirt')
  await expect(main(shop).getByText('₹1,249').first()).toBeVisible()
  await shop.goto('/men/sale')
  await expect(card(shop, 'The Chambray Shirt')).toContainText('₹899')
  await expect(card(shop, 'The Chambray Shirt')).toContainText('₹1,049')
  await expectProfessionalCopy(shop)

  await change('Lower the prices', { 'The Denim Shirt': '₹1,149', 'The Chambray Shirt': '₹1,049' })
  await shop.goto('/products/the-denim-shirt')
  await expect(main(shop).getByText('₹1,149').first()).toBeVisible()
  await expect(main(shop).getByText('₹1,249')).toHaveCount(0)
  await openOffice(page, '/admin/products/the-denim-shirt')
  await expect(page.getByText('₹1,249 to ₹1,149').first()).toBeVisible()
  await shop.close()
})

test('a price that would end below a running sale is refused by name, before and without saving', async ({ page }) => {
  await choose(page, ['The Chambray Shirt'], 'Change price')
  await tick(page.getByRole('radio', { name: 'Lower the prices' }))
  await page.getByRole('textbox', { name: 'Percentage' }).fill('20')
  await expect(page.getByRole('row').filter({ hasText: 'The Chambray Shirt' })).toContainText('Not changed. It is on sale at ₹899, and its price must stay higher than that.')
  await expect(page.getByRole('button', { name: 'Change price' })).toBeDisabled()
})

test('a badge and the returns of two products, seen on their cards and pages, and put back', async ({ page, browser }) => {
  const cards = [
    ['The Poplin Shirt', '/men/formal-shirts'],
    ['The Denim Shirt', '/men/denim-shirts'],
  ] as const
  const names = cards.map(([name]) => name)
  const shop = await visitor(browser, page)
  await choose(page, names, 'Set a badge')
  await expect(dialog(page)).toContainText('Set a badge for 2 products?')
  await dialog(page).getByRole('combobox', { name: 'Badge' }).fill('Festive edit')
  await expectNoOverflow(page, 'Set a badge')
  await dialog(page).getByRole('button', { name: 'Save badge' }).click()
  await expect(toast(page, '2 products given the badge “Festive edit”.')).toBeVisible()
  for (const [name, path] of cards) {
    await shop.goto(path)
    await expect(card(shop, name)).toContainText('Festive edit')
  }

  await choose(page, names, 'Change returns')
  await dialog(page).getByLabel('Returns').selectOption({ label: 'Exchange only' })
  await dialog(page).getByRole('button', { name: 'Change returns' }).click()
  await expect(toast(page, '2 products now for exchange only.')).toBeVisible()
  await shop.goto('/products/the-poplin-shirt')
  await expect(main(shop).getByText(/^This item can be exchanged for another size, but not returned for a refund/).first()).toBeAttached()

  await choose(page, names, 'Change returns')
  await dialog(page).getByLabel('Returns').selectOption({ label: 'Standard returns policy' })
  await dialog(page).getByRole('button', { name: 'Change returns' }).click()
  await expect(toast(page, '2 products now under the standard returns policy.')).toBeVisible()
  await choose(page, names, 'Set a badge')
  // Products that share a badge start with it: cleared, it is removed from both.
  await expect(dialog(page).getByRole('combobox', { name: 'Badge' })).toHaveValue('Festive edit')
  await dialog(page).getByRole('combobox', { name: 'Badge' }).fill('')
  await dialog(page).getByRole('button', { name: 'Save badge' }).click()
  await expect(toast(page, '2 products now without a badge.')).toBeVisible()
  for (const [name, path] of cards) {
    await shop.goto(path)
    await expect(card(shop, name)).toBeVisible()
    await expect(main(shop).getByText('Festive edit')).toHaveCount(0)
  }
  await shop.goto('/products/the-poplin-shirt')
  await expect(main(shop).getByRole('heading', { level: 1 })).toBeVisible()
  await expect(main(shop).getByText(/^This item can be exchanged/)).toHaveCount(0)
  await openOffice(page, '/admin/products/the-poplin-shirt')
  await expect(page.getByText('Badge “Festive edit” removed').first()).toBeVisible()
  await shop.close()
})

test('two products added to a collection picked by hand from the list, the second time said to be in it', async ({ page, browser }, testInfo) => {
  const slug = `festive-${testInfo.project.name}`
  const names = ['The Poplin Shirt', 'The Oxford Shirt']
  await openOffice(page, '/admin/categories/new-collection')
  await page.getByRole('textbox', { name: 'Name' }).fill('The Festive Edit')
  await page.getByRole('textbox', { name: 'Web address' }).fill(slug)
  await page.getByRole('button', { name: 'Add collection' }).click()
  await expect(toast(page, /The Festive Edit added/)).toBeVisible()

  // Hidden until the owner shows it, and marked so in the list.
  await choose(page, names, 'Add to a collection')
  await dialog(page).getByLabel('Collection').selectOption({ label: 'The Festive Edit (hidden)' })
  await dialog(page).getByRole('button', { name: 'Add to the collection' }).click()
  await expect(toast(page, '2 products added to The Festive Edit.')).toBeVisible()
  await choose(page, [...names, 'The Denim Shirt'], 'Add to a collection')
  await dialog(page).getByLabel('Collection').selectOption({ label: 'The Festive Edit (hidden)' })
  await dialog(page).getByRole('button', { name: 'Add to the collection' }).click()
  await expect(toast(page, '1 product added to The Festive Edit. 2 were in it already.')).toBeVisible()

  await openOffice(page, `/admin/site/collections/men/${slug}`)
  const list = page.getByRole('group', { name: 'Products in The Festive Edit' }).first()
  for (const name of [...names, 'The Denim Shirt']) await expect(list.getByText(name).first()).toBeVisible()
  await page.getByRole('button', { name: 'Remove collection' }).click()
  await dialog(page).getByRole('button', { name: 'Remove The Festive Edit' }).click()
  await expect(page).toHaveURL(/\/admin\/categories$/)
  const shop = await visitor(browser, page)
  expect((await shop.goto(`/men/${slug}`))?.status()).toBe(404)
  await shop.close()
})

test('New in: the filter, a product removed with its badge from the collection’s screen, and both put back from the list', async ({ page, browser }) => {
  const name = 'The Striped Cuban Shirt'
  const shop = await visitor(browser, page)
  await openOffice(page, '/admin/site/collections/men/new-in')
  // Read aloud with the product's name after a colon, which the browser sets apart with a space.
  await page.getByRole('button', { name: new RegExp(`^Remove from New in ?: ${name}$`) }).click()
  await expect(dialog(page).getByRole('checkbox', { name: 'Also remove the badge “New season”' })).toBeChecked()
  await expectNoOverflow(page, 'Remove from New in')
  await dialog(page).getByRole('button', { name: 'Remove from New in' }).click()
  await expect(toast(page, `${name} removed from New in. Its badge “New season” has also been removed.`)).toBeVisible()
  await shop.goto('/men/new-in')
  await expect(card(shop, 'The Linen Shirt')).toBeVisible()
  await expect(card(shop, name)).toHaveCount(0)
  await shop.goto('/men/cuban-collar-shirts')
  await expect(card(shop, name)).toBeVisible()
  await expect(card(shop, name)).not.toContainText('New season')

  await openOffice(page, '/admin/products?new-in=in')
  await expect(page.getByLabel('New in')).toHaveValue('in')
  await expect(page.getByRole('link', { name: 'The Linen Shirt', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name, exact: true })).toHaveCount(0)
  await choose(page, [name], 'Add to New in', '/admin/products?new-in=out')
  await dialog(page).getByRole('button', { name: 'Add to New in' }).click()
  await expect(toast(page, `${name} added to New in.`)).toBeVisible()
  await choose(page, [name], 'Set a badge')
  await dialog(page).getByRole('combobox', { name: 'Badge' }).fill('New season')
  await dialog(page).getByRole('button', { name: 'Save badge' }).click()
  await expect(toast(page, `${name} now has the badge “New season”.`)).toBeVisible()
  await shop.goto('/men/new-in')
  await expect(card(shop, name)).toContainText('New season')
  await shop.close()
})
