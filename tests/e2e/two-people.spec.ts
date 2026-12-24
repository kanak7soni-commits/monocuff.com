import { expect, test, type Browser, type Page } from './base'
import { deliveredOrder, inStock, newCustomer } from './customers'
import { db, main, openOffice, toast } from './office'

/*
 * Two members of staff at one screen (the owner here, the manager beside them): what one has saved
 * is never written over unseen by the other, a form nobody has typed in follows it, a count that an
 * order has overtaken can be made again without reloading the page, and an order being taken by
 * telephone outlasts a sign-out and an offer that ends.
 */

test.beforeEach(() => test.skip(test.info().project.name !== 'desktop', 'The same forms on a phone: once is enough'))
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

test('a count typed before a colleague received pieces is refused, although the list has been read again since', async ({ page }) => {
  const sizes = await db<{ id: number; size: string; stock: number }[]>`
    select v.id, v.size, v.stock from variants v join products p on p.id = v.product_id where p.slug = ${SLUG} and v.size in ('S', 'M') order by v.colour_id, v.size desc limit 2`
  const [small, medium] = sizes
  try {
    for (const { id } of sizes) await db`update variants set stock = 7 where id = ${id}`
    await openOffice(page, `/admin/stock?q=denim+shirt`)
    const form = (id: number) => main(page).locator('details').filter({ has: page.locator(`input[name="variantId"][value="${id}"]`) })
    const open = async (id: number) => {
      if (!(await form(id).evaluate((details: HTMLDetailsElement) => details.open))) await form(id).locator('summary').click()
    }
    await open(small!.id)
    await form(small!.id).getByLabel('Reason').selectOption({ label: 'Stock count' })
    await form(small!.id).getByLabel('Quantity on the shelf').fill('8')
    // A colleague receives six, and the next size of the list is saved, which reads the list again.
    await db`update variants set stock = 13 where id = ${small!.id}`
    await page.keyboard.press('Escape')
    await open(medium!.id)
    await form(medium!.id).getByLabel('Quantity received').fill('2')
    await form(medium!.id).getByRole('button', { name: /^Save adjustment/ }).click()
    await expect(toast(page, /now has 9 in stock\./)).toBeVisible()

    await open(small!.id)
    await expect(form(small!.id).getByLabel('Quantity on the shelf')).toHaveValue('8')
    await form(small!.id).getByRole('button', { name: /^Save adjustment/ }).click()
    await expect(form(small!.id).getByText('The stock is now 13. Enter the new quantity counted.')).toBeVisible()
    // Told of it, a count made again is taken.
    await form(small!.id).getByLabel('Quantity on the shelf').fill('14')
    await form(small!.id).getByRole('button', { name: /^Save adjustment/ }).click()
    await expect(toast(page, /now has 14 in stock\./)).toBeVisible()
  } finally {
    for (const { id, stock } of sizes) {
      await db`update variants set stock = ${stock} where id = ${id}`
      await db`delete from stock_movements where variant_id = ${id} and reason in ('correction', 'received') and created_at > now() - interval '10 minutes'`
    }
  }
})

test('an order is not packed from a page opened before its item was changed', async ({ page, browser }) => {
  const { id, number } = await deliveredOrder(await newCustomer({ guest: true }), [{ slug: 'the-poplin-shirt', colour: 'White', size: 'M' }], { inCash: true })
  // As it stood the day after it was placed.
  await db`delete from shipments where order_id = ${id}`
  await db`update payments set status = 'pending' where order_id = ${id}`
  await db`update orders set status = 'confirmed', payment_status = 'pending' where id = ${id}`
  await openOffice(page, `/admin/orders/${number}`)
  await inStock('the-poplin-shirt', 'White', 'L')
  const [large] = await db<{ id: number }[]>`select v.id from variants v join products p on p.id = v.product_id join product_colours c on c.id = v.colour_id where p.slug = 'the-poplin-shirt' and c.name = 'White' and v.size = 'L'`
  const manager = await managerAt(browser, `/admin/orders/${number}`)
  const dialog = manager.getByRole('dialog')
  const pack = main(page).getByRole('button', { name: 'Mark as packed' })
  const status = async () => (await db<{ status: string }[]>`select status from orders where id = ${id}`)[0]!.status
  try {
    await main(manager).getByRole('button', { name: /^Change size/ }).click()
    await dialog.getByLabel('New size').selectOption(String(large!.id))
    await dialog.getByRole('button', { name: 'Change size' }).click()
    await expect(dialog).toBeHidden()

    await pack.click()
    await expect(main(page).getByText(/^Arjun .+ changed this order .+ Open the latest version to see their changes\.$/)).toBeVisible()
    expect(await status()).toBe('confirmed')
    await main(page).getByRole('button', { name: 'Open latest version' }).click()
    await expect(main(page).getByText(/size L\b/i).first()).toBeVisible()
    await page.waitForLoadState('networkidle')
    await pack.click()
    await expect.poll(status).toBe('packed')
  } finally {
    await manager.context().close()
  }
})

