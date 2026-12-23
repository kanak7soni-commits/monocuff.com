import { expect, test, tick, type BrowserContext, type Page } from './base'
import { addToBag, db, fillCheckout, main, openCheckout, openOffice, placeInCash, putBack, save, SHOPPER } from './office'
import { forgetSignInCodeLimits, latestCode, latestMessage } from './helpers'

/*
 * The shop's status and rules, changed in the office and followed by the shop at once, at 1440 px and
 * 390 px: Settings, Shop status (not taking orders, closed); Settings, Policies (payment methods, cash
 * on delivery, limits, low stock, Notify me and checkout's optional parts); Settings, Delivery
 * (holidays, where the shop delivers, couriers and the delivery code); the items of an unpaid order
 * released from Overview; the fixed pages; and the size suggested for an exchange. Every changed
 * screen is put back to its starting version after each test.
 */

const SCREENS = {
  'settings.status': '/admin/settings/status',
  'settings.policies': '/admin/settings/policies',
  'settings.delivery': '/admin/settings/delivery',
} as const

const POLICIES = '/admin/settings/policies'
const DELIVERY = '/admin/settings/delivery'

/** Every test signs in, and most change several screens. */
test.describe.configure({ timeout: 120_000 })

test.beforeEach(async () => {
  await db`delete from rate_limit_hits`
  await db`update variants set stock = greatest(stock, 20) from products p where p.id = product_id and p.slug = 'the-oxford-shirt' and size in ('S', 'M', 'L')`
})

test.afterEach(async ({ browser }) => {
  test.setTimeout(180_000)
  await Promise.all(shoppers.map((context) => context.close()))
  shoppers = []
  await putBack(browser, SCREENS)
})

test.afterAll(() => db.end())

let shoppers: BrowserContext[] = []

/** A shopper's own browser, beside the office's; closed after the test. */
async function shopperOf(page: Page) {
  const context = await page.context().browser()!.newContext({ viewport: page.viewportSize() })
  shoppers.push(context)
  return context.newPage()
}

