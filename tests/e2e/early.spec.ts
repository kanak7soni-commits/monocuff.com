import { expect, test, tick, type Locator, type Page } from './base'
import { newCustomer, signInCustomer } from './customers'
import { interactive } from './helpers'
import { addToBag, db, main, SHOPPER } from './office'

/*
 * A slow phone: the page is there, and its scripts are still on their way. What a customer types, ticks, chooses or
 * sends meanwhile is kept, and answered once the page is ready (src/ui/ShopForm).
 */

/** Opens a page whose scripts come only once the function it answers is called. */
async function openSlowly(page: Page, path: string): Promise<() => Promise<void>> {
  let send = () => {}
  const held = new Promise<void>((resolve) => (send = resolve))
  await page.route(/\/_next\/static\/.*\.js/, async (route) => {
    await held
    await route.continue().catch(() => {})
  })
  await page.goto(path, { waitUntil: 'commit' })
  await expect(main(page).getByRole('heading', { level: 1 })).toBeVisible()
  return async () => {
    send()
    await page.waitForLoadState('load')
  }
}

const expectValues = async (fields: [Locator, string][]) => {
  for (const [field, value] of fields) await expect(field).toHaveValue(value)
}

test('checkout filled in before it is ready is kept, down to the way to pay, and the order can be placed', async ({ page, context }) => {
  await addToBag(page, 'the-oxford-shirt', 'M')
  const slow = await context.newPage()
  const ready = await openSlowly(slow, '/checkout')
  const m = main(slow)
  const typed: [Locator, string][] = [
    [m.getByLabel('Mobile number'), SHOPPER.mobile],
    [m.getByLabel('Email address'), SHOPPER.email],
    [m.getByLabel('Full name'), SHOPPER.name],
    [m.getByLabel('PIN code'), '400050'],
    [m.getByLabel('Flat, house no., building'), '12 Turner Road'],
    [m.getByLabel('Street, area, locality'), 'Bandra West'],
  ]
  for (const [field, value] of typed) await field.fill(value)
  const cash = m.getByRole('radio', { name: 'Cash on delivery' })
  await tick(cash)

  await ready()
  await interactive(typed[4]![0])
  // The PIN code has been looked up, as if it were typed now, and brought its city and state.
  await expect(m.locator('#co-pin-place')).toHaveText(/Mumbai/)
  await expectValues(typed)
  await expect(cash).toBeChecked()

  // The next key draws the form again: nothing goes back to blank.
  await typed[4]![0].press('End')
  await typed[4]![0].pressSequentially(', 3rd floor')
  typed[4]![1] = '12 Turner Road, 3rd floor'
  await expectValues(typed)
  await expect(m.getByLabel('City')).toHaveValue('Mumbai')
  await expect(cash).toBeChecked()

  await slow.getByRole('button', { name: 'Place order' }).click()
  await slow.waitForURL(/\/order\/SF-\d+$/)
  const [order] = await db<{ address: { fullName: string; line1: string; city: string }; payment_method: string }[]>`
    select shipping_address as address, payment_method from orders where number = ${slow.url().split('/').pop()!}`
  expect(order).toMatchObject({ payment_method: 'cod', address: { fullName: SHOPPER.name, line1: '12 Turner Road, 3rd floor', city: 'Mumbai' } })
})

test('a form sent before the page is ready waits, and is sent once, with what was typed', async ({ page }) => {
  const ready = await openSlowly(page, '/track')
  const m = main(page)
  await m.getByLabel('Order number').fill('SF-0396')
  await m.getByLabel('Mobile number').fill('98765 43210')
  const send = m.getByRole('button', { name: 'Track order' })
  await send.click({ noWaitAfter: true })
  // The browser has not sent it by itself, which would load the page again, empty.
  await expect(send).toHaveAttribute('data-sent', '')
  await expect(m.getByLabel('Order number')).toHaveValue('SF-0396')
  await ready()
  await expect(m.getByRole('heading', { name: /SF-0396/ })).toBeVisible()
  expect(new URL(page.url()).pathname).toBe('/track')
})