test('an order typed in while its taker is signed out and an offer ends is placed all the same, at the total shown', async ({ page, browser }) => {
  const [offer] = await db<{ id: number }[]>`select id from discounts where kind = 'offer' and active order by id limit 1`
  const owner = await (await browser.newContext()).newPage()
  await openOffice(owner, `/admin/discounts/${offer!.id}`)
  await openOffice(page, '/admin/orders/new', 'manager')
  const form = main(page)
  const total = form.getByRole('region', { name: 'Order summary' }).getByText(/^₹/).last()
  try {
    await form.getByRole('button', { name: 'Add item' }).click()
    const items = page.getByRole('dialog', { name: 'Add items' })
    await items.getByLabel('Search items').fill('Oxford Shirt White')
    const sizes = items.getByRole('list', { name: 'Sizes of the Oxford Shirt, White' }).getByRole('button', { name: /in stock$/ })
    await sizes.nth(0).click()
    await sizes.nth(1).click()
    await items.getByRole('button', { name: 'Continue with 2 items' }).click()
    await expect(items).toBeHidden()
    await form.getByLabel('Mobile number').fill(`98118 ${String(Date.now()).slice(-5)}`)
    await expect(form.getByText('New customer.')).toBeVisible()
    await form.getByLabel('Full name').fill('Kavya Menon')
    await form.getByLabel('PIN code').fill('560001')
    await expect(form.getByRole('radio', { name: 'Standard delivery' })).toBeChecked()
    await form.getByLabel('Flat, house no., building').fill('22 Lavelle Road')
    await form.getByLabel('Street, area, locality').fill('Ashok Nagar')
    const withOffer = await total.innerText()

    // Signed out elsewhere: the form says so and keeps every word. Signed in again in another tab, it goes on.
    await db`delete from staff_sessions where staff_id = (select id from staff where email = 'arjun@stitchford.com')`
    const place = form.getByRole('button', { name: 'Place order' })
    await place.click()
    await expect(form.getByRole('alert').filter({ hasText: 'You have been signed out. Please sign in again.' })).toBeVisible()
    await expect(page).toHaveURL(/\/admin\/orders\/new$/)
    await expect(form.getByLabel('Street, area, locality')).toHaveValue('Ashok Nagar')
    const tab = await page.context().newPage()
    await openOffice(tab, '/admin', 'manager')
    await tab.close()

    // The offer ends: the first press shows what the order comes to now, the second places it.
    await main(owner).getByRole('button', { name: 'Pause' }).click()
    await expect(main(owner).getByRole('button', { name: 'Resume' })).toBeVisible()
    await place.click()
    const refused = form.getByRole('alert').filter({ hasText: 'A price or offer has changed. The total is now' })
    await expect(refused).toBeVisible()
    await expect(total).not.toHaveText(withOffer)
    await expect(refused).toContainText(`The total is now ${await total.innerText()}.`)
    await place.click()
    await expect(page).toHaveURL(/\/admin\/orders\/SF-\d+$/)
    await expect(page.getByRole('heading', { level: 1, name: /SF-\d+/ })).toBeVisible()
  } finally {
    await openOffice(owner, `/admin/discounts/${offer!.id}`)
    const resume = main(owner).getByRole('button', { name: 'Resume' })
    if (await resume.isVisible()) await resume.click()
    await expect(main(owner).getByRole('button', { name: 'Pause' })).toBeVisible()
    await owner.context().close()
  }
})