test.describe('Shop status', () => {
  test('not taking orders: the message stands in for checkout, and orders resume when the shop opens', async ({ page }) => {
    const shopper = await shopperOf(page)
    await addToBag(shopper, 'the-oxford-shirt', 'M')
    await openCheckout(shopper)

    await openOffice(page, SCREENS['settings.status'])
    await tick(main(page).getByRole('radio', { name: 'Not taking orders' }))
    const message = page.getByLabel('Message', { exact: true })
    await expect(message).toHaveValue(/^We are not currently accepting new orders/)
    await message.fill('We are counting our stock and will take orders again on Monday.')
    await save(page, 'Shop status')
    await page.goto('/admin')
    await expect(main(page).getByText('The shop is not taking orders.')).toBeVisible()

    // The shop can be browsed and the bag used; the message is where the way to pay was.
    const drawer = await addToBag(shopper, 'the-oxford-shirt', 'L')
    await expect(drawer.getByText('We are counting our stock and will take orders again on Monday.')).toBeVisible()
    await expect(drawer.getByRole('link', { name: /checkout/i })).toHaveCount(0)
    await openCheckout(shopper)
    await expect(main(shopper).getByText('We are counting our stock and will take orders again on Monday.')).toBeVisible()
    await expect(shopper.getByRole('button', { name: /^(Pay ₹|Place order)/ })).toHaveCount(0)

    await openOffice(page, SCREENS['settings.status'])
    await tick(main(page).getByRole('radio', { name: 'Open' }))
    await save(page, 'Shop status')
    await openCheckout(shopper)
    await expect(shopper.getByRole('button', { name: /^(Pay ₹|Place order)/ })).toBeVisible()
  })

  test('closed: every page answers with the message, orders can still be tracked and staff see the shop', async ({ page }) => {
    await openOffice(page, SCREENS['settings.status'])
    await tick(main(page).getByRole('radio', { name: 'Closed' }))
    // A heading of the owner's above the standard message: the field asks whether the two still agree.
    const suits = page.getByText('This is the standard message. Please check that it suits your heading.')
    await expect(suits).toHaveCount(0)
    await page.getByLabel('Heading', { exact: true }).fill('Closed for Diwali')
    await expect(suits).toBeVisible()
    await page.getByLabel('Message', { exact: true }).fill('We are closed for the festival and will be back shortly.')
    await expect(suits).toHaveCount(0)
    // The page as a customer would see it, before anything is saved.
    const [preview] = await Promise.all([page.context().waitForEvent('page'), main(page).getByRole('link', { name: /^Preview/ }).click()])
    await expect(preview.getByRole('heading', { level: 1, name: 'Closed for Diwali' })).toBeVisible()
    await expect(preview.getByText('We are closed for the festival and will be back shortly.')).toBeVisible()
    await preview.close()
    await save(page, 'Shop status')

    const shopper = await shopperOf(page)
    for (const path of ['/', '/products/the-oxford-shirt', '/journal', '/bag']) {
      const answer = await shopper.goto(path)
      expect(answer?.status(), path).toBe(503)
      expect(answer?.headers()['retry-after'], path).toBeTruthy()
      await expect(shopper.getByRole('heading', { level: 1, name: 'Closed for Diwali' })).toBeVisible()
      await expect(shopper).toHaveTitle(/^Closed for Diwali/)
      await expect(shopper.getByText('We are closed for the festival and will be back shortly.')).toBeVisible()
    }
    await shopper.getByRole('link', { name: 'Track your order' }).click()
    await expect(shopper).toHaveURL(/\/track$/)
    await expect(main(shopper).getByRole('button', { name: 'Track order' })).toBeVisible()
    // Customers with an order can still read what they agreed to.
    for (const path of ['/help/returns', '/legal/terms']) expect((await shopper.goto(path))?.status(), path).toBe(200)

    // Signed-in staff see the shop, under a line that says why.
    expect((await page.goto('/products/the-oxford-shirt'))?.status()).toBe(200)
    await expect(page.getByText('The shop is closed. Only signed-in staff can see it.')).toBeVisible()
    await expect(main(page).getByRole('button', { name: 'Add to bag', exact: true }).first()).toBeVisible()
  })

  test('a planned closing: the shop stays open until then, and Overview says when it closes and opens', async ({ page }) => {
    await openOffice(page, SCREENS['settings.status'])
    await tick(main(page).getByRole('radio', { name: 'Closed' }))
    // Days from now, in Indian time.
    const day = (days: number) => new Date(Date.now() + days * 86_400_000 + 330 * 60_000).toISOString().slice(0, 10)
    await main(page).getByLabel('From').fill(`${day(4)}T21:00`)
    await main(page).getByLabel('Opens again on').fill(`${day(3)}T10:00`)
    await page.getByRole('button', { name: 'Save changes', exact: true }).click()
    await expect(main(page).getByText('Enter a date and time later than the one in From.').first()).toBeVisible()
    await main(page).getByLabel('From').fill(`${day(3)}T21:00`)
    await main(page).getByLabel('Opens again on').fill(`${day(4)}T10:00`)
    await save(page, 'Shop status')
    await page.reload()
    await expect(main(page).getByLabel('From')).toHaveValue(`${day(3)}T21:00`)

    await page.goto('/admin')
    await expect(main(page).getByText(/^The shop closes on \w+ \d+ \w+ at 9 pm\.$/)).toBeVisible()
    await expect(main(page).getByText(/It opens again automatically on \w+ \d+ \w+ at 10 am\./)).toBeVisible()
    const shopper = await shopperOf(page)
    expect((await shopper.goto('/'))?.status()).toBe(200)
  })
})

