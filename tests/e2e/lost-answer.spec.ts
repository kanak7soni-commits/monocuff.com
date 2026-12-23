import { expect, test, type Page } from './base'
import { deliveredOrder, newCustomer } from './customers'
import { db, main, openOffice, toast } from './office'

/*
 * The connection fails as a form of the office is on its way back: the change has been made, and the
 * person has not been told. The form says that the answer was lost, the same button brings it, and
 * nothing is paid, received or placed twice.
 */

test.beforeEach(() => test.skip(test.info().project.name !== 'desktop', 'The same forms on a phone: once is enough'))
test.afterAll(async () => {
  await db.end()
})

const LOST = 'The connection was lost before your changes were confirmed. Please check your connection and try again.'

/** The next form sent from this page arrives, and its answer never comes back. */
async function loseNextAnswer(page: Page) {
  let lost = false
  await page.route('**/admin/**', async (route) => {
    const request = route.request()
    if (lost || request.method() !== 'POST' || !request.headers()['next-action']) return route.fallback()
    lost = true
    await route.fetch()
    await route.abort('connectionreset')
  })
}

const refundsOf = (number: string) => db<{ amount: number }[]>`select r.amount from refunds r join orders o on o.id = r.order_id where o.number = ${number}`

test('a refund whose answer was lost is paid once, also when the dialog was closed in between', async ({ page }) => {
  const { number } = await deliveredOrder(await newCustomer({ guest: true }), [{ slug: 'the-poplin-shirt', colour: 'White', size: 'M' }])
  await openOffice(page, `/admin/orders/${number}`)
  const dialog = page.getByRole('dialog')
  const fill = async () => {
    await main(page).getByRole('button', { name: 'Issue refund' }).first().click()
    await dialog.getByLabel('Amount', { exact: true }).fill('250')
  }
  const refund = dialog.getByRole('button', { name: /^Refund order/ })
  await fill()
  await loseNextAnswer(page)
  await refund.click()
  await expect(dialog.getByText(LOST)).toBeVisible()
  await expect.poll(async () => (await refundsOf(number)).length).toBe(1)
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  await fill()
  await refund.click()
  await expect(toast(page, `₹250 refunded on order ${number}.`)).toBeVisible()
  await expect(dialog).toBeHidden()
  expect(await refundsOf(number)).toEqual([{ amount: 250_00 }])
})

test('pieces received are added once', async ({ page }) => {
  const [size] = await db<{ id: number; stock: number }[]>`select v.id, v.stock from variants v join products p on p.id = v.product_id where p.slug = 'the-oxford-shirt' and v.size = 'L' order by v.id limit 1`
  const { id, stock } = size!
  const now = async () => (await db<{ stock: number }[]>`select stock from variants where id = ${id}`)[0]!.stock
  await openOffice(page, `/admin/stock/${id}`)
  const quantity = main(page).getByLabel('Quantity received')
  await quantity.fill('20')
  await loseNextAnswer(page)
  const save = main(page).getByRole('button', { name: /^Save adjustment/ })
  await save.click()
  await expect(main(page).getByText(LOST)).toBeVisible()
  await expect.poll(now).toBe(stock + 20)
  await save.click()
  await expect(toast(page, /stock/i).last()).toBeVisible()
  expect(await now()).toBe(stock + 20)

  // The next delivery of the same number is another one.
  await quantity.fill('20')
  await save.click()
  await expect.poll(now).toBe(stock + 40)
})

test('an order corrected after its answer was lost says that it has been placed as it was, and leads to it', async ({ page }) => {
  await openOffice(page, '/admin/orders/new')
  const form = main(page)
  await form.getByRole('button', { name: 'Add item' }).click()
  const items = page.getByRole('dialog', { name: 'Add items' })
  await items.getByLabel('Search items').fill('Oxford Shirt White')
  await items.getByRole('list', { name: 'Sizes of the Oxford Shirt, White' }).getByRole('button', { name: /in stock$/ }).first().click()
  await items.getByRole('button', { name: 'Continue with 1 item' }).click()
  await expect(items).toBeHidden()
  const mobile = `98117 ${String(Date.now()).slice(-5)}`
  await form.getByLabel('Mobile number').fill(mobile)
  await expect(form.getByText('New customer.')).toBeVisible()
  await form.getByLabel('Full name').fill('Kavya Menon')
  await form.getByLabel('PIN code').fill('560001')
  await expect(form.getByRole('radio', { name: 'Standard delivery' })).toBeChecked()
  await form.getByLabel('Flat, house no., building').fill('22 Lavelle Road')
  await form.getByLabel('Street, area, locality').fill('Ashok Nagar')
  await loseNextAnswer(page)
  await form.getByRole('button', { name: 'Place order' }).click()
  await expect(form.getByText(LOST)).toBeVisible()
  const placed = () => db<{ number: string }[]>`select number from orders where mobile = ${`+91${mobile.replace(' ', '')}`}`
  await expect.poll(async () => (await placed()).length).toBe(1)
  const [{ number } = { number: '' }] = await placed()

  await form.getByLabel('Flat, house no., building').fill('24 Lavelle Road')
  await form.getByRole('button', { name: 'Place order' }).click()
  await expect(form.getByText(`Order ${number} had already been placed, without the changes made since. Open the order to make them there.`)).toBeVisible()
  await form.getByRole('link', { name: `Open order ${number}` }).click()
  await expect(page.getByRole('heading', { level: 1, name: new RegExp(number) })).toBeVisible()
  await expect(main(page).getByText('22 Lavelle Road').first()).toBeVisible()
  expect(await placed()).toHaveLength(1)
})

test('a second refund from a page opened before a colleague’s is refused, with who gave the first', async ({ page, browser }) => {
  const { number } = await deliveredOrder(await newCustomer({ guest: true }), [{ slug: 'the-poplin-shirt', colour: 'White', size: 'M' }])
  const colleague = await (await browser.newContext()).newPage()
  await openOffice(page, `/admin/orders/${number}`)
  await openOffice(colleague, `/admin/orders/${number}`, 'manager')
  for (const at of [colleague, page]) {
    await main(at).getByRole('button', { name: 'Issue refund' }).first().click()
    await at.getByRole('dialog').getByLabel('Amount', { exact: true }).fill('200')
  }
  const refund = (at: Page) => at.getByRole('dialog').getByRole('button', { name: /^Refund order/ })
  await refund(colleague).click()
  await expect(toast(colleague, `₹200 refunded on order ${number}.`)).toBeVisible()
  await refund(page).click()
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText(/Arjun .+ changed this order .+ Open the latest version to see their changes\./)
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Open latest version' })).toBeVisible()
  expect(await refundsOf(number)).toEqual([{ amount: 200_00 }])
  await colleague.context().close()
})
