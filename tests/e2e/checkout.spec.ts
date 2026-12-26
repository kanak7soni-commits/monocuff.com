import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Locator, type Page } from './base'
import { db } from './db'
import { expectProfessionalCopy, forgetSignInCodeLimits, interactive, latestCode, restorePolicies, setPolicies, stockOf } from './helpers'

/*
 * Checkout, payment and the order confirmation (Checkout, MCheckout, PaymentStates and
 * OrderConfirmation boards), at 1440 px (desktop project) and 390 px (phone project). Every
 * journey starts on a product page: UPI approved in the test panel, a card through the test
 * gateway with its one-time password, a declined card paid again by UPI, cash on delivery, the
 * limits on cash on delivery and UPI, a PIN code in the wrong state, a signed-in customer's saved
 * details, and a UPI request that runs out of time and is tried again. Every journey buys a shirt
 * (₹699 to ₹1,199); the limits are tested against lower ones set in the office for the purpose.
 */

// The whole run signs in from one address; each test starts clear of the hourly limits for it.
test.beforeEach(forgetSignInCodeLimits)

const GUEST = { mobile: '99000 12345', email: 'meera.iyer@example.in', name: 'Meera Iyer' }
const ANANYA = { e164: '+919820041873', typed: '98200 41873' }
const ADDRESS = { pin: '400050', line1: 'Flat 12B, Sea Breeze Apartments', line2: 'Carter Road, Bandra West', place: 'Mumbai, Maharashtra' }

async function axe(page: Page) {
  // A title streams in just after a client-side navigation: check the page once it has settled.
  await expect(page).not.toHaveTitle('')
  // @axe-core/playwright types its Page against an older Playwright; the object is the same.
  const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).analyze()
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
}