test.describe('Policies', () => {
  test('payment methods: one switched off leaves checkout and the help pages, and the last one cannot be', async ({ page }) => {
    await openOffice(page, POLICIES)
    const ways = main(page).getByRole('group', { name: 'Payment methods' })
    await ways.getByRole('switch', { name: 'Cash on delivery' }).click()
    await save(page, 'Policies')

    const shopper = await shopperOf(page)
    await addToBag(shopper, 'the-oxford-shirt', 'M')
    await openCheckout(shopper)
    const payment = main(shopper).getByRole('group', { name: /^Payment/ })
    await expect(payment.getByRole('radio', { name: 'UPI' })).toBeVisible()
    await expect(shopper.getByRole('radio', { name: 'Cash on delivery' })).toHaveCount(0)
    await shopper.goto('/help/delivery')
    await expect(main(shopper).getByRole('heading', { level: 1 })).toBeVisible()
    await expect(main(shopper)).not.toContainText('ash on delivery')

    while (await ways.getByRole('switch', { checked: true }).count()) await ways.getByRole('switch', { checked: true }).first().click()
    await page.getByRole('button', { name: 'Save changes', exact: true }).click()
    await expect(ways.getByRole('alert')).toBeVisible()
  })

  test('cash on delivery: a smallest order and PIN codes without it, each with its reason at checkout', async ({ page }) => {
    await openOffice(page, POLICIES)
    await page.getByLabel('Minimum cash on delivery order').fill('2,000')
    await save(page, 'Policies')
    const shopper = await shopperOf(page)
    await addToBag(shopper, 'the-oxford-shirt', 'M')
    await openCheckout(shopper)
    const cash = shopper.getByRole('radio', { name: 'Cash on delivery' })
    await expect(cash).toBeDisabled()
    await expect(main(shopper).getByText('Available on orders of ₹2,000 or more')).toBeVisible()

    await page.getByLabel('Minimum cash on delivery order').fill('0')
    await page.getByLabel('PIN codes without cash on delivery').fill('5600')
    await save(page, 'Policies')
    await openCheckout(shopper)
    await expect(cash).toBeEnabled()
    await fillCheckout(shopper, '560001', /Bengaluru/)
    await expect(cash).toBeDisabled()
    await expect(main(shopper).getByText('Not available for this PIN code')).toBeVisible()
    await fillCheckout(shopper, '400050', /Mumbai/)
    await expect(cash).toBeEnabled()
  })

  test('limits: a largest quantity of one item, and a smallest order value stated in the bag and at checkout', async ({ page }) => {
    await openOffice(page, POLICIES)
    await page.getByLabel('Maximum quantity of one item').fill('2')
    await page.getByLabel('Minimum order value').fill('1,500')
    await save(page, 'Policies')

    const shopper = await shopperOf(page)
    await addToBag(shopper, 'the-oxford-shirt', 'M')
    await shopper.goto('/bag')
    const m = main(shopper)
    await expect(m.getByText(/₹1,500/).first()).toBeVisible()
    await expect(m.getByRole('link', { name: /checkout/i })).toHaveCount(0)
    await openCheckout(shopper)
    await expect(shopper.getByRole('button', { name: /^(Pay ₹|Place order)/ })).toHaveCount(0)
    await shopper.goto('/bag')
    const more = m.getByRole('button', { name: /^Increase/ }).first()
    await more.click()
    await expect(m.getByRole('link', { name: /checkout/i }).first()).toBeVisible()
    await expect(more).toBeDisabled()
  })

  test('low stock and Notify me: hidden from customers when switched off', async ({ page }) => {
    await db`update variants set stock = 2 from products p where p.id = product_id and p.slug = 'the-linen-shirt' and size = 'M'`
    await db`update variants set stock = 0 from products p where p.id = product_id and p.slug = 'the-linen-shirt' and size = 'S'`
    const shopper = await shopperOf(page)
    const sizes = main(shopper).getByRole('group', { name: /^Size(: \S+)?$/ })
    const choose = async (size: string) =>
      expect(async () => {
        await sizes.getByRole('button', { name: new RegExp(`^${size}( |$|,)`) }).click()
        await expect(shopper.getByRole('group', { name: `Size: ${size}` })).toBeVisible({ timeout: 1000 })
      }).toPass({ timeout: 30_000 })
    await shopper.goto('/products/the-linen-shirt')
    await choose('M')
    await expect(sizes.getByRole('button', { name: /^M\b/ })).toHaveAccessibleName(/only 2 left/i)
    await choose('S')
    await expect(main(shopper).getByRole('button', { name: /^Notify me/ }).first()).toBeVisible()

    await openOffice(page, POLICIES)
    await page.getByLabel('Low stock for customers').selectOption({ label: 'Not shown' })
    await page.getByLabel('Notify me', { exact: true }).selectOption({ label: 'Not offered' })
    await save(page, 'Policies')
    await shopper.goto('/products/the-linen-shirt')
    await choose('M')
    await expect(sizes.getByRole('button', { name: /^M\b/ })).not.toHaveAccessibleName(/left/i)
    await expect(main(shopper).getByText(/Only 2 left/)).toHaveCount(0)
    await expect(sizes.getByRole('button', { name: /^S\b/ })).toHaveAccessibleName(/sold out/i)
    await expect(main(shopper).getByRole('button', { name: /^Notify me/ })).toHaveCount(0)
    await db`update variants set stock = 8 from products p where p.id = product_id and p.slug = 'the-linen-shirt' and size in ('S', 'M')`
  })

  test('checkout: delivery instructions reach the office, and the newsletter, the GSTIN and guest orders can be switched off', async ({ page }) => {
    await openOffice(page, POLICIES)
    await page.getByLabel('Delivery instructions').selectOption({ label: 'Offered' })
    await page.getByLabel('GSTIN for business invoices').selectOption({ label: 'Not offered' })
    await page.getByLabel('Newsletter', { exact: true }).selectOption({ label: 'Not offered' })
    await save(page, 'Policies')

    const shopper = await shopperOf(page)
    await addToBag(shopper, 'the-oxford-shirt', 'M')
    await openCheckout(shopper)
    await expect(main(shopper).getByText(/GSTIN/)).toHaveCount(0)
    await expect(main(shopper).getByRole('checkbox', { name: /offers|newsletter|new arrivals/i })).toHaveCount(0)
    await fillCheckout(shopper, '400050', /Mumbai/)
    await main(shopper).getByLabel(/^Delivery instructions/).fill('Please leave with the security desk.')
    const number = await placeInCash(shopper)
    await page.goto(`/admin/orders/${number}`)
    await expect(main(page).getByText('Please leave with the security desk.')).toBeVisible()

    await openOffice(page, POLICIES)
    await page.getByLabel('Ordering without an account').selectOption({ label: 'Not offered' })
    await save(page, 'Policies')
    await addToBag(shopper, 'the-oxford-shirt', 'M')
    await openCheckout(shopper)
    await expect(shopper.getByRole('button', { name: /^(Pay ₹|Place order)/ })).toHaveCount(0)
    await main(shopper).getByRole('link', { name: 'Sign in' }).click()
    await expect(shopper).toHaveURL(/\/sign-in\?next=%2Fcheckout$/)
  })
})

