import { expect, test, type Page } from './base'
import { inStock } from './customers'
import { db, main, openOffice, toast } from './office'

/*
 * New order (/admin/orders/new) after the connection was lost: the order was placed, and its answer never came.
 * Staff who go on with the next customer place that one's order as another; those who open the first find an
 * empty form afterwards; and no order is placed twice, however often its button is pressed.
 */

test.beforeEach(async () => {
  test.skip(test.info().project.name !== 'desktop', 'The same form on a phone: once is enough')
  await inStock('the-oxford-shirt', 'White', 'M', 10)
})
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

let last = Number(String(Date.now()).slice(-5))
/** A customer nobody has seen yet. */
function caller(name: string, house: string) {
  const digits = `98119${String(++last % 100_000).padStart(5, '0')}`
  return { name, house, typed: `${digits.slice(0, 5)} ${digits.slice(5)}`, mobile: `+91${digits}` }
}
type Caller = ReturnType<typeof caller>

const ordersOf = ({ mobile }: Caller) => db<{ number: string; name: string; line1: string }[]>`select number, shipping_address->>'fullName' as name, shipping_address->>'line1' as line1 from orders where mobile = ${mobile} order by created_at`

async function fillIn(page: Page, who: Caller) {
  const form = main(page)
  await form.getByLabel('Mobile number').fill(who.typed)
  await expect(form.getByText('New customer.')).toBeVisible()
  await form.getByLabel('Full name').fill(who.name)
  await form.getByLabel('PIN code').fill('560001')
  await expect(form.getByRole('radio', { name: 'Standard delivery' })).toBeChecked()
  await form.getByLabel('Flat, house no., building').fill(who.house)
  await form.getByLabel('Street, area, locality').fill('Ashok Nagar')
}

/** Opens New order, fills it in for a caller, and loses the answer to it: the order has been placed. */
async function placedUntold(page: Page, who: Caller): Promise<string> {
  await openOffice(page, '/admin/orders/new')
  const form = main(page)
  await form.getByRole('button', { name: 'Add item' }).click()
  const items = page.getByRole('dialog', { name: 'Add items' })
  await items.getByLabel('Search items').fill('Oxford Shirt White')
  await items.getByRole('list', { name: 'Sizes of the Oxford Shirt, White' }).getByRole('button', { name: /^M\b.* in stock$/ }).first().click()
  await items.getByRole('button', { name: 'Continue with 1 item' }).click()
  await expect(items).toBeHidden()
  await fillIn(page, who)
  await loseNextAnswer(page)
  await form.getByRole('button', { name: 'Place order' }).click()
  await expect(form.getByText(LOST)).toBeVisible()
  await expect.poll(async () => (await ordersOf(who)).length).toBe(1)
  return (await ordersOf(who))[0]!.number
}

const hadBeenPlaced = (number: string) => `Order ${number} had already been placed, without the changes made since. Open the order to make them there, or place this as another order.`

test('the next customer’s order is placed as another one, once, also when its own answer is lost', async ({ page }) => {
  const [deepa, arvind] = [caller('Deepa Iyer', '22 Lavelle Road'), caller('Arvind Rao', '7 Residency Road')]
  const first = await placedUntold(page, deepa)
  const form = main(page)
  await fillIn(page, arvind)
  await form.getByRole('button', { name: 'Place order' }).click()
  await expect(form.getByText(hadBeenPlaced(first))).toBeVisible()
  await expect(form.getByRole('link', { name: `Open order ${first}` })).toBeVisible()
  expect(await ordersOf(arvind)).toEqual([])

  await loseNextAnswer(page)
  await form.getByRole('button', { name: 'Place as another order' }).click()
  await expect(form.getByText(LOST)).toBeVisible()
  await expect.poll(async () => (await ordersOf(arvind)).length).toBe(1)
  const [second] = await ordersOf(arvind)
  expect(second).toMatchObject({ name: 'Arvind Rao', line1: '7 Residency Road' })
  await form.getByRole('button', { name: 'Place order' }).click()
  await expect(page).toHaveURL(new RegExp(`/admin/orders/${second!.number}$`))
  await expect(page.getByRole('heading', { level: 1, name: new RegExp(second!.number) })).toBeVisible()
  await expect(toast(page, new RegExp(`^Order ${second!.number} placed\\.`))).toBeVisible()
  expect(await ordersOf(arvind)).toHaveLength(1)
  expect(await ordersOf(deepa)).toEqual([{ number: first, name: 'Deepa Iyer', line1: '22 Lavelle Road' }])
})

test('once the order placed before has been opened, New order starts empty', async ({ page }) => {
  const deepa = caller('Deepa Iyer', '22 Lavelle Road')
  const number = await placedUntold(page, deepa)
  const form = main(page)
  await form.getByLabel('Flat, house no., building').fill('24 Lavelle Road')
  await form.getByRole('button', { name: 'Place order' }).click()
  await form.getByRole('link', { name: `Open order ${number}` }).click()
  await expect(page.getByRole('heading', { level: 1, name: new RegExp(number) })).toBeVisible()
  await page.getByRole('navigation').getByRole('link', { name: 'Orders', exact: true }).first().click()
  await expect(page).toHaveURL(/\/admin\/orders$/)
  await form.getByRole('link', { name: 'New order' }).first().click()
  await expect(page).toHaveURL(/\/admin\/orders\/new$/)
  await expect(form.getByText('No items added yet.')).toBeVisible()
  await expect(form.getByLabel('Mobile number')).toHaveValue('')
  await expect(form.getByLabel('Full name')).toHaveValue('')
  await expect(form.getByLabel('Flat, house no., building')).toHaveValue('')
  await expect(form.getByRole('button', { name: 'Place order' })).toBeVisible()
  await expect(form.getByRole('button', { name: 'Place as another order' })).toHaveCount(0)
  await expect(form.getByRole('alert')).toHaveCount(0)
  expect(await ordersOf(deepa)).toHaveLength(1)
})
