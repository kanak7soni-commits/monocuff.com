import { expect, test, type Browser, type Page } from '@playwright/test'
import { db, main, openOffice, toast } from './office'

/*
 * Two members of staff at one screen (the owner here, the manager beside them): what one has saved
 * is never written over unseen by the other, a form nobody has typed in follows it, and a count that
 * an order has overtaken can be made again without reloading the page.
 */

test.beforeEach(() => test.skip(test.info().project.name !== 'desktop', 'The same forms on a phone: once is enough'))
test.afterAll(async () => {
  await db.end()
})

const SLUG = 'the-denim-shirt'

/** The manager's own browser, at a screen. */
async function managerAt(browser: Browser, path: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage()
  await openOffice(page, path, 'manager')
  return page
}

const refusal = (page: Page) => main(page).getByRole('alert').filter({ hasText: 'Your changes were not saved.' })

test('a price typed while someone else changes it is refused, and the latest is one press away', async ({ page, browser }) => {
  const [before] = await db<{ id: number; price: number; compare_at_price: number | null }[]>`select id, price, compare_at_price from products where slug = ${SLUG}`
  expect(before!.compare_at_price).toBeNull()
  const regular = new Intl.NumberFormat('en-IN').format(before!.price / 100)
  await openOffice(page, `/admin/products/${SLUG}`)
  const manager = await managerAt(browser, `/admin/products/${SLUG}`)
  const price = (at: Page) => main(at).getByRole('form', { name: 'Price' }).getByLabel('Price', { exact: true })
  const save = (at: Page) => main(at).getByRole('button', { name: 'Save price' }).click()
  try {
    await price(page).fill('1,777')
    await price(manager).fill('1,555')
    await save(manager)
    await expect(toast(manager, /is now ₹1,555/)).toBeVisible()

    await save(page)
    await expect(refusal(page)).toContainText(/Arjun .+ saved this at .+ Open the latest version to see their changes\./)
    await expect(price(page)).toHaveValue('1,777')
    expect((await db`select price from products where slug = ${SLUG}`)[0]!.price).toBe(1_555_00)
    await refusal(page).getByRole('button', { name: 'Open latest version' }).click()
    await expect(price(page)).toHaveValue('1,555')

    // Nothing typed: the field follows the next change as soon as the page is read again.
    await page.waitForLoadState('networkidle')
    await price(manager).fill('1,666')
    await save(manager)
    await expect(toast(manager, /is now ₹1,666/)).toBeVisible()
    await main(page).getByRole('button', { name: 'Move size S later' }).click()
    await expect(price(page)).toHaveValue('1,666')
    await main(page).getByRole('button', { name: 'Move size S earlier' }).click()
    await expect(toast(page, /Size S moved to position 1/).last()).toBeVisible()
  } finally {
    await price(page).fill(regular)
    await save(page)
    await expect(toast(page, new RegExp(`is now ₹${regular}\\.`)).last()).toBeVisible()
    await manager.context().close()
  }
})

test('what a category gives its new products follows someone else’s save, and is not written over it', async ({ page, browser }) => {
  const [category] = await db<{ id: number }[]>`select id from categories where slug = 'chambray-shirts' or slug = 'denim-shirts' order by id limit 1`
  const path = `/admin/categories/${category!.id}`
  await openOffice(page, path)
  const manager = await managerAt(browser, path)
  const hsn = (at: Page) => main(at).getByLabel('HSN code')
  const care = (at: Page) => main(at).getByLabel('Care note')
  const save = (at: Page) => main(at).getByRole('button', { name: 'Save changes' }).click()
  const stored = await hsn(page).inputValue()
  try {
    await care(page).fill('Wash with like colours.')
    await hsn(manager).fill('62059000')
    await save(manager)
    await expect(toast(manager, /saved\.$/)).toBeVisible()
    await save(page)
    await expect(refusal(page)).toContainText(/Arjun .+ saved this at/)
    await refusal(page).getByRole('button', { name: 'Open latest version' }).click()
    await expect(hsn(page)).toHaveValue('62059000')
    await expect(care(page)).toHaveValue('')
  } finally {
    await page.waitForLoadState('networkidle')
    await hsn(page).fill(stored)
    await save(page)
    await expect(toast(page, /saved\.$/).last()).toBeVisible()
    await manager.context().close()
  }
})

test('a count an order has overtaken is refused with the stock now, and is taken when counted again', async ({ page }) => {
  const [size] = await db<{ id: number; stock: number }[]>`
    select v.id, v.stock from variants v join products p on p.id = v.product_id where p.slug = ${SLUG} and v.size = 'M' order by v.colour_id limit 1`
  const at = async (stock: number) => void (await db`update variants set stock = ${stock} where id = ${size!.id}`)
  try {
    await at(8)
    // The stock of the whole product.
    await openOffice(page, `/admin/products/${SLUG}/stock`)
    const form = main(page).getByRole('form', { name: 'Update stock' })
    await form.getByLabel('Reason').selectOption({ label: 'Stock count' })
    const box = form.locator(`input[name="quantity.${size!.id}"]`)
    await box.fill('8')
    await at(7)
    await form.getByRole('button', { name: 'Save 1 size' }).click()
    await expect(form.getByText('The stock is now 7. Enter the new quantity counted.')).toBeVisible()
    await box.fill('6')
    await form.getByRole('button', { name: 'Save 1 size' }).click()
    await expect(toast(page, /updated in 1 size\./)).toBeVisible()

    // One size, from its history.
    await openOffice(page, `/admin/stock/${size!.id}`)
    const one = main(page).getByRole('form', { name: /^Adjust the stock of/ })
    await one.getByLabel('Reason').selectOption({ label: 'Stock count' })
    await one.getByLabel('Quantity on the shelf').fill('6')
    await at(5)
    await one.getByRole('button', { name: /^Save adjustment/ }).click()
    await expect(one.getByText('The stock is now 5. Enter the new quantity counted.')).toBeVisible()
    await one.getByLabel('Quantity on the shelf').fill('4')
    await one.getByRole('button', { name: /^Save adjustment/ }).click()
    await expect(toast(page, /now has 4 in stock\./)).toBeVisible()
  } finally {
    await at(size!.stock)
    await db`delete from stock_movements where variant_id = ${size!.id} and reason = 'correction' and created_at > now() - interval '10 minutes'`
  }
})