test.describe('Delivery', () => {
  test('the links at the top lead to each part, and to the delivery fees in Policies', async ({ page }) => {
    await openOffice(page, DELIVERY)
    const parts = page.getByRole('navigation', { name: 'On this screen' })
    const couriers = main(page).getByRole('heading', { level: 2, name: 'Couriers' })
    await expect(couriers).toBeVisible()
    await parts.getByRole('link', { name: 'Couriers' }).click()
    await expect(couriers).toBeInViewport()
    for (const link of await parts.getByRole('link').all()) {
      const to = (await link.getAttribute('href'))!
      if (to.startsWith('#')) await expect(page.locator(to), to).toHaveCount(1)
    }
    await page.getByRole('navigation', { name: 'Related settings' }).getByRole('link', { name: 'Delivery fees' }).click()
    await expect(page).toHaveURL(/\/policies#policies-delivery$/)
    await expect(main(page).getByRole('heading', { level: 2, name: 'Delivery fees' })).toBeInViewport()
  })

  test('a holiday and PIN codes not served: the delivery check, checkout and the help page follow them', async ({ page }) => {
    const shopper = await shopperOf(page)
    await shopper.goto('/products/the-oxford-shirt')
    // A PIN code checked before is remembered, and shown with Change beside it.
    const check = async (pin: string) => {
      await expect(async () => {
        const change = main(shopper).getByRole('button', { name: 'Change the PIN code' })
        if (await change.isVisible()) await change.click({ timeout: 2000 })
        await main(shopper).getByLabel('PIN code', { exact: true }).fill(pin, { timeout: 2000 })
        await main(shopper).getByRole('button', { name: 'Check', exact: true }).click({ timeout: 2000 })
        await expect(main(shopper).getByText(new RegExp(`^(Delivering to|PIN code) ${pin}, `))).toBeVisible({ timeout: 3000 })
      }).toPass({ timeout: 30_000 })
    }
    await check('560001')
    const promise = main(shopper).getByText(/^Arrives .*day \d+ \w+/).first()
    const before = (await promise.textContent())!

    await openOffice(page, DELIVERY)
    const day = (ahead: number) => new Date(Date.now() + 330 * 60_000 + ahead * 86_400_000).toISOString().slice(0, 10)
    await main(page).getByRole('button', { name: 'Add a holiday' }).click()
    const holidays = main(page).getByRole('group', { name: 'Holidays' })
    await holidays.getByLabel('First day').fill(day(0))
    await holidays.getByLabel(/^Last day/).fill(day(9))
    await page.getByLabel('PIN codes not served').fill('744')
    await page.getByLabel('Message for these PIN codes').fill('We do not deliver to the Andaman and Nicobar Islands at present.')
    // The holiday has no name yet: the save is refused, and its field takes the focus.
    await page.getByRole('button', { name: 'Save changes', exact: true }).click()
    await expect(holidays.getByLabel('Name')).toBeFocused()
    await expect(holidays.getByRole('alert')).toBeVisible()
    await holidays.getByLabel('Name').fill('Stocktaking')
    await save(page, 'Delivery settings')

    await shopper.reload()
    await check('560001')
    await expect(promise).not.toHaveText(before)
    await check('744101')
    await expect(main(shopper).getByText('We do not deliver to the Andaman and Nicobar Islands at present.').first()).toBeVisible()

    await addToBag(shopper, 'the-oxford-shirt', 'M')
    await openCheckout(shopper)
    await main(shopper).getByLabel('PIN code').fill('744101')
    await expect(main(shopper).getByText('We do not deliver to the Andaman and Nicobar Islands at present.').first()).toBeVisible()
    await shopper.goto('/help/delivery')
    await expect(main(shopper)).toContainText('outside our delivery area')
  })

  test('a fee for remote areas is charged once the PIN code is known', async ({ page }) => {
    await openOffice(page, POLICIES)
    await page.getByLabel('Free standard delivery from').fill('5,000')
    await page.getByLabel('Fee for remote areas').fill('149')
    await save(page, 'Policies')
    const shopper = await shopperOf(page)
    await addToBag(shopper, 'the-oxford-shirt', 'M')
    await openCheckout(shopper)
    await fillCheckout(shopper, '400050', /Mumbai/)
    await expect(main(shopper).getByText('₹149')).toHaveCount(0)
    await fillCheckout(shopper, '791111', /Arunachal Pradesh/)
    await expect(main(shopper).getByText('₹149').filter({ visible: true }).first()).toBeVisible()
    const number = await placeInCash(shopper)
    const [order] = await db<{ delivery_fee: number }[]>`select delivery_fee from orders where number = ${number}`
    expect(order!.delivery_fee).toBe(149_00)
  })

  test('couriers: a tracking address links the parcel, and the shop can deliver an order itself without a delivery code', async ({ page }) => {
    await openOffice(page, DELIVERY)
    const couriers = main(page).getByRole('group', { name: 'Couriers' })
    await couriers.getByLabel(/^Tracking address/).first().fill('https://www.delhivery.com/track/package/{number}')
    // "Test address" opens the address as typed, before it is saved.
    await page.context().route('https://www.delhivery.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '<title>Parcel</title>' }))
    await couriers.getByLabel('Test with a tracking number').first().fill('77312045881')
    const [parcel] = await Promise.all([page.waitForEvent('popup'), couriers.getByRole('button', { name: /^Test address/ }).first().click()])
    await expect(parcel).toHaveURL('https://www.delhivery.com/track/package/77312045881')
    await parcel.close()
    await page.getByRole('combobox', { name: 'Delivery code' }).selectOption({ label: 'Not used' })
    await save(page, 'Delivery settings')

    const shopper = await shopperOf(page)
    const orders: string[] = []
    for (let n = 0; n < 2; n++) {
      await addToBag(shopper, 'the-oxford-shirt', 'M')
      await openCheckout(shopper)
      await fillCheckout(shopper, '400050', /Mumbai/)
      orders.push(await placeInCash(shopper))
      await expect(main(shopper)).not.toContainText(/one-time code|delivery code/i)
    }
    const track = async (number: string) => {
      await shopper.goto('/track')
      await main(shopper).getByRole('textbox', { name: 'Order number' }).fill(number)
      await main(shopper).getByRole('textbox', { name: 'Mobile number' }).fill(SHOPPER.mobile)
      await main(shopper).getByRole('button', { name: 'Track order' }).click()
    }
    const ship = async (number: string, courier: string, awb: string) => {
      await page.goto(`/admin/orders/${number}`)
      await main(page).getByRole('button', { name: 'Mark as packed' }).click()
      await main(page).getByRole('button', { name: 'Mark as dispatched' }).click()
      const dialog = page.getByRole('dialog', { name: 'Mark as dispatched' })
      await dialog.getByLabel('Courier').selectOption(courier)
      await dialog.getByLabel('AWB').fill(awb)
      await expect(dialog.getByLabel('Delivery code')).toHaveCount(0)
      await dialog.getByRole('button', { name: `Mark order ${number} as dispatched` }).click()
      await expect(dialog).toBeHidden()
    }

    const awb = `7731${String(Date.now()).slice(-7)}`
    await ship(orders[0]!, 'Delhivery', awb)
    await track(orders[0]!)
    await expect(main(shopper).getByRole('link', { name: 'Track with Delhivery' })).toHaveAttribute('href', `https://www.delhivery.com/track/package/${awb}`)
    await expect(main(shopper)).not.toContainText(/one-time code|delivery code/i)
    const sent = await latestMessage(SHOPPER.email, 'order-dispatched')
    expect(sent.body).toContain(`https://www.delhivery.com/track/package/${awb}`)
    expect(sent.body).not.toMatch(/one-time code|delivery code/i)

    await ship(orders[1]!, 'Own delivery', '')
    await track(orders[1]!)
    await expect(main(shopper).getByText('Dispatched with our own delivery team', { exact: true })).toBeVisible()
    await expect(main(shopper).getByRole('link', { name: /^Track with/ })).toHaveCount(0)
    await expect(main(shopper)).not.toContainText('AWB')
  })
})

test('Overview: the items of an unpaid order are released, and the customer’s payment page says so', async ({ page }) => {
  const shopper = await shopperOf(page)
  await addToBag(shopper, 'the-oxford-shirt', 'M')
  await openCheckout(shopper)
  await fillCheckout(shopper, '400050', /Mumbai/)
  await tick(shopper.getByRole('radio', { name: 'UPI' }))
  await main(shopper).getByLabel('UPI ID').fill('meera@okhdfcbank')
  await shopper.getByRole('button', { name: /^Pay ₹/ }).click()
  await shopper.waitForURL(/\/checkout\/pay\//)
  const [order] = await db<{ id: string; number: string }[]>`select id, number from orders where email = ${SHOPPER.email} order by created_at desc limit 1`
  const stock = async () =>
    (await db<{ stock: number }[]>`select v.stock from variants v join order_lines l on l.variant_id = v.id where l.order_id = ${order!.id}`)[0]!.stock
  const held = await stock()

  await openOffice(page, '/admin')
  await main(page).getByRole('button', { name: `Release the items of order ${order!.number}` }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Release the items' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(main(page).getByRole('button', { name: `Release the items of order ${order!.number}` })).toHaveCount(0)
  expect(await stock()).toBe(held + 1)
  expect(await db`select status from orders where id = ${order!.id}`).toMatchObject([{ status: 'cancelled' }])

  // Where the customer was paying: back to checkout, or the shop's message while it takes no orders.
  const next = main(shopper).getByRole('link', { name: 'Return to checkout' })
  await shopper.reload()
  await expect(next).toBeVisible()
  await openOffice(page, SCREENS['settings.status'])
  await tick(main(page).getByRole('radio', { name: 'Not taking orders' }))
  await save(page, 'Shop status')
  await shopper.reload()
  await expect(main(shopper).getByText(/^We are not currently accepting new orders/)).toBeVisible()
  await expect(next).toHaveCount(0)
  await expect(main(shopper)).not.toContainText('return to checkout')
})

test('fixed pages can be edited but not removed or taken off the shop', async ({ page }) => {
  await openOffice(page, '/admin/site/pages')
  const row = main(page).getByRole('row').filter({ hasText: '/legal/privacy' })
  await expect(row.or(main(page).getByRole('listitem').filter({ hasText: '/legal/privacy' })).getByText('Fixed page').first()).toBeVisible()
  await main(page).getByRole('link', { name: 'Privacy policy' }).first().click()
  await expect(main(page).getByText('This is a fixed page. It can be edited, but not unpublished, removed or moved.')).toBeVisible()
  await expect(page.getByRole('button', { name: /Remove (the )?page|Unpublish/ })).toHaveCount(0)
})

test('an exchange suggests the next size with enough left: smaller when it was too big, larger when it was too small', async ({ page }) => {
  await forgetSignInCodeLimits()
  const [ananya] = await db<{ id: string; mobile: string }[]>`select id, mobile from users where name = 'Ananya Rao'`
  await addToBag(page, 'the-oxford-shirt', 'M')
  await addToBag(page, 'the-oxford-shirt', 'M')
  await openCheckout(page)
  await fillCheckout(page, '400050', /Mumbai/)
  const number = await placeInCash(page)
  // Ananya's, delivered and paid for yesterday.
  const [order] = await db<{ id: string }[]>`update orders set user_id = ${ananya!.id}, status = 'delivered' where number = ${number} returning id`
  await db`update payments set status = 'captured' where order_id = ${order!.id}`
  await db`insert into shipments (order_id, carrier, awb, events) values (${order!.id}, 'Delhivery', ${`7731${String(Date.now()).slice(-7)}`}, ${db.json([{ at: new Date(Date.now() - 86_400_000).toISOString(), label: 'Delivered', location: 'Mumbai' }])})`

  const customer = await shopperOf(page)
  await db`delete from otp_challenges where mobile = ${ananya!.mobile}`
  await customer.goto(`/sign-in?next=${encodeURIComponent(`/account/orders/${number}/return`)}`)
  const form = main(customer)
  await form.getByLabel('Mobile number').fill(ananya!.mobile.slice(3))
  await form.getByRole('button', { name: 'Send code' }).click()
  await expect(form.getByLabel('6-digit code')).toBeVisible()
  await form.getByLabel('6-digit code').fill(await latestCode(ananya!.mobile))
  await form.getByRole('button', { name: 'Verify and sign in' }).click()
  await expect(customer).toHaveURL(new RegExp(`/account/orders/${number}/return$`))

  const reason = form.getByRole('combobox', { name: 'Reason for return' })
  await expect(async () => {
    await reason.selectOption('Too big')
    await tick(form.getByRole('radio', { name: /^Exchange for another size/ }))
    await expect(form.getByLabel('New size')).toHaveValue('S', { timeout: 1000 })
  }).toPass({ timeout: 30_000 })
  await reason.selectOption('Too small')
  await expect(form.getByLabel('New size')).toHaveValue('L')
  // A size the customer picks stays, whatever the reason becomes.
  await form.getByLabel('New size').selectOption('S')
  await reason.selectOption('Too big')
  await expect(form.getByLabel('New size')).toHaveValue('S')

  // With one left in L, both cannot be exchanged for it, and one can.
  const left = (size: string, stock: number) => db`update variants set stock = ${stock} where size = ${size}
    and (product_id, colour_id) = (select v.product_id, v.colour_id from order_lines l join variants v on v.id = l.variant_id where l.order_id = ${order!.id})`
  await left('L', 1)
  await left('XL', 5)
  await customer.reload()
  await expect(async () => {
    await reason.selectOption('Too small')
    await tick(form.getByRole('radio', { name: /^Exchange for another size/ }))
    await expect(form.getByLabel('New size')).toHaveValue('XL', { timeout: 1000 })
  }).toPass({ timeout: 30_000 })
  await expect(form.getByText('Only 1 left in L (42).')).toBeVisible()
  await expect(form.getByRole('option', { name: 'Size L (42), only 1 left' })).toBeDisabled()
  await form.getByRole('button', { name: /^Decrease quantity/ }).click()
  await expect(form.getByLabel('New size')).toHaveValue('L')
  await left('L', 20)
})