async function check(page: Page) {
  await expectProfessionalCopy(page)
  await axe(page)
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/*
 * Pages already visited stay in the document, hidden, so the browser can go back to them as they
 * were. Role queries leave hidden elements out; label and text queries are scoped to the page's
 * visible <main>.
 */
const main = (page: Page) => page.getByRole('main')

/** Opens a product page, chooses the size (and colour) and adds it; returns the bag drawer. */
async function addToBag(page: Page, slug: string, size: string, colour?: string): Promise<Locator> {
  await page.goto(`/products/${slug}`)
  const sizes = page.getByRole('group', { name: /^Size(: \S+)?$/ })
  // Clicks before the page is interactive do nothing, so each choice is repeated until it shows.
  if (colour) {
    const swatch = main(page).getByRole('button', { name: colour, exact: true })
    await expect(async () => {
      await swatch.click()
      await expect(swatch).toHaveAttribute('aria-pressed', 'true', { timeout: 1000 })
    }).toPass({ timeout: 30_000 })
  }
  await expect(async () => {
    await sizes.getByRole('button', { name: new RegExp(`^${escape(size)}( |$)`) }).click()
    await expect(page.getByRole('group', { name: `Size: ${size}` })).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 30_000 })
  await main(page).getByRole('button', { name: 'Add to bag', exact: true }).first().click()
  const drawer = page.getByRole('dialog', { name: 'Added to your bag' })
  await expect(drawer).toBeVisible()
  return drawer
}

/** From the bag drawer to the checkout. */
async function goToCheckout(page: Page, drawer: Locator, link = 'Go to checkout') {
  await drawer.getByRole('link', { name: link }).click()
  await page.waitForURL(/\/checkout(\?|$)/)
  await expect(page.getByRole('heading', { level: 1, name: 'Checkout' })).toBeVisible()
}

async function fillContactAndAddress(page: Page, who = GUEST) {
  const m = main(page)
  await m.getByLabel('Mobile number').fill(who.mobile)
  await m.getByLabel('Email address').fill(who.email)
  await m.getByLabel('Full name').fill(who.name)
  await m.getByLabel('PIN code').fill(ADDRESS.pin)
  // The PIN code fills in the city and state, and dates the delivery.
  await expect(m.locator('#co-pin-place')).toHaveText(ADDRESS.place)
  await expect(m.getByLabel('City')).toHaveValue('Mumbai')
  await expect(m.getByLabel('State')).toHaveValue('27')
  await expect(m.getByRole('radio', { name: /^Standard delivery/ })).toBeChecked()
  await m.getByLabel('Flat, house no., building').fill(ADDRESS.line1)
  await m.getByLabel('Street, area, locality').fill(ADDRESS.line2)
}

/**
 * These pages read the shopper's session, so they stream: once streaming has started the status
 * cannot become 404, and Next.js renders the 404 page with a noindex tag instead.
 */
async function expectNotFound(page: Page) {
  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible()
  await expect(page.locator('meta[name="robots"][content*="noindex"]').first()).toBeAttached()
}

/** "Pay ₹88,300" (Checkout board), or "Place order" for cash on delivery. */
const placeButton = (page: Page) => page.getByRole('button', { name: /^(Pay ₹|Place order)/ })
const testPanel = (page: Page) => page.getByRole('region', { name: 'Test payment' })

/** The confirmation page for the order just placed; returns its number. */
async function expectConfirmation(page: Page, firstName: string): Promise<string> {
  await page.waitForURL(/\/order\/SF-\d+$/)
  await expect(page.getByRole('heading', { level: 1, name: `Thank you, ${firstName}` })).toBeVisible()
  const number = page.url().split('/').pop()!
  const m = main(page)
  await expect(m.getByText(`Your order number is ${number}.`, { exact: false })).toBeVisible()
  await expect(m.getByText('Order confirmed', { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'What happens next' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Continue shopping' })).toBeVisible()
  return number
}

test.describe('checkout', () => {
  test('a guest pays by UPI, approves in the test panel and sees the confirmation', async ({ page, browser }) => {
    const before = await stockOf('the-oxford-shirt', 'S', 'Sage')
    const drawer = await addToBag(page, 'the-oxford-shirt', 'S', 'Sage')
    await goToCheckout(page, drawer)
    const m = main(page)

    // Three numbered sections, the order summary and the offer to sign in.
    await expect(page.getByRole('heading', { level: 2, name: 'Contact' })).toBeVisible()
    await expect(page.getByRole('heading', { level: 2, name: 'Delivery' })).toBeVisible()
    await expect(page.getByRole('heading', { level: 2, name: 'Payment' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
    // Marketing consent is never ticked for the shopper.
    await expect(page.getByRole('checkbox', { name: 'Send me order updates on WhatsApp' })).not.toBeChecked()
    await expect(page.getByRole('checkbox', { name: 'Join our newsletter' })).not.toBeChecked()
    await expect(page.getByRole('radio', { name: 'UPI' })).toBeChecked()
    await expect(placeButton(page)).toHaveText('Pay ₹999')
    if ((page.viewportSize()?.width ?? 1440) < 1080) {
      // The button waits at the foot of the screen from the first field (MCheckout board).
      await expect(placeButton(page)).toBeInViewport()
      const toggle = page.getByRole('button', { name: /Show order summary/ })
      await expect(toggle).toHaveAttribute('aria-expanded', 'false')
      await toggle.click()
      await expect(page.getByRole('button', { name: /Hide order summary/ })).toHaveAttribute('aria-expanded', 'true')
      await expect(m.locator('#co-summary-phone').getByText('The Oxford Shirt')).toBeVisible()
    } else {
      await expect(page.getByRole('complementary', { name: 'Your order' }).getByText('The Oxford Shirt')).toBeVisible()
    }
    await check(page)

    await fillContactAndAddress(page)
    await m.getByLabel('UPI ID').fill('meera@okhdfcbank')
    await m.getByText('Send me order updates on WhatsApp').click()
    await expect(m.getByText('Deliver to', { exact: true })).toBeVisible()
    await placeButton(page).click()

    // The payment page: approve in the UPI app, with the countdown and the test controls.
    await page.waitForURL(/\/checkout\/pay\/[0-9a-f-]{36}$/)
    await expect(page.getByRole('heading', { name: 'Approve the payment in your UPI app' })).toBeVisible()
    await expect(main(page).getByText('meera@okhdfcbank')).toBeVisible()
    await expect(page.getByRole('timer')).toContainText(/[45]:\d\d remaining/)
    await expect(main(page).getByText('Stitchford Clothing Private Limited').first()).toBeVisible()
    await expect(testPanel(page)).toBeVisible()
    await check(page)
    // At 320 px the long "Choose another payment method" stays inside its button instead of running off the screen.
    const size = page.viewportSize()!
    await page.setViewportSize({ width: 320, height: 700 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    const cancel = await page.getByRole('button', { name: 'Choose another payment method' }).boundingBox()
    expect(cancel!.x + cancel!.width).toBeLessThanOrEqual(320 - 16)
    await page.setViewportSize(size)

    await testPanel(page).getByRole('button', { name: 'Approve payment' }).click()
    const number = await expectConfirmation(page, 'Meera')
    const c = main(page)
    await expect(c.getByText('Paid ₹999 by UPI')).toBeVisible()
    await expect(c.getByText('UPI ID meera@okhdfcbank')).toBeVisible()
    await expect(c.getByText(/will send delivery updates on WhatsApp to \+91 99000 12345/)).toBeVisible()
    await expect(c.getByText('Flat 12B, Sea Breeze Apartments')).toBeVisible()
    await expect(c.getByText('Paid in full by UPI')).toBeVisible()
    // A guest is offered an account, and tracking without one.
    await expect(page.getByRole('link', { name: 'Create an account' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Track your order' })).toHaveAttribute('href', '/track')
    await check(page)

    // The size was taken from stock, and the bag is empty.
    expect(await stockOf('the-oxford-shirt', 'S', 'Sage')).toBe(before - 1)
    await expect(page.getByRole('link', { name: 'Bag, empty' }).first()).toBeAttached()

    // Nobody else can see the order: another browser gets the 404 page, kept out of search.
    const stranger = await browser.newContext()
    const other = await stranger.newPage()
    await other.goto(`/order/${number}`)
    await expectNotFound(other)
    await expect(other.getByText(GUEST.email)).toHaveCount(0)
    await stranger.close()

    // The guest follows the order without an account: the date once, then what comes next.
    await page.goto('/track')
    const track = main(page)
    await expect(async () => {
      await track.getByRole('textbox', { name: 'Order number' }).fill(number)
      await track.getByRole('textbox', { name: 'Mobile number' }).fill(GUEST.mobile)
      await track.getByRole('button', { name: 'Track order' }).click()
      await expect(track.getByRole('heading', { level: 2, name: /^Arrives / })).toBeVisible({ timeout: 2000 })
    }).toPass({ timeout: 30_000 })
    await expect(track).toContainText('Confirmed. We will send your tracking number as soon as Delhivery collects your parcel.')
    await expect(track).not.toContainText('Confirmed. Arrives')
    await expectProfessionalCopy(page)
  })

  test('a card payment goes through the test gateway with a one-time password', async ({ page }) => {
    const drawer = await addToBag(page, 'the-cuban-collar-shirt', 'M')
    await goToCheckout(page, drawer)
    await fillContactAndAddress(page)
    const m = main(page)
    await page.getByRole('radio', { name: 'Credit or debit card' }).check()
    await expect(m.getByText(/You will be taken to our payment partner’s secure page to enter your card details\./)).toBeVisible()
    // EMI is not one of the payment methods (STITCHFORD.md §5); cash on delivery is offered.
    await expect(page.getByRole('radio', { name: 'EMI' })).toHaveCount(0)
    await expect(m.getByText(/EMI/)).toHaveCount(0)
    await expect(page.getByRole('radio', { name: 'Cash on delivery' })).toBeEnabled()
    await placeButton(page).click()

    // The gateway's own page: not the shop's, and clearly in test mode. It asks for the order's
    // total: the ₹699 shirt and ₹79 for delivery (STITCHFORD.md §5).
    await page.waitForURL(/\/pay\/test\/[0-9a-f-]{36}$/)
    await expect(page).toHaveTitle('Test payment gateway')
    await expect(page.getByRole('heading', { level: 1, name: 'Test payment gateway' })).toBeVisible()
    await expect(main(page).getByText('Test mode. You will not be charged.')).toBeVisible()
    await expect(main(page).getByText('₹778').first()).toBeVisible()
    await expect(page.locator('meta[name="robots"][content*="noindex"]').first()).toBeAttached()
    await check(page)

    // A mistyped number is refused before anything is sent.
    const g = main(page)
    await g.getByLabel('Card number').fill('4111 1111 1111 1112')
    await g.getByLabel('Expiry date (MM/YY)').fill('0829')
    await g.getByLabel('CVV').fill('123')
    await page.getByRole('button', { name: 'Pay ₹778' }).click()
    await expect(g.getByText('Enter a valid card number.')).toBeVisible()
    await expect(g.getByLabel('Card number')).toBeFocused()

    await g.getByLabel('Card number').fill('4111 1111 1111 1111')
    await page.getByRole('button', { name: 'Pay ₹778' }).click()
    const otp = g.getByLabel('One-time password')
    await expect(otp).toBeFocused()
    await otp.fill('000000')
    await page.getByRole('button', { name: 'Submit' }).click()
    await expect(page.getByRole('alert').filter({ hasText: 'Incorrect one-time password.' })).toBeVisible()
    await otp.fill('123456')
    await page.getByRole('button', { name: 'Submit' }).click()

    await expectConfirmation(page, 'Meera')
    await expect(main(page).getByText('Paid ₹778 by card')).toBeVisible()
    await expect(main(page).getByText('Card ending 1111')).toBeVisible()
    await check(page)
  })

  test('a declined card fails with no money taken, then the order is paid by UPI', async ({ page }) => {
    const drawer = await addToBag(page, 'the-linen-shirt', 'M')
    await goToCheckout(page, drawer)
    await fillContactAndAddress(page)
    await page.getByRole('radio', { name: 'Credit or debit card' }).check()
    await placeButton(page).click()

    await page.waitForURL(/\/pay\/test\//)
    const g = main(page)
    await g.getByLabel('Card number').fill('4000 0000 0000 0002')
    await g.getByLabel('Expiry date (MM/YY)').fill('0829')
    await g.getByLabel('CVV').fill('123')
    await page.getByRole('button', { name: 'Pay ₹1,199' }).click()

    await page.waitForURL(/\/checkout\/pay\//)
    const m = main(page)
    await expect(page.getByRole('heading', { name: 'Your payment was unsuccessful' })).toBeVisible()
    await expect(m.getByText(/^You have not been charged\./)).toBeVisible()
    await expect(m.getByText('Declined by the card issuer')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()
    // No test controls once the attempt is over.
    await expect(testPanel(page)).toHaveCount(0)
    await check(page)

    await page.getByRole('button', { name: 'Choose another payment method' }).click()
    await expect(page.getByRole('heading', { name: 'Choose another payment method' })).toBeFocused()
    // Cash on delivery is offered too, with its fee in the summary while it is chosen.
    await page.getByRole('radio', { name: 'Cash on delivery' }).check()
    await expect(page.getByRole('complementary', { name: 'Your order' })).toContainText('Cash on delivery fee')
    await expect(page.getByRole('button', { name: 'Place order' })).toBeVisible()
    await page.getByRole('radio', { name: 'UPI' }).check()
    await m.getByLabel('UPI ID').fill('meera@okhdfcbank')
    await page.getByRole('button', { name: 'Pay ₹1,199' }).click()

    await expect(page.getByRole('heading', { name: 'Approve the payment in your UPI app' })).toBeVisible()
    await testPanel(page).getByRole('button', { name: 'Approve payment' }).click()
    await expectConfirmation(page, 'Meera')
    await expect(main(page).getByText('Paid ₹1,199 by UPI')).toBeVisible()
  })

  test('cash on delivery within its limit confirms the order at once', async ({ page }) => {
    const before = await stockOf('the-oxford-shirt', 'M', 'Sage')
    const drawer = await addToBag(page, 'the-oxford-shirt', 'M', 'Sage')
    await goToCheckout(page, drawer)
    await fillContactAndAddress(page)
    // The Oxford Shirt at ₹999 travels free; cash on delivery adds its ₹49 fee (STITCHFORD.md §5).
    await page.getByRole('radio', { name: 'Cash on delivery' }).check()
    await expect(main(page).getByText(/^Please keep ₹1,048 ready for the courier\./)).toBeVisible()
    await expect(placeButton(page)).toHaveText('Place order')
    await placeButton(page).click()

    await expectConfirmation(page, 'Meera')
    const c = main(page)
    await expect(c.getByText('Pay ₹1,048 on delivery')).toBeVisible()
    await expect(c.getByText('Cash on delivery, including the ₹49 fee. Please keep the amount ready for the courier.')).toBeVisible()
    await expect(c.getByText('Payable in cash on delivery')).toBeVisible()
    expect(await stockOf('the-oxford-shirt', 'M', 'Sage')).toBe(before - 1)
    // WhatsApp updates were not chosen, so the page offers them.
    const whatsapp = page.getByRole('region', { name: 'Delivery updates on WhatsApp' })
    await whatsapp.getByRole('button', { name: 'Send updates on WhatsApp' }).click()
    await expect(whatsapp.getByRole('status')).toHaveText('We will send your tracking number and delivery code to +91 99000 12345 on WhatsApp.')
    await check(page)

    // Out for delivery before its date: the page names one day, and offers the updates still to come, since the tracking number has been sent.
    const number = new URL(page.url()).pathname.split('/').at(-1)!
    const [order] = await db<{ id: string }[]>`update orders set status = 'out_for_delivery', whatsapp_updates = false where number = ${number} returning id`
    await db`insert into shipments (order_id, carrier, awb, events) values (${order!.id}, 'Delhivery', ${`77${Date.now()}`},
      ${db.json([{ at: new Date(Date.now() - 60_000).toISOString(), label: 'Dispatched with Delhivery', location: 'Mumbai' }, { at: new Date().toISOString(), label: 'Out for delivery', location: 'Mumbai' }])})`
    await page.reload()
    await expect(c.getByText('Arrives today', { exact: true })).toBeVisible()
    await expect(c.getByText('Delivery, arrives today', { exact: true })).toBeVisible()
    await expect(whatsapp.getByRole('status')).toHaveText('We will send further delivery updates to +91 99000 12345 by SMS. You can choose to receive updates on WhatsApp instead.')
    await whatsapp.getByRole('button', { name: 'Send updates on WhatsApp' }).click()
    await expect(whatsapp.getByRole('status')).toHaveText('We will send further delivery updates to +91 99000 12345 on WhatsApp.')
    await expectProfessionalCopy(page)
  })

  test.describe('with the limits lowered in the office', () => {
    // UPI to ₹1,500 and cash on delivery to ₹1,000, so one or two shirts reach them.
    test.beforeAll(async ({ browser }) => {
      await setPolicies(browser, { 'Maximum UPI payment': '1,500', 'Maximum cash on delivery order': '1,000' })
    })
    test.afterAll(async ({ browser }) => {
      await restorePolicies(browser)
    })

    test('cash on delivery is shown unavailable above its limit, and UPI above its own', async ({ page }) => {
      // An empty bag has nothing to check out.
      await page.goto('/checkout')
      await page.waitForURL(/\/bag$/)

      const drawer = await addToBag(page, 'the-linen-shirt', 'S', 'Olive')
      // "Pay with UPI" in the bag opens the checkout with UPI chosen.
      await goToCheckout(page, drawer, 'Pay with UPI')
      expect(page.url()).toContain('pay=upi')
      const m = main(page)
      await expect(page.getByRole('radio', { name: 'UPI' })).toBeChecked()
      await expect(page.getByRole('radio', { name: 'Cash on delivery' })).toBeDisabled()
      // Unavailable reads as such without colour: a dashed ring, as on the Checkout board.
      await expect(page.getByRole('radio', { name: 'Cash on delivery' })).toHaveCSS('border-top-style', 'dashed')
      await expect(m.getByText('Not available on orders above ₹1,000', { exact: true })).toBeVisible()
      // Whatever the limits, EMI is not offered (STITCHFORD.md §5).
      await expect(page.getByRole('radio', { name: 'EMI' })).toHaveCount(0)
      await expect(placeButton(page)).toHaveText('Pay ₹1,199')

      // Net banking asks for the bank here, and its details go to the payment partner's page.
      await page.getByRole('radio', { name: 'Net banking' }).check()
      await expect(m.getByLabel('Bank', { exact: true })).toBeVisible()
      // At 320 px the page still fits the screen, header included.
      const size = page.viewportSize()!
      await page.setViewportSize({ width: 320, height: 700 })
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
      await page.setViewportSize(size)
      await expect(m.getByText(/our payment partner’s secure page to sign in to your bank and approve the payment/).filter({ visible: true })).toBeVisible()
      await check(page)

      // Two shirts, ₹1,799 with the offer, are above the UPI limit: UPI is shown unavailable with the reason.
      await page.goto('/bag')
      const increase = main(page).getByRole('button', { name: 'Increase quantity of the Linen Shirt' })
      await expect(async () => {
        await increase.click()
        await expect(main(page).getByText('₹2,398').first()).toBeVisible({ timeout: 2000 })
      }).toPass({ timeout: 30_000 })
      await page.goto('/checkout')
      await expect(page.getByRole('radio', { name: 'UPI' })).toBeDisabled()
      await expect(main(page).getByText('Not available on orders above ₹1,500', { exact: true })).toBeVisible()
      await expect(page.getByRole('radio', { name: 'Credit or debit card' })).toBeChecked()
      await expect(placeButton(page)).toHaveText('Pay ₹1,799')
    })

    test('net banking: the totals agree from bag to payment, and a cancelled payment takes nothing', async ({ page }) => {
      const drawer = await addToBag(page, 'the-linen-shirt', 'L')
      // The bag's total and GST, as the checkout and the payment page must repeat them; no EMI line (STITCHFORD.md §5).
      const gst = (await drawer.getByText(/^Includes GST of ₹[\d,]+$/).textContent())!.trim()
      await expect(drawer.getByText(/EMI/)).toHaveCount(0)
      await expect(drawer.getByText('₹1,199').first()).toBeVisible()
      await goToCheckout(page, drawer)
      const phone = (page.viewportSize()?.width ?? 1440) < 1080
      if (phone) await page.getByRole('button', { name: /Show order summary/ }).click()
      const checkoutSummary = phone ? page.locator('#co-summary-phone') : page.getByRole('complementary', { name: 'Your order' })
      await expect(checkoutSummary.getByText(gst, { exact: true })).toBeVisible()
      await expect(checkoutSummary.getByText(/EMI/)).toHaveCount(0)
      await fillContactAndAddress(page)
      const m = main(page)

      // Rings are ink as on the Checkout board (dashed only when unavailable), and the chosen payment method is named in 600.
      const ink = 'rgb(18, 24, 22)'
      await expect(page.getByRole('radio', { name: 'Credit or debit card' })).toHaveCSS('border-top-color', ink)
      await expect(page.getByRole('radio', { name: /^Standard delivery/ })).toHaveCSS('border-top-color', ink)
      await page.getByRole('radio', { name: 'Net banking' }).check()
      await expect(page.locator('#co-pm-netbanking-title > span')).toHaveCSS('font-weight', '600')
      await expect(page.locator('#co-pm-card-title > span')).toHaveCSS('font-weight', '500')
      await m.getByLabel('Bank', { exact: true }).selectOption('ICICI Bank')
      await check(page)
      await placeButton(page).click()

      // The payment partner's page: the bank approves or not.
      await page.waitForURL(/\/pay\/test\//)
      await expect(page.getByRole('heading', { name: 'Net banking' })).toBeVisible()
      await expect(main(page).getByText('₹1,199').first()).toBeVisible()
      await main(page).getByRole('button', { name: 'Cancel payment' }).click()

      // Back on the payment page: nothing taken, and the same total and GST as the bag.
      await page.waitForURL(/\/checkout\/pay\//)
      await expect(page.getByRole('heading', { name: 'Your payment was unsuccessful' })).toBeVisible()
      await expect(main(page).getByText('Net banking', { exact: true })).toBeVisible()
      const summary = page.getByRole('complementary', { name: 'Your order' })
      await expect(summary.getByText(gst, { exact: true })).toBeVisible()
      await expect(summary.getByText('₹1,199').first()).toBeVisible()
      await check(page)
    })
  })

  test('a remembered PIN code fills in the address; one in another state is shown by the field', async ({ page }) => {
    const drawer = await addToBag(page, 'the-poplin-shirt', 'S')
    // A PIN code checked on a product page is remembered in this browser and fills in the address.
    await page.evaluate(() => window.localStorage.setItem('stitchford_pin', '110017'))
    await goToCheckout(page, drawer)
    const m = main(page)
    await expect(m.getByLabel('PIN code')).toHaveValue('110017')
    await expect(m.locator('#co-pin-place')).toHaveText('New Delhi, Delhi')
    await expect(m.getByLabel('City')).toHaveValue('New Delhi')

    // Pasted or filled in as addresses write it, the PIN code keeps its last figure.
    await m.getByLabel('PIN code').fill('400 050')
    await expect(m.getByLabel('PIN code')).toHaveValue('400050')
    await expect(m.locator('#co-pin-place')).toHaveText('Mumbai, Maharashtra')

    // An incomplete PIN code is explained on leaving the field.
    await m.getByLabel('PIN code').fill('4000')
    await m.getByLabel('Flat, house no., building').focus()
    await expect(m.getByText('Enter a 6-digit PIN code, for example 400050.')).toBeVisible()

    await fillContactAndAddress(page)
    await m.getByLabel('UPI ID').fill('meera@okhdfcbank')
    await m.getByLabel('State').selectOption({ label: 'Delhi' })
    await placeButton(page).click()

    const state = m.getByLabel('State')
    await expect(state).toBeFocused()
    await expect(state).toHaveAttribute('aria-invalid', 'true')
    await expect(m.getByText('PIN code 400050 is in Maharashtra.')).toBeVisible()
    const summary = page.getByRole('alert').filter({ hasText: 'Some details are missing or incorrect.' })
    await expect(summary).toBeVisible()
    await expect(summary.getByRole('link', { name: 'State' })).toBeVisible()
    await expect(page).toHaveURL(/\/checkout$/)
    await check(page)

    // Choosing the right state clears the error, by the field and by the button.
    await state.selectOption({ label: 'Maharashtra' })
    await expect(m.getByText('PIN code 400050 is in Maharashtra.')).toHaveCount(0)
    await expect(summary).toHaveCount(0)

    // Several fields: each leaves the list as it is corrected, and the box goes with the last.
    await m.getByLabel('Full name').fill('')
    await m.getByLabel('Mobile number').fill('98')
    await placeButton(page).click()
    await expect(summary.getByRole('link')).toHaveText(['Mobile number', 'Full name'])
    await m.getByLabel('Mobile number').fill(GUEST.mobile)
    await expect(summary.getByRole('link')).toHaveText(['Full name'])
    await m.getByLabel('Full name').fill('Meera Iyer')
    await expect(summary).toHaveCount(0)
  })

  test('a signed-in customer finds her details filled in', async ({ page }) => {
    // Start from no codes, so the code read back is the one this test asks for.
    await db`delete from otp_challenges where mobile = ${ANANYA.e164}`
    await db`delete from outbox where recipient = ${ANANYA.e164} and template = 'sign-in-code'`
    const drawer = await addToBag(page, 'the-denim-shirt', 'S')
    await goToCheckout(page, drawer)
    const m = main(page)
    await expect(m.getByLabel('Mobile number')).toHaveValue('')

    await page.getByRole('button', { name: 'Sign in' }).click()
    const signIn = page.getByRole('dialog', { name: 'Sign in or create an account' })
    await signIn.getByLabel('Mobile number').fill(ANANYA.typed)
    await signIn.getByRole('button', { name: 'Send code' }).click()
    await signIn.getByLabel('6-digit code').fill(await latestCode(ANANYA.e164))
    await signIn.getByRole('button', { name: 'Verify and sign in' }).click()
    await expect(signIn).toBeHidden()

    await expect(m.getByText('Signed in as Ananya')).toBeVisible()
    await expect(m.getByLabel('Mobile number')).toHaveValue(ANANYA.typed)
    await expect(m.getByLabel('Email address')).toHaveValue('ananya.rao@gmail.com')
    await expect(m.getByLabel('Full name')).toHaveValue('Ananya Rao')
    await expect(m.getByLabel('PIN code')).toHaveValue('400050')
    await expect(m.locator('#co-pin-place')).toHaveText(ADDRESS.place)
    await expect(m.getByLabel('Flat, house no., building')).toHaveValue('Flat 12B, Sea Breeze Apartments')
    await expect(m.getByLabel('Landmark')).toHaveValue('Opposite Otters Club')
    await expect(m.getByLabel('City')).toHaveValue('Mumbai')
    await expect(m.getByLabel('State')).toHaveValue('27')
    // Express delivery is switched off to start with (STITCHFORD.md §5): not offered, even in Mumbai.
    await expect(page.getByRole('radio', { name: 'Standard delivery' })).toBeChecked()
    await expect(page.getByRole('radio', { name: /^Express delivery/ })).toHaveCount(0)
    await expect(page.getByRole('group', { name: 'Delivery method' })).not.toContainText(/express|next day/i)
    await expect(page.getByRole('button', { name: 'Sign in' })).toHaveCount(0)
    await check(page)
  })

  test('a UPI request that runs out of time can be tried again', async ({ page }) => {
    const drawer = await addToBag(page, 'the-pinstripe-shirt', 'XL')
    await goToCheckout(page, drawer)
    await fillContactAndAddress(page)
    await main(page).getByLabel('UPI ID').fill('meera@okhdfcbank')
    await placeButton(page).click()
    await page.waitForURL(/\/checkout\/pay\//)
    await expect(page.getByRole('heading', { name: 'Approve the payment in your UPI app' })).toBeVisible()

    // The bank's time to approve passes; the page finds out on its next check.
    const paymentId = page.url().split('/').pop()!
    await db`update payments set expires_at = now() - interval '1 minute' where id = ${paymentId}`
    const heading = page.getByRole('heading', { name: 'This payment request has expired' })
    await expect(heading).toBeVisible({ timeout: 15_000 })
    await expect(heading).toBeFocused()
    await expect(main(page).getByText('You have not been charged. Please try again or choose another payment method.')).toBeVisible()
    await expect(testPanel(page)).toHaveCount(0)
    await check(page)

    // A reload says the same.
    await page.reload()
    await expect(heading).toBeVisible()

    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(page.getByRole('heading', { name: 'Approve the payment in your UPI app' })).toBeVisible()
    expect(page.url()).not.toContain(paymentId)
    await testPanel(page).getByRole('button', { name: 'Approve payment' }).click()
    await expectConfirmation(page, 'Meera')
  })

  test('going back from a UPI request to pay by card replaces the earlier order', async ({ page }) => {
    const before = await stockOf('the-striped-cuban', 'L')
    const drawer = await addToBag(page, 'the-striped-cuban', 'L')
    await goToCheckout(page, drawer)
    await fillContactAndAddress(page)
    await main(page).getByLabel('UPI ID').fill('meera@okhdfcbank')
    await placeButton(page).click()
    await page.waitForURL(/\/checkout\/pay\//)
    await expect(page.getByRole('heading', { name: 'Approve the payment in your UPI app' })).toBeVisible()
    const upiPage = page.url()

    // The shopper goes back and pays by card instead: the items are held once, not twice.
    await page.goBack()
    await page.waitForURL(/\/checkout$/)
    await page.getByRole('radio', { name: 'Credit or debit card' }).check()
    await placeButton(page).click()
    await page.waitForURL(/\/pay\/test\//)
    expect(await stockOf('the-striped-cuban', 'L')).toBe(before - 1)

    // The UPI request left open is withdrawn, so approving it later cannot charge twice.
    await page.goto(upiPage)
    await expect(page.getByRole('heading', { name: 'This order has been replaced' })).toBeVisible()
    await expect(testPanel(page)).toHaveCount(0)
    await check(page)
    // Its new order is named, and opens where it stands: at its payment.
    const [newer] = await db<{ number: string; payment: string }[]>`select o.number, p.id as payment from orders o join payments p on p.order_id = o.id where p.method = 'card' order by o.created_at desc limit 1`
    await expect(main(page).getByText(`Your new order is ${newer!.number}.`)).toBeVisible()
    await page.getByRole('link', { name: 'View your new order' }).click()
    await page.waitForURL(`**/checkout/pay/${newer!.payment}`)
  })

  test('a payment page left open in another tab opens the confirmation once the order is paid for', async ({ page, context }) => {
    const drawer = await addToBag(page, 'the-pinstripe-shirt', 'XL')
    await goToCheckout(page, drawer)
    await fillContactAndAddress(page)
    await main(page).getByLabel('UPI ID').fill('meera@okhdfcbank')
    await placeButton(page).click()
    await page.waitForURL(/\/checkout\/pay\//)
    await testPanel(page).getByRole('button', { name: 'Decline payment' }).click()
    const unsuccessful = { name: 'Your payment was unsuccessful' }
    await expect(page.getByRole('heading', unsuccessful)).toBeVisible()

    // Two more tabs of the same payment; the order is paid for in the second.
    const [second, third] = [await context.newPage(), await context.newPage()]
    for (const tab of [second, third]) {
      await tab.goto(page.url())
      await expect(tab.getByRole('heading', unsuccessful)).toBeVisible()
    }
    await expect(async () => {
      await second.getByRole('button', { name: 'Try again' }).click()
      await expect(second.getByRole('heading', { name: 'Approve the payment in your UPI app' })).toBeVisible({ timeout: 5_000 })
    }).toPass()
    await testPanel(second).getByRole('button', { name: 'Approve payment' }).click()
    const number = await expectConfirmation(second, 'Meera')

    // The first asks to try again; the third is only looked at again.
    await page.getByRole('button', { name: 'Try again' }).click()
    expect(await expectConfirmation(page, 'Meera')).toBe(number)
    await third.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    expect(await expectConfirmation(third, 'Meera')).toBe(number)
    await second.close()
    await third.close()
  })

  test('a cash on delivery order whose answer is lost opens its confirmation when it is asked for again', async ({ page }) => {
    const before = await stockOf('the-pinstripe-shirt', 'XL')
    const drawer = await addToBag(page, 'the-pinstripe-shirt', 'XL')
    await goToCheckout(page, drawer)
    await fillContactAndAddress(page)
    await page.getByRole('radio', { name: 'Cash on delivery' }).check()

    // The order reaches the shop, and the connection is lost before the answer comes back.
    let lost = 0
    await page.route(/\/checkout$/, async (route) => {
      if (route.request().method() !== 'POST' || lost) return route.fallback()
      lost += 1
      await route.fetch()
      await route.abort('connectionreset')
    })
    await placeButton(page).click()
    const problem = main(page).getByRole('alert').filter({ hasText: 'The connection was lost before we could confirm your order.' })
    await expect(problem).toBeVisible()
    await expect(problem).toContainText('If your order has already been placed, its confirmation will open.')
    expect(await stockOf('the-pinstripe-shirt', 'XL')).toBe(before - 1)
    await check(page)

    await placeButton(page).click()
    const number = await expectConfirmation(page, 'Meera')
    expect(await stockOf('the-pinstripe-shirt', 'XL')).toBe(before - 1)
    const [placed] = await db`select count(*)::int as orders from orders o where o.session_id = (select session_id from orders where number = ${number})`
    expect(placed!.orders).toBe(1)

    // Checkout opened again instead leads to the bag, with nothing in it, which names the order.
    await page.goto('/checkout')
    await page.waitForURL(/\/bag$/)
    await expect(main(page).getByText(`Your order ${number} has been placed.`)).toBeVisible()
    await check(page)
    await main(page).getByRole('link', { name: 'View order' }).click()
    expect(await expectConfirmation(page, 'Meera')).toBe(number)
  })

  test('a guest who creates an account from the confirmation keeps the order', async ({ page }) => {
    const shopper = { ...GUEST, mobile: '91234 56789' }
    const e164 = '+919123456789'
    await db`delete from otp_challenges where mobile = ${e164}`
    await db`delete from outbox where recipient = ${e164} and template = 'sign-in-code'`
    const drawer = await addToBag(page, 'the-chambray-shirt', 'M')
    await goToCheckout(page, drawer)
    await fillContactAndAddress(page, shopper)
    await page.getByRole('radio', { name: 'Cash on delivery' }).check()
    await placeButton(page).click()
    const number = await expectConfirmation(page, 'Meera')
    await expect(main(page).getByText(/Create an account with \+91 91234 56789 to view this order at any time/)).toBeVisible()

    await page.getByRole('link', { name: 'Create an account' }).click()
    await page.waitForURL(/\/sign-in/)
    // The order's own number is filled in, and is not in the page's address.
    const form = main(page)
    await expect(form.getByLabel('Mobile number')).toHaveValue(shopper.mobile)
    expect(page.url()).not.toContain('91234')
    await form.getByRole('button', { name: 'Send code' }).click()
    await form.getByLabel('6-digit code').fill(await latestCode(e164))
    await form.getByRole('button', { name: 'Verify and sign in' }).click()
    await page.waitForURL(/\/account/)

    // Signed in, the confirmation is still there, now with tracking in the account.
    await page.goto(`/order/${number}`)
    await expect(page.getByRole('heading', { level: 1, name: 'Thank you, Meera' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Track your order' })).toHaveAttribute('href', `/account/orders/${number}`)
    await expect(page.getByRole('link', { name: 'Create an account' })).toHaveCount(0)
  })

  test('payment, gateway and order pages for unknown payments and orders are the 404 page', async ({ page }) => {
    const id = '00000000-0000-4000-8000-000000000000'
    for (const path of [`/checkout/pay/${id}`, `/pay/test/${id}`, '/order/SF-9999', '/order/not-an-order']) {
      await page.goto(path)
      await expectNotFound(page)
    }
  })
})

/*
 * The money rules (STITCHFORD.md §5) as a shopper meets them: free standard delivery from ₹999 of
 * shirts and ₹79 below, said in the bag with how much more makes it free; cash on delivery's ₹49
 * fee, added only when cash is chosen; and a fee changed in the office reaching the next order.
 */
test.describe('delivery and cash on delivery fees', () => {
  /** The order summary in view: beside the form from 1080 px, behind "Show order summary" below. */
  async function checkoutSummary(page: Page): Promise<Locator> {
    const toggle = page.getByRole('button', { name: 'Show order summary' })
    if (await toggle.isVisible()) await toggle.click()
    return page.getByRole('region', { name: 'Order summary' }).filter({ visible: true })
  }

  /** The line about free delivery, said where a screen reader hears it change (offers have a line of their own beside it). */
  const deliveryLine = (summary: Locator) => summary.locator('p[aria-live="polite"][aria-atomic="true"]').filter({ hasText: 'free delivery' })

  test('the bag says how much more makes delivery free, and drops the fee once it is reached', async ({ page }) => {
    // The Cuban Collar Shirt at ₹699: ₹79 for delivery below ₹999.
    const drawer = await addToBag(page, 'the-cuban-collar-shirt', 'M', 'Ecru')
    const summary = drawer.getByRole('region', { name: 'Order summary' })
    await expect(summary).toContainText('Delivery₹79')
    await expect(summary).toContainText('Total₹778')
    await expect(deliveryLine(summary)).toHaveText('Add ₹300 more for free delivery.')
    await check(page)

    // A second one reaches ₹999: delivery is free, and the line says so to a screen reader only (the
    // row shows Free), read out whole. Once its contents change, the drawer is simply the bag.
    await drawer.getByRole('button', { name: 'Increase quantity of the Cuban Collar Shirt' }).click()
    const bagDrawer = page.getByRole('dialog', { name: /^(Added to your bag|Your bag)/ })
    await expect(bagDrawer.getByText('Quantity of the Cuban Collar Shirt in Ecru: 2')).toBeAttached()
    const after = bagDrawer.getByRole('region', { name: 'Order summary' })
    await expect(after).toContainText('DeliveryFree')
    await expect(after).toContainText('Total₹1,398')
    const freeNow = deliveryLine(after)
    await expect(freeNow).toHaveText('Your order qualifies for free delivery.')
    await expect(freeNow.locator('.visually-hidden')).toHaveText('Your order qualifies for free delivery.')

    // The bag page says the same.
    await page.goto('/bag')
    const bag = main(page).getByRole('region', { name: 'Order summary' })
    await expect(bag).toContainText('DeliveryFree')
    await main(page).getByRole('button', { name: 'Decrease quantity of the Cuban Collar Shirt' }).click()
    await expect(bag).toContainText('Delivery₹79')
    await expect(deliveryLine(bag)).toHaveText('Add ₹300 more for free delivery.')
  })

  test('checkout adds the cash on delivery fee only when cash is chosen, and the order keeps it', async ({ page }) => {
    const drawer = await addToBag(page, 'the-cuban-collar-shirt', 'L', 'Bottle green')
    await goToCheckout(page, drawer)
    await fillContactAndAddress(page)
    const m = main(page)
    // Paid online: ₹699 and ₹79 for delivery.
    await expect(page.getByRole('radio', { name: /^Standard delivery/ })).toBeChecked()
    await expect(placeButton(page)).toHaveText('Pay ₹778')
    // The choice says what cash on delivery costs before it is chosen.
    await expect(m.getByText('Pay in cash when your order arrives. A fee of ₹49 applies.')).toBeVisible()
    let summary = await checkoutSummary(page)
    await expect(summary).toContainText('Delivery, arrives')
    await expect(summary).toContainText('₹79')
    await expect(summary).not.toContainText('Cash on delivery fee')
    await expect(deliveryLine(summary)).toHaveText('Add ₹300 more for free delivery.')

    await page.getByRole('radio', { name: 'Cash on delivery' }).check()
    await expect(m.getByText(/^Please keep ₹827 ready for the courier\./)).toBeVisible()
    await expect(placeButton(page)).toHaveText('Place order')
    summary = await checkoutSummary(page)
    await expect(summary).toContainText('Cash on delivery fee₹49')
    await expect(summary).toContainText('Total₹827')

    // Back to UPI: the fee goes.
    await page.getByRole('radio', { name: 'UPI' }).check()
    await expect(placeButton(page)).toHaveText('Pay ₹778')
    await expect(summary).not.toContainText('Cash on delivery fee')
    await check(page)

    await page.getByRole('radio', { name: 'Cash on delivery' }).check()
    await placeButton(page).click()
    const number = await expectConfirmation(page, 'Meera')
    const c = main(page)
    await expect(c.getByText('Pay ₹827 on delivery')).toBeVisible()
    await expect(c.getByText('Cash on delivery, including the ₹49 fee. Please keep the amount ready for the courier.')).toBeVisible()
    const confirmed = c.getByRole('region', { name: 'Order summary' })
    await expect(confirmed).toContainText('Cash on delivery fee₹49')
    await expect(confirmed).toContainText('Total₹827')
    const [order] = await db<{ delivery_fee: number; cod_fee: number; cod_fee_tax: number; total: number }[]>`
      select delivery_fee, cod_fee, cod_fee_tax, total from orders where number = ${number}`
    expect(order).toEqual({ delivery_fee: 79_00, cod_fee: 49_00, cod_fee_tax: 2_33, total: 827_00 })
    // The text message asks for the amount with its fees.
    const [message] = await db<{ body: string }[]>`
      select body from outbox where template = 'order-confirmed' and body like ${`%${number}%`} order by created_at desc limit 1`
    expect(message!.body).toContain('The total is ₹827, including ₹79 for delivery and ₹49 for cash on delivery. Please keep this amount ready in cash for the courier.')
  })

  test.describe('with the fees changed in the office', () => {
    test.beforeAll(async ({ browser }) => {
      await setPolicies(browser, { 'Standard delivery fee': '99', 'Free standard delivery from': '1,499' }, { 'Express delivery': 'Offered' })
    })
    test.afterAll(async ({ browser }) => {
      await restorePolicies(browser)
    })

    test('a new order is charged the fees set, and express is offered once it is switched on', async ({ page }) => {
      // The Linen Shirt at ₹1,199: below the new ₹1,499, so ₹99 for delivery.
      const drawer = await addToBag(page, 'the-linen-shirt', 'M', 'Sand')
      const summary = drawer.getByRole('region', { name: 'Order summary' })
      await expect(summary).toContainText('Delivery₹99')
      await expect(deliveryLine(summary)).toHaveText('Add ₹300 more for free delivery.')
      await goToCheckout(page, drawer)
      await fillContactAndAddress(page)
      await expect(placeButton(page)).toHaveText('Pay ₹1,298')
      // Express, switched on, is offered in Mumbai at its starting ₹149, with the day it arrives.
      const express = page.getByRole('radio', { name: /^Express delivery/ })
      await expect(express).toBeVisible()
      await expect(page.getByRole('group', { name: 'Delivery method' })).toContainText('₹149')
      await express.check()
      await expect(placeButton(page)).toHaveText('Pay ₹1,348')
      await page.getByRole('radio', { name: /^Standard delivery/ }).check()
      await page.getByRole('radio', { name: 'Credit or debit card' }).check()
      await placeButton(page).click()
      await page.waitForURL(/\/pay\/test\//)
      const [order] = await db<{ delivery_fee: number; total: number }[]>`
        select delivery_fee, total from orders where email = ${GUEST.email} order by created_at desc limit 1`
      expect(order).toEqual({ delivery_fee: 99_00, total: 1_298_00 })
    })

    test('back from the payment page, the checkout charges for what it shows', async ({ page }) => {
      await goToCheckout(page, await addToBag(page, 'the-linen-shirt', 'M', 'Sand'))
      await fillContactAndAddress(page)
      await page.getByRole('radio', { name: /^Express delivery/ }).check()
      await page.getByRole('radio', { name: 'Credit or debit card' }).check()
      await expect(placeButton(page)).toHaveText('Pay ₹1,348')
      await placeButton(page).click()
      await page.waitForURL(/\/pay\/test\//)
      await page.goBack()
      await expect(placeButton(page)).toBeVisible()
      await interactive(placeButton(page))
      // Whichever way it is chosen now, the choice shown, the amount and the order are the same.
      const express = await page.getByRole('radio', { name: /^Express delivery/ }).isChecked()
      const card = await page.getByRole('radio', { name: 'Credit or debit card' }).isChecked()
      await expect(placeButton(page)).toHaveText(express ? 'Pay ₹1,348' : 'Pay ₹1,298')
      await placeButton(page).click()
      await page.waitForURL(/\/pay\/test\//)
      const [order] = await db<{ delivery_method: string; total: number; payment_method: string }[]>`
        select delivery_method, total, payment_method from orders where email = ${GUEST.email} order by created_at desc limit 1`
      expect(order).toEqual({ delivery_method: express ? 'express' : 'standard', total: express ? 1_348_00 : 1_298_00, payment_method: card ? 'card' : 'upi' })
    })
  })
})