test('an address: lists, ticks and a press before the page is ready', async ({ browser }) => {
  const customer = await newCustomer()
  const account = await signInCustomer(browser, customer, '/account')
  const ready = await openSlowly(account, '/account/addresses')
  const m = main(account)
  await m.getByLabel('Full name').fill('Rohan Shah')
  await m.getByLabel('Mobile number').fill('98200 11223')
  // A PIN code the lookup does not know leaves the city and state to the customer.
  await m.getByLabel('PIN code').fill('400050')
  await m.getByLabel('Flat, house no., building').fill('12 Turner Road')
  await m.getByLabel('Street, area, locality').fill('Bandra West')
  await m.getByLabel('City').fill('Mumbai')
  await m.getByLabel('State').selectOption({ label: 'Maharashtra' })
  await m.getByRole('button', { name: 'Save address' }).click({ noWaitAfter: true })
  await ready()
  await expect(m.getByText('12 Turner Road')).toBeVisible()
  const saved = await db<{ full_name: string; mobile: string; line2: string; state_code: string }[]>`select full_name, mobile, line2, state_code from addresses where user_id = ${customer.id}`
  expect(saved).toEqual([{ full_name: 'Rohan Shah', mobile: '+919820011223', line2: 'Bandra West', state_code: '27' }])
  await account.context().close()
})

test('details of the account changed before the page is ready stay while the next is typed', async ({ browser }) => {
  const customer = await newCustomer()
  const account = await signInCustomer(browser, customer, '/account')
  const ready = await openSlowly(account, '/account/details')
  const m = main(account)
  await m.getByLabel('Full name').fill('Meera R. Iyer')
  await ready()
  const email = m.getByLabel('Email address')
  await interactive(email)
  await email.press('End')
  await email.pressSequentially('x')
  await expect(m.getByLabel('Full name')).toHaveValue('Meera R. Iyer')
  await email.press('Backspace')
  await m.getByRole('button', { name: 'Save changes' }).click()
  await expect.poll(async () => (await db<{ name: string }[]>`select name from users where id = ${customer.id}`)[0]!.name).toBe('Meera R. Iyer')
  await account.context().close()
})

test('a filter ticked before the page is ready is applied, and what was open stays open', async ({ page }) => {
  const ready = await openSlowly(page, '/men/oxford-shirts')
  if (page.viewportSize()!.width < 768) {
    await page.locator('summary', { hasText: 'Filter and sort' }).click()
    await page.locator('details[open] form').getByRole('checkbox', { name: '3XL', exact: true }).check()
    await ready()
    const sheet = page.getByRole('dialog', { name: 'Filter and sort' })
    await expect(sheet).toBeVisible()
    await expect(sheet.getByRole('checkbox', { name: '3XL', exact: true })).toBeChecked()
  } else {
    await page.locator('summary', { hasText: 'Size' }).click()
    await page.getByRole('checkbox', { name: /^3XL 48-inch chest/ }).check()
    await ready()
    await expect(page.getByRole('checkbox', { name: /^3XL 48-inch chest/ })).toBeChecked()
  }
  await expect(page).toHaveURL(/\/men\/oxford-shirts\?size=3XL$/)
  await expect(page.locator('#collection-grid article')).toHaveCount(2)
})

test('a PIN code typed on a product page before it is ready can be checked', async ({ page }) => {
  const ready = await openSlowly(page, '/products/the-oxford-shirt')
  const pin = main(page).getByLabel('PIN code').filter({ visible: true }).first()
  await pin.fill('400050')
  await ready()
  await interactive(pin)
  await expect(pin).toHaveValue('400050')
  await main(page).getByRole('button', { name: 'Check', exact: true }).filter({ visible: true }).first().click()
  await expect(main(page).getByText(/Mumbai/).filter({ visible: true }).first()).toBeVisible()
})
