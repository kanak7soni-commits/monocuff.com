import AxeBuilder from '@axe-core/playwright'
import { expect, test, tick, type Page } from './base'
import { deliveredOrder, newCustomer, signInCustomer } from './customers'
import { db } from './db'
import { cutFrames, dayIn2026, expectProfessionalCopy, forgetSignInCodeLimits, latestCode, sheetsOf } from './helpers'

/*
 * The account (Account board), an order, a return (ReturnRequest board), details and addresses,
 * the GST tax invoice and guest order tracking, at 1440 px (desktop project) and 390 px (phone
 * project). Ananya Rao's seeded orders: SF-0396 on its way with Delhivery (delivery code 4821),
 * SF-0371 delivered on 6 October with the Madras Check Shirt already refunded (RT-0119) and the
 * Seersucker Shirt still returnable (neither is made any more), and two earlier orders whose
 * return window has closed. Both projects share one database, so each test
 * puts back what it changes before it starts.
 */

// The whole run signs in from one address; each test starts clear of the hourly limits for it.
test.beforeEach(forgetSignInCodeLimits)

const ANANYA = { typed: '98200 41873', e164: '+919820041873' }
const KABIR = { typed: '98110 27364', e164: '+919811027364' }

/** SF-0371 was delivered at 1.22 pm on 6 October; returns close 15 days later (STITCHFORD.md §5). */
const MC0371_DELIVERED = '2026-10-06T13:22:00+05:30'
const MC0371_RETURNS_CLOSE = Date.parse('2026-10-21T13:22:00+05:30')
/** RT-0119's refund is shown at the top of the account until it is due to arrive. */
const RT0119_SHOWN_UNTIL = Date.parse('2026-11-02T23:59:59+05:30')

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const main = (page: Page) => page.getByRole('main')

async function axe(page: Page) {
  // Next.js streams a page's title: on the page a Server Action draws again (Decline payment,
  // Request pickup), the old <title> is taken away and the new one arrives a moment later (about
  // 300 ms, measured). axe waits for it, so it judges the page and not that moment; a page with no
  // title at all still fails here.
  await expect(page).toHaveTitle(/\S/)
  // A title streams in just after a client-side navigation: check the page once it has settled.
  await expect(page).not.toHaveTitle('')
  // So does an order's heading, a moment after what it is about when the machine is busy.
  await expect(page.getByRole('heading', { level: 1 }).filter({ visible: true })).toHaveCount(1)
  // @axe-core/playwright types its Page against an older Playwright; the object is the same.
  const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).analyze()
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
}

async function check(page: Page) {
  await expectProfessionalCopy(page)
  await axe(page)
}

/** Signs in on the /sign-in page the browser is on (or opens it with `next`), with a code by SMS. */
async function signIn(page: Page, who: { typed: string; e164: string }, next?: string) {
  await db`delete from otp_challenges where mobile = ${who.e164}`
  if (next) await page.goto(`/sign-in?next=${encodeURIComponent(next)}`)
  const form = main(page)
  await form.getByLabel('Mobile number').fill(who.typed)
  await form.getByRole('button', { name: 'Send code' }).click()
  // The code step shows once the code has been sent; only then is the newest code in the outbox this one.
  const code = form.getByLabel('6-digit code')
  await expect(code).toBeVisible()
  await code.fill(await latestCode(who.e164))
  await form.getByRole('button', { name: 'Verify and sign in' }).click()
  if (next) await expect(page).toHaveURL(new RegExp(`${escape(next)}$`))
}

/**
 * SF-0371 as seeded: only RT-0119 against it, delivered on 6 October. `deliveredDaysAgo` moves
 * the delivery closer, so a return can be requested once the real 15 days have passed.
 */
async function resetMC0371(deliveredDaysAgo?: number) {
  const [order] = await db<{ id: string }[]>`select id from orders where number = 'SF-0371'`
  await db`delete from returns where order_id = ${order!.id} and number <> 'RT-0119'`
  const delivered = deliveredDaysAgo === undefined ? new Date(MC0371_DELIVERED) : new Date(Date.now() - deliveredDaysAgo * 86_400_000)
  const shipped = new Date(delivered.getTime() - 3 * 86_400_000 + 4 * 3_600_000)
  const events = [
    { at: shipped.toISOString(), label: 'Dispatched with Delhivery' },
    { at: delivered.toISOString(), label: 'Delivered', location: 'Bandra West, Mumbai' },
  ]
  await db`update shipments set events = ${db.json(events)} where order_id = ${order!.id}`
}

/** Ananya's details, consent and addresses as seeded. */
async function resetAnanya() {
  const [user] = await db<{ id: string }[]>`select id from users where mobile = ${ANANYA.e164}`
  await db`update users set name = 'Ananya Rao', email = 'ananya.rao@gmail.com', marketing_whatsapp_consent_at = null, marketing_email_consent_at = null where id = ${user!.id}`
  await db`delete from newsletter_subscribers where email in ('ananya.rao@gmail.com', 'ananya.roa@gmail.com')`
  await db`delete from addresses where user_id = ${user!.id} and pin <> '400050'`
  await db`update addresses set is_default = true where user_id = ${user!.id}`
}

test.describe('Orders & returns', () => {
  test('signed out, the account asks to sign in and shows the order on its way', async ({ page }) => {
    await resetMC0371()
    // The account is where signing in leads by default, so the address needs no return path.
    await page.goto('/account')
    await expect(page).toHaveURL(/\/sign-in$/)
    await signIn(page, ANANYA)
    await expect(page).toHaveURL(/\/account$/)
    await expect(page).toHaveTitle('Orders & returns | Stitchford')
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/)

    await expect(page.getByRole('heading', { level: 1, name: 'Hello, Ananya' })).toBeVisible()
    await expect(main(page).getByText('Signed in as +91 98200 41873')).toBeVisible()
    const nav = page.getByRole('navigation', { name: 'Your account' })
    await expect(nav.getByRole('link', { name: 'Orders & returns' })).toHaveAttribute('aria-current', 'page')
    await expect(nav.getByRole('link', { name: 'Addresses' })).toHaveAttribute('href', '/account/addresses')
    await expect(nav.getByRole('link', { name: 'Account details' })).toHaveAttribute('href', '/account/details')
    await expect(nav.getByRole('link', { name: /^Wishlist/ })).toHaveAttribute('href', '/wishlist')
    await expect(nav.getByRole('button', { name: 'Sign out' })).toBeVisible()

    // The order on its way: carrier and AWB, the tracking steps, the item and the delivery code.
    const current = main(page).getByRole('region', { name: /^Order SF-0396, placed 21 October/ })
    await expect(current).toContainText('Dispatched with Delhivery, AWB 77312045881')
    await expect(current).toContainText('Arrived at the Mumbai hub')
    await expect(current).toContainText('The Denim Shirt')
    await expect(current).toContainText('Indigo, size L (42)')
    await expect(current).toContainText('Your delivery code is 4821')
    await expect(current.getByRole('link', { name: 'Download GST invoice' })).toHaveAttribute('href', '/invoice/SF-0396')

    // The refund on its way, until it is due.
    if (Date.now() <= RT0119_SHOWN_UNTIL) {
      const refund = main(page).getByRole('region', { name: 'Your refund has been issued' })
      await expect(refund).toContainText('Return RT-0119 from order SF-0371')
      await expect(refund).toContainText('We have refunded ₹949 for the Madras Check Shirt. It will reach your card ending 4417 by 2 November.')
    }

    // Previous orders, with returns while the window is open, and no repairs after it (STITCHFORD.md §8).
    const earlier = main(page).getByRole('table', { name: 'Previous orders' })
    for (const number of ['SF-0371', 'SF-0322', 'SF-0287']) {
      await expect(earlier.getByRole('link', { name: number, exact: true })).toHaveAttribute('href', `/account/orders/${number}`)
    }
    await expect(earlier.getByRole('link', { name: 'Download GST invoice for order SF-0322' })).toHaveAttribute('href', '/invoice/SF-0322')
    await expect(earlier.getByRole('link', { name: /repair/i })).toHaveCount(0)
    // No Fittings and repairs section: Stitchford offers no fittings, alterations or repairs.
    await expect(main(page).getByRole('heading', { name: /fittings|alterations|repair/i })).toHaveCount(0)
    await expect(main(page).getByRole('link', { name: /Book a (fitting|repair)/ })).toHaveCount(0)
    if (Date.now() < MC0371_RETURNS_CLOSE) {
      await expect(earlier.getByRole('link', { name: 'Return the Seersucker Shirt' })).toHaveAttribute('href', '/account/orders/SF-0371/return')
      await expect(earlier).toContainText('Returns accepted until 21 October')
    }
    await check(page)

    // The order itself.
    await current.getByRole('link', { name: 'Order details' }).click()
    await expect(page).toHaveURL(/\/account\/orders\/SF-0396$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Order SF-0396' })).toBeVisible()
    await expect(main(page).getByText('Placed on Wednesday 21 October')).toBeVisible()
    const status = main(page).getByRole('region').filter({ has: page.getByRole('heading', { name: 'Tracking updates' }) })
    await expect(status).toContainText('Dispatched with Delhivery, AWB 77312045881')
    await expect(status).toContainText('Your delivery code is 4821')
    const summary = main(page).getByRole('region', { name: 'Order summary' })
    await expect(summary).toContainText('The Denim Shirt')
    await expect(summary).toContainText('₹1,149')
    await expect(summary).toContainText('Includes GST of ₹55')
    await expect(main(page)).toContainText('Flat 12B, Sea Breeze Apartments')
    await expect(main(page)).toContainText('Paid ₹1,149 by UPI')
    await expect(main(page)).toContainText('Invoice SF/2026-27/0396')
    // Returns open once the order arrives.
    await expect(main(page)).toContainText('Once your order arrives, you can request a return or exchange here.')
    await check(page)

    // The GST tax invoice.
    await status.getByRole('link', { name: 'Download GST invoice' }).click()
    await expect(page).toHaveURL(/\/invoice\/SF-0396$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Tax invoice' })).toBeVisible()
    await expect(page).toHaveTitle('Tax invoice for order SF-0396 | Stitchford')
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/)
    // No shop header or footer: the page is the document.
    await expect(page.getByRole('banner')).toHaveCount(0)
    await expect(page.getByRole('contentinfo')).toHaveCount(0)
    const invoice = page.getByRole('article', { name: 'Tax invoice' })
    await expect(invoice).toContainText('Stitchford Clothing Private Limited')
    await expect(invoice).toContainText('GSTIN 27ABCDE1234F1Z5')
    await expect(invoice).toContainText('SF/2026-27/0396')
    await expect(invoice).toContainText('Maharashtra, code 27')
    const items = invoice.getByRole('table', { name: 'Items, taxable value and GST' })
    await expect(items.getByRole('columnheader', { name: 'HSN/SAC' })).toBeVisible()
    await expect(items.getByRole('columnheader', { name: 'CGST' })).toBeVisible()
    await expect(items.getByRole('columnheader', { name: 'SGST' })).toBeVisible()
    // A cotton shirt: HSN 6205, 5% GST on ₹1,094.29.
    await expect(items.getByRole('row', { name: /The Denim Shirt/ })).toContainText('6205')
    await expect(items.getByRole('row', { name: /The Denim Shirt/ })).toContainText('₹1,094.29')
    await expect(invoice).toContainText('Rupees one thousand one hundred and forty-nine only')
    await expect(invoice).toContainText('This is a computer-generated invoice')
    await expect(page.getByRole('button', { name: 'Print or save as PDF' })).toBeVisible()
    await check(page)
    // On paper: the document alone, without the page ground, on one A4 sheet with nothing cut off.
    await page.emulateMedia({ media: 'print' })
    await expect(page.getByRole('button', { name: 'Print or save as PDF' })).toBeHidden()
    await expect(invoice).toBeVisible()
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundImage)).toBe('none')
    const screenSize = page.viewportSize()!
    await page.setViewportSize({ width: 703, height: 1040 }) // A4 less the 12 mm side margins, at 96 px to the inch
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(703)
    expect((await items.boundingBox())!.width).toBeLessThanOrEqual(703)
    const pdf = await page.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true })
    expect(pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g)).toHaveLength(1)
    await page.setViewportSize(screenSize)
    await page.emulateMedia({ media: 'screen' })
    await page.getByRole('link', { name: 'Back to order SF-0396' }).click()
    await expect(page).toHaveURL(/\/account\/orders\/SF-0396$/)
  })

  test('neither the totals nor the last lines of a long invoice are divided on paper, however many rows it has', async ({ page }) => {
    test.skip(test.info().project.name === 'phone', 'The paper is the same')
    await signIn(page, ANANYA, '/invoice/SF-0396')
    const invoice = page.getByRole('article', { name: 'Tax invoice' })
    const body = invoice.locator('tbody')
    const row = await body.locator('tr').first().evaluate((element) => element.outerHTML)
    const sums = invoice.locator('dl').filter({ hasText: 'Taxable value' }).last()
    const lines = invoice.locator('footer > p')
    const torn: string[] = []
    for (const name of ['The Oxford Shirt', 'The Handloomed Double-Cuff Long Staple Cotton Sateen Dress Shirt for Evenings Out']) {
      for (let rows = 9; rows <= 27; rows += 1) {
        await body.evaluate((element, { row, rows, name }) => {
          element.innerHTML = row.repeat(rows)
          for (const cell of element.querySelectorAll('th > span:first-child')) cell.textContent = name
        }, { row, rows, name })
        const [first, last, next, end] = await sheetsOf(page, [sums.locator('dt').first(), sums.locator('dt').last(), lines.first(), lines.last()])
        if (first !== last || next !== end || !first || !next) torn.push(`${rows} rows of ${name}: totals on sheets ${first} and ${last}, last lines on ${next} and ${end}`)
      }
    }
    expect(torn).toEqual([])
  })

  test('the invoice gives the delivery fee a row of its own, with its taxable value, rate and GST', async ({ page }) => {
    // SF-0287: the Cuban Collar Shirt at ₹699 and ₹79 for delivery below ₹999 (STITCHFORD.md §5), in Maharashtra.
    await signIn(page, ANANYA, '/invoice/SF-0287')
    const invoice = page.getByRole('article', { name: 'Tax invoice' })
    const items = invoice.getByRole('table', { name: 'Items, taxable value and GST' })
    const shirt = items.getByRole('row', { name: /The Cuban Collar Shirt/ })
    await expect(shirt).toContainText('₹665.71')
    await expect(shirt).toContainText('₹699.00')
    // The fee is taxed with the goods, at their 5%: ₹75.24 and ₹1.88 each of CGST and SGST.
    const delivery = items.getByRole('row', { name: /^Delivery/ })
    await expect(delivery).toContainText('996812')
    await expect(delivery).toContainText('₹75.24')
    await expect(delivery).toContainText('2.5%')
    await expect(delivery).toContainText('₹1.88')
    await expect(delivery).toContainText('₹79.00')
    await expect(items.getByRole('row', { name: /Cash on delivery fee/ })).toHaveCount(0)
    // The rows add up to the order's total.
    await expect(invoice).toContainText('Rupees seven hundred and seventy-eight only')
    await expect(invoice.locator('dt', { hasText: /^Total$/ }).locator('xpath=following-sibling::dd')).toHaveText('₹778.00')
    await check(page)

    // The order page states the fee too.
    await page.goto('/account/orders/SF-0287')
    const summary = main(page).getByRole('region', { name: 'Order summary' })
    await expect(summary).toContainText('Delivery₹79')
    await expect(summary).toContainText('Total₹778')
    await expect(main(page)).toContainText('₹79 delivery charge')
    await expect(main(page)).toContainText('Paid ₹778 by UPI')
  })

  test('returns follow the 15-day window, and no repair is offered after it (STITCHFORD.md §8)', async ({ page }) => {
    await resetMC0371()
    await signIn(page, ANANYA, '/account/orders/SF-0322/return')
    await expect(page.getByRole('heading', { level: 1, name: 'Return items' })).toBeVisible()
    await expect(main(page)).toContainText(`Order SF-0322 was delivered on ${dayIn2026('18 August')}. The 15-day return window closed on ${dayIn2026('Wednesday 2 September')}, so`)
    await expect(main(page)).toContainText('If a manufacturing defect appears within 12 months of delivery, we will replace the item or refund you.')
    await expect(main(page).getByRole('link', { name: 'Chat with us on WhatsApp' })).toHaveAttribute('href', /^https:\/\/wa\.me\//)
    await expect(main(page).getByRole('link', { name: /repair|fitting/i })).toHaveCount(0)
    await expect(main(page)).not.toContainText(/alter or repair|alter and repair/)
    await check(page)

    await page.goto('/account/orders/SF-0371')
    await expect(page.getByRole('heading', { level: 1, name: 'Order SF-0371' })).toBeVisible()
    await expect(main(page)).toContainText('Delivered by Delhivery, AWB 77312039114')
    // A finished return names its pieces as the return card and the Account board do.
    await expect(main(page)).toContainText(`Return RT-0119: ₹949 refunded for the Madras Check Shirt on ${dayIn2026('24 October')}.`)
    if (Date.now() < MC0371_RETURNS_CLOSE) {
      await expect(main(page)).toContainText('Free returns and exchanges until Wednesday 21 October, with doorstep pickup.')
      await main(page).getByRole('link', { name: 'Return or exchange' }).click()
      await expect(page).toHaveURL(/\/account\/orders\/SF-0371\/return$/)
      await expect(main(page)).toContainText('Order SF-0371, delivered on 6 October. Returns are accepted until 21 October.')
      // The Seersucker Shirt is the one item left, so it starts chosen; the Madras Check Shirt has been refunded.
      await expect(main(page).getByRole('checkbox', { name: 'The Seersucker Shirt' })).toBeChecked()
      await expect(main(page).getByRole('checkbox', { name: 'The Madras Check Shirt' })).toBeDisabled()
      await expect(main(page)).toContainText('Returned. Refund issued on 24 October.')
    } else {
      await expect(main(page)).toContainText(`The return window closed on ${dayIn2026('Wednesday 21 October')}.`)
      await expect(main(page).getByRole('link', { name: 'Return or exchange' })).toHaveCount(0)
      await page.goto('/account/orders/SF-0371/return')
      await expect(main(page)).toContainText('The 15-day return window closed on Wednesday 21 October')
    }
    await check(page)
  })

  test('the button that requests a return stays in view on a laptop, however many items are returned', async ({ browser }) => {
    test.skip(test.info().project.name === 'phone', 'On a phone the button follows the summary')
    const customer = await newCustomer()
    const items = ['the-oxford-shirt', 'the-poplin-shirt', 'the-linen-shirt', 'the-denim-shirt'].map((slug) => ({ slug, colour: slug === 'the-denim-shirt' ? 'Indigo' : 'White', size: 'M' }))
    const { number } = await deliveredOrder(customer, items)
    const page = await signInCustomer(browser, customer, `/account/orders/${number}/return`)
    const form = main(page)
    const boxes = form.getByRole('checkbox', { name: /^The .+ Shirt/ })
    await expect(boxes).toHaveCount(4)
    for (const box of await boxes.all()) await tick(box)
    const button = form.getByRole('button', { name: 'Request pickup' })
    for (const [width, height] of [
      [1366, 633],
      [1536, 730],
      [1440, 760],
    ] as const) {
      await page.setViewportSize({ width, height })
      for (const [name, part] of [
        ['the last item', boxes.last()],
        ['the pickup dates', form.getByRole('group', { name: 'Pickup date' }).getByRole('radio').first()],
      ] as const) {
        await part.evaluate((element) => element.scrollIntoView({ block: 'center', behavior: 'instant' }))
        await expect(button, `${width} by ${height}, at ${name}`).toBeInViewport({ ratio: 1 })
      }
    }
    await page.context().close()
  })

  test('requests a return with a doorstep pickup and sees the return number', async ({ page }) => {
    // Once the real 15 days have passed, SF-0371 is moved to a delivery two days ago.
    await resetMC0371(Date.now() < MC0371_RETURNS_CLOSE - 86_400_000 ? undefined : 2)
    await signIn(page, ANANYA, '/account/orders/SF-0371/return')
    const form = main(page)
    await expect(form.getByRole('checkbox', { name: 'The Seersucker Shirt' })).toBeChecked()

    // Without a reason the request is explained by the field, which takes the focus. Presses
    // before the page is interactive do nothing, so the first one is repeated until it shows.
    const reason = form.getByRole('combobox', { name: 'Reason for return' })
    await expect(async () => {
      await form.getByRole('button', { name: 'Request pickup' }).click()
      await expect(form.getByText('Choose a reason for returning the Seersucker Shirt.')).toBeVisible({ timeout: 1000 })
    }).toPass({ timeout: 30_000 })
    await expect(reason).toBeFocused()
    await reason.selectOption('Too big')
    // The Seersucker Shirt is no longer in the shop, so it can be refunded but not exchanged.
    await expect(form.getByRole('radio', { name: /^Exchange for another size/ })).toBeDisabled()
    await expect(form.getByRole('radio', { name: /^Refund/ })).toBeChecked()
    await expect(form.getByText('This item is no longer available, so it cannot be exchanged. You can return it for a refund.')).toBeVisible()
    // As on the ReturnRequest board: "Refund or exchange" is named like the field labels above it,
    // and the chosen row carries the 2 px ink bar of every radio card.
    const label = await form.getByText('Reason for return', { exact: true }).evaluate((el) => [getComputedStyle(el).fontSize, getComputedStyle(el).fontWeight])
    const legend = form.getByRole('group', { name: 'Refund or exchange' }).locator('legend')
    expect(await legend.evaluate((el) => [getComputedStyle(el).fontSize, getComputedStyle(el).fontWeight])).toEqual(label)
    await expect(form.getByRole('radio', { name: /^Refund/ }).locator('xpath=ancestor::label/..')).toHaveCSS('box-shadow', 'rgb(18, 24, 22) 2px 0px 0px 0px inset')

    const dates = form.getByRole('group', { name: 'Pickup date' }).getByRole('radio')
    await expect(dates).toHaveCount(3)
    // Each date is a close-set choice of about 70 px, and from 1080 px the summary takes the board's 480 px.
    expect((await dates.first().locator('xpath=..').boundingBox())!.height).toBeLessThanOrEqual(72)
    if (test.info().project.name === 'desktop') {
      const summaryWidth = (await page.getByRole('complementary', { name: 'Your return' }).getByRole('region', { name: 'Return summary' }).boundingBox())!.width
      expect(summaryWidth).toBeGreaterThan(478)
      expect(summaryWidth).toBeLessThanOrEqual(480)
      expect(await cutFrames(page.getByRole('complementary', { name: 'Your return' }))).toEqual([])
    }
    await dates.nth(1).check()
    const value = (await dates.nth(1).getAttribute('value'))!
    const day = new Date(`${value}T12:00:00+05:30`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' })
    await expect(dates.nth(1)).toHaveAccessibleName(new RegExp(`^${day}`))
    const summary = page.getByRole('region', { name: 'Return summary' })
    await expect(summary).toContainText(day)
    await expect(summary).toContainText('Refund₹899')
    await expect(summary).toContainText('To your card ending 4417')
    await check(page)

    await form.getByRole('button', { name: 'Request pickup' }).click()
    const done = form.getByRole('status').filter({ hasText: 'Your pickup is booked' })
    await expect(done).toBeFocused()
    await expect(done).toContainText(new RegExp(`Your return number is RT-\\d{4}\\. A Delhivery courier will collect the Seersucker Shirt on ${escape(day)}, between 10\\sam and 6\\spm\\.`))
    const returnNumber = (await done.innerText()).match(/RT-\d{4}/)![0]
    // A return's messages go by SMS and email, though this order's updates go on WhatsApp.
    await expect(done).toContainText('We have sent the details by SMS to +91 98200 41873 and by email to ananya.rao@gmail.com.')
    // The form has given way to what was booked: the item with its refund, never worked out again from an order with nothing left.
    await expect(form.getByRole('checkbox')).toHaveCount(0)
    await expect(form.getByRole('button', { name: 'Request pickup' })).toHaveCount(0)
    await expect(summary).toContainText('The Seersucker Shirt')
    await expect(summary).toContainText('Refund₹899')
    await expect(form).not.toContainText('₹0')
    await expect(form.getByRole('region', { name: 'What happens next' })).toContainText('Please pack each item in its original bag')
    await check(page)

    // The account follows the new return.
    await done.getByRole('link', { name: 'Track your return' }).click()
    await expect(page).toHaveURL(/\/account\/orders\/SF-0371$/)
    const booked = main(page).getByRole('region', { name: 'Your pickup is booked' })
    await expect(booked).toContainText(`Return ${returnNumber} from order SF-0371`)
    await expect(booked).toContainText(`The courier will collect the Seersucker Shirt on ${day}, between 10 am and 6 pm.`)
    await expect(booked).toContainText('will then refund ₹899 to your card ending 4417')
    await expect(main(page)).toContainText('All items in this order have been returned or have a return in progress.')
    await check(page)

    // With nothing left to return, the return page says where each item has got to.
    await page.goto('/account/orders/SF-0371/return')
    await expect(main(page)).toContainText('All items in this order have been returned or have a return in progress.')
    await expect(main(page)).toContainText(`Return ${returnNumber} booked, with pickup on ${day}.`)
    await expect(main(page).getByRole('button', { name: 'Request pickup' })).toHaveCount(0)
    await expect(main(page).getByRole('link', { name: 'Back to order SF-0371' })).toHaveAttribute('href', '/account/orders/SF-0371')
    await check(page)

    await resetMC0371()
  })
})

test.describe('details and addresses', () => {
  test('changes to details and communication choices are kept', async ({ page }) => {
    await resetAnanya()
    await signIn(page, ANANYA, '/account/details')
    await expect(page.getByRole('heading', { level: 1, name: 'Account details' })).toBeVisible()
    const form = main(page)
    const name = form.getByRole('textbox', { name: 'Full name' })
    await expect(name).toHaveValue('Ananya Rao')
    await expect(form.getByRole('textbox', { name: 'Email address' })).toHaveValue('ananya.rao@gmail.com')
    await expect(form).toContainText('+91 98200 41873')
    // Consent is never on until the customer turns it on.
    const whatsapp = form.getByRole('switch', { name: 'Order updates on WhatsApp' })
    const letters = form.getByRole('switch', { name: 'Join our newsletter' })
    await expect(whatsapp).toHaveAttribute('aria-checked', 'false')
    await expect(letters).toHaveAttribute('aria-checked', 'false')
    await check(page)

    // A name too short is explained by the field.
    await expect(async () => {
      await name.fill('A')
      await form.getByRole('button', { name: 'Save changes' }).click()
      await expect(form.getByRole('alert').filter({ hasText: 'Enter your full name.' })).toBeVisible({ timeout: 1000 })
    }).toPass({ timeout: 30_000 })
    await expect(name).toBeFocused()

    await name.fill('Ananya S. Rao')
    await form.getByRole('button', { name: 'Save changes' }).click()
    await expect(form.getByRole('status').filter({ hasText: 'Your details have been saved.' })).toBeVisible()
    await whatsapp.click()
    await expect(whatsapp).toHaveAttribute('aria-checked', 'true')
    await letters.click()
    await expect(letters).toHaveAttribute('aria-checked', 'true')
    await expect(form.getByRole('status').filter({ hasText: 'You are now subscribed to our newsletter.' })).toBeAttached()

    await page.reload()
    await expect(form.getByRole('textbox', { name: 'Full name' })).toHaveValue('Ananya S. Rao')
    await expect(form.getByRole('switch', { name: 'Order updates on WhatsApp' })).toHaveAttribute('aria-checked', 'true')
    await expect(letters).toHaveAttribute('aria-checked', 'true')

    // Off and on again: the address was only typed here, so it is not marked as unsubscribed.
    await letters.click()
    await expect(form.getByRole('status').filter({ hasText: 'You have unsubscribed from our newsletter. If you still receive it, please use the unsubscribe link in the email.' })).toBeVisible()
    await letters.click()
    await expect(letters).toHaveAttribute('aria-checked', 'true')

    // The newsletter goes with the customer to a new address, but not to one that has unsubscribed, which the page says.
    const email = form.getByRole('textbox', { name: 'Email address' })
    await email.fill('ananya.roa@gmail.com')
    await form.getByRole('button', { name: 'Save changes' }).click()
    await expect(letters).toHaveAccessibleDescription(/Sent to ananya\.roa@gmail\.com\./)
    await expect(letters).toHaveAttribute('aria-checked', 'true')
    await db`insert into newsletter_subscribers (email, source, unsubscribed_at) values ('ananya.rao@gmail.com', 'footer', now())`
    await email.fill('ananya.rao@gmail.com')
    await form.getByRole('button', { name: 'Save changes' }).click()
    await expect(form.getByRole('status').filter({ hasText: 'You will no longer receive our newsletter, as this email address has been unsubscribed from it.' })).toBeVisible()
    await expect(letters).toHaveAttribute('aria-checked', 'false')
    await letters.click()
    await expect(form.getByRole('alert').filter({ hasText: 'To subscribe again, please sign in with this email address.' })).toBeVisible()
    await expect(letters).toHaveAttribute('aria-checked', 'false')
    await check(page)
    await page.goto('/account')
    await expect(page.getByRole('heading', { level: 1, name: 'Hello, Ananya' })).toBeVisible()
    await resetAnanya()
  })

  test('saved addresses are added with the PIN code, changed, made default and deleted', async ({ page }) => {
    await resetAnanya()
    await signIn(page, ANANYA, '/account/addresses')
    await expect(page.getByRole('heading', { level: 1, name: 'Addresses' })).toBeVisible()
    const list = main(page).getByRole('region', { name: 'Saved addresses' })
    await expect(list).toContainText('Flat 12B, Sea Breeze Apartments')
    await expect(list).toContainText('Default address')
    await check(page)

    await expect(async () => {
      await list.getByRole('button', { name: 'Add an address' }).click()
      await expect(page.getByRole('form', { name: 'Add an address' })).toBeVisible({ timeout: 1000 })
    }).toPass({ timeout: 30_000 })
    const form = page.getByRole('form', { name: 'Add an address' })
    await expect(form.getByRole('textbox', { name: 'Full name' })).toHaveValue('Ananya Rao')
    await expect(form.getByRole('textbox', { name: 'Mobile number' })).toHaveValue('98200 41873')
    // Until the PIN code names a place, the line for it takes no room: the next field follows at the form's usual 20 px.
    const pinBottom = (await form.getByRole('textbox', { name: 'PIN code' }).boundingBox())!
    const nextLabel = (await form.getByText('Flat, house no., building', { exact: true }).boundingBox())!
    expect(Math.round(nextLabel.y - (pinBottom.y + pinBottom.height))).toBeLessThanOrEqual(20)
    // Pasted as addresses and contacts write them, neither loses its last figure.
    await form.getByRole('textbox', { name: 'Mobile number' }).fill('+91 98200 41873')
    await expect(form.getByRole('textbox', { name: 'Mobile number' })).toHaveValue('+91 98200 41873')
    // The PIN code fills in the city and state.
    await form.getByRole('textbox', { name: 'PIN code' }).fill('110 017')
    await expect(form.getByRole('textbox', { name: 'PIN code' })).toHaveValue('110017')
    await expect(form.getByText('New Delhi, Delhi')).toBeVisible()
    await expect(form.getByRole('textbox', { name: 'City' })).toHaveValue('New Delhi')
    await expect(form.getByRole('combobox', { name: 'State' })).toHaveValue('07')
    // Saving without the street is explained by the field.
    await form.getByRole('textbox', { name: 'Flat, house no., building' }).fill('C-14, Panchsheel Park')
    await form.getByRole('button', { name: 'Save address' }).click()
    await expect(form.getByText('Enter the street, area or locality.')).toBeVisible()
    await expect(form.getByRole('textbox', { name: 'Street, area, locality' })).toBeFocused()
    await form.getByRole('textbox', { name: 'Street, area, locality' }).fill('Shivalik Road, Malviya Nagar')
    await check(page)
    await form.getByRole('button', { name: 'Save address' }).click()
    await expect(page.getByRole('form', { name: 'Add an address' })).toHaveCount(0)
    await expect(list).toContainText('C-14, Panchsheel Park')
    await expect(list).toContainText('New Delhi, Delhi 110017')

    await page.reload()
    await expect(list).toContainText('C-14, Panchsheel Park')
    const newOne = 'the address for Ananya Rao, C-14, Panchsheel Park'
    await expect(async () => {
      await list.getByRole('button', { name: `Edit ${newOne}` }).click()
      await expect(page.getByRole('form', { name: 'Edit the address for Ananya Rao' })).toBeVisible({ timeout: 1000 })
    }).toPass({ timeout: 30_000 })
    const edit = page.getByRole('form', { name: 'Edit the address for Ananya Rao' })
    await edit.getByRole('textbox', { name: 'Landmark' }).fill('Near the Panchsheel Club')
    await edit.getByRole('button', { name: 'Save address' }).click()
    await expect(list).toContainText('Landmark: Near the Panchsheel Club.')

    await list.getByRole('button', { name: `Set as default: ${newOne}` }).click()
    await expect(list.getByRole('listitem').first()).toContainText('C-14, Panchsheel Park')
    await expect(list.getByRole('listitem').first()).toContainText('Default address')

    await page.reload()
    await expect(list.getByRole('listitem').first()).toContainText('C-14, Panchsheel Park')
    await expect(async () => {
      await list.getByRole('button', { name: `Delete ${newOne}` }).click()
      await expect(list.getByText('Delete this address?')).toBeVisible({ timeout: 1000 })
    }).toPass({ timeout: 30_000 })
    await list.getByRole('group', { name: 'Delete this address?' }).getByRole('button', { name: 'Delete' }).click()
    await expect(list).not.toContainText('C-14, Panchsheel Park')
    // The address that remains becomes the default again.
    await expect(list.getByRole('listitem').first()).toContainText('Default address')
    await page.reload()
    await expect(list).not.toContainText('C-14, Panchsheel Park')
    await resetAnanya()
  })

  test('signs out', async ({ page }) => {
    await signIn(page, ANANYA, '/account/details')
    await expect(async () => {
      await page.getByRole('navigation', { name: 'Your account' }).getByRole('button', { name: 'Sign out' }).click()
      // Signing out leads to the home page, /.
      await expect(page).toHaveURL(/\/$/, { timeout: 2000 })
    }).toPass({ timeout: 30_000 })
    await page.goto('/account')
    await expect(page).toHaveURL(/\/sign-in$/)
    await page.goto('/account/addresses')
    await expect(page).toHaveURL(/\/sign-in\?next=%2Faccount%2Faddresses$/)
    await page.goto('/invoice/SF-0396')
    await expect(page).toHaveURL(/\/sign-in\?next=%2Finvoice%2FSF-0396$/)
    // Real redirects, before anything is rendered, so they work without JavaScript too.
    for (const [path, to] of [
      ['/account', '/sign-in'],
      ['/account/orders/SF-0396', '/sign-in?next=%2Faccount%2Forders%2FSF-0396'],
      ['/invoice/SF-0396', '/sign-in?next=%2Finvoice%2FSF-0396'],
    ] as const) {
      const response = await page.request.get(path, { maxRedirects: 0 })
      expect(response.status(), path).toBe(307)
      expect(response.headers()['location'], path).toBe(to)
    }
  })
})

test.describe('privacy', () => {
  test('another customer cannot open Ananya’s order, return or invoice', async ({ page }) => {
    await signIn(page, KABIR, '/account')
    await expect(page.getByRole('heading', { level: 1, name: 'Hello, Kabir' })).toBeVisible()
    await expect(main(page)).not.toContainText('SF-0396')

    // Answered with a real 404 before anything renders: the same as an order that does not exist.
    const order = await page.goto('/account/orders/SF-0396')
    expect(order?.status()).toBe(404)
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible()
    await expect(main(page)).not.toContainText('Denim Shirt')
    await expect(main(page)).not.toContainText('4821')
    expect(await page.content()).not.toContain('77312045881')

    const ret = await page.goto('/account/orders/SF-0371/return')
    expect(ret?.status()).toBe(404)
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible()
    await expect(main(page)).not.toContainText('Seersucker')
    expect((await page.goto('/account/orders/SF-9999'))?.status()).toBe(404)

    // The invoice keeps its plain frame.
    const invoice = await page.goto('/invoice/SF-0396')
    expect(invoice?.status()).toBe(404)
    await expect(page.getByRole('heading', { level: 1, name: 'Invoice not found' })).toBeVisible()
    await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute('content', /noindex/)
    await expect(page.getByRole('link', { name: 'Go to Orders & returns' })).toHaveAttribute('href', '/account')
    await expect(page.locator('body')).not.toContainText('Denim Shirt')
    await expect(page.locator('body')).not.toContainText('Sea Breeze')
    await check(page)
  })
})

test.describe('Track an order', () => {
  test('a guest finds an order with its number and mobile number, and only then', async ({ page }) => {
    await page.goto('/track')
    await expect(page).toHaveTitle('Track an order | Stitchford')
    await expect(page.getByRole('heading', { level: 1, name: 'Track an order' })).toBeVisible()
    const form = main(page)
    const number = form.getByRole('textbox', { name: 'Order number' })
    const mobile = form.getByRole('textbox', { name: 'Mobile number' })
    await check(page)

    // Both details in the right form, before anything is sent.
    await expect(async () => {
      await form.getByRole('button', { name: 'Track order' }).click()
      await expect(form.getByText('Enter the order number from your confirmation email, for example SF-0396.')).toBeVisible({ timeout: 1000 })
    }).toPass({ timeout: 30_000 })
    await expect(number).toBeFocused()

    // A wrong mobile number gets the same answer as an order that does not exist.
    await number.fill('SF-0396')
    await mobile.fill('98110 27364')
    await form.getByRole('button', { name: 'Track order' }).click()
    const notFound = form.getByRole('alert')
    await expect(notFound).toContainText('We could not find an order with this order number and mobile number. Please check both and try again.')
    await number.fill('SF-0999')
    await mobile.fill('98200 41873')
    await form.getByRole('button', { name: 'Track order' }).click()
    await expect(notFound).toContainText('We could not find an order with this order number and mobile number.')
    await expect(form).not.toContainText('Delhivery')

    // The right pair, typed as customers do.
    await number.fill('sf 0396')
    await form.getByRole('button', { name: 'Track order' }).click()
    const result = form.getByRole('region', { name: /^Delivery delayed$|^Arrives |^Out for delivery|^Delivered/ })
    await expect(result).toBeVisible()
    await expect(result.getByRole('heading', { level: 2 })).toBeFocused()
    await expect(result).toContainText('Order SF-0396, placed Wednesday 21 October')
    await expect(result).toContainText('Dispatched with Delhivery, AWB 77312045881')
    await expect(result).toContainText('Arrived at the Mumbai hub')
    await expect(result).toContainText('Delivering to Mumbai, Maharashtra')
    await expect(result).toContainText('The Denim Shirt')
    await expect(result).toContainText('the mobile number ending 873')
    // Never the delivery code, the address or the amounts without signing in.
    await expect(result).not.toContainText('4821')
    await expect(result).not.toContainText('Sea Breeze')
    await expect(result).not.toContainText('₹')
    await check(page)

    await result.getByRole('button', { name: 'Track another order' }).click()
    await expect(form.getByRole('textbox', { name: 'Order number' })).toBeFocused()
    await expect(form.getByRole('textbox', { name: 'Order number' })).toHaveValue('')
    await number.fill('SF-0371')
    await form.getByRole('button', { name: 'Track order' }).click()
    const delivered = form.getByRole('region', { name: /^Delivered/ })
    await expect(delivered).toContainText('Delivered to Mumbai, Maharashtra')
    // Long ago: its time for returns has gone.
    await expect(delivered).toContainText('The return window closed on Wednesday 21 October')
    await expect(delivered).toContainText('If an item has a manufacturing defect, please contact customer care.')
    await expect(delivered).not.toContainText('Free returns')

    // One delivered yesterday can be sent back.
    const customer = await newCustomer({ guest: true })
    const { number: recent } = await deliveredOrder(customer, [{ slug: 'the-poplin-shirt', colour: 'White', size: 'M' }])
    await page.reload()
    await number.fill(recent)
    await form.getByRole('textbox', { name: 'Mobile number' }).fill(customer.typed)
    await form.getByRole('button', { name: 'Track order' }).click()
    await expect(delivered).toContainText('Free returns within 15 days of delivery, with doorstep pickup. To arrange a return, sign in to your account or chat with us on WhatsApp.')
  })

  test('a sale handed over at a stall names no place and no pickup, and its returns are arranged with customer care', async ({ page }, testInfo) => {
    // The order delivered to Mumbai, as if it had been bought at a stall yesterday.
    const [id, number] = testInfo.project.name === 'desktop' ? ['7d0c1f5e-3a86-4f0b-9b57-5f0a2c1e0980', 'SF-0980'] : ['7d0c1f5e-3a86-4f0b-9b57-5f0a2c1e0981', 'SF-0981']
    await db`delete from orders where number = ${number}`
    await db`insert into orders select (jsonb_populate_record(o, jsonb_build_object('id', ${id}::text, 'number', ${number}::text, 'source', 'stall', 'user_id', null, 'invoice_number', null, 'estimated_delivery', (now() at time zone 'Asia/Kolkata')::date - 1,
      'shipping_address', o.shipping_address || '{"line1": "", "line2": "", "city": "", "pin": ""}'))).* from orders o where number = 'SF-0371'`
    await db`insert into order_lines select (jsonb_populate_record(l, jsonb_build_object('id', nextval('order_lines_id_seq'), 'order_id', ${id}::text))).* from order_lines l join orders o on o.id = l.order_id where o.number = 'SF-0371'`

    await page.goto('/track')
    const form = main(page)
    await form.getByRole('textbox', { name: 'Order number' }).fill(number)
    await form.getByRole('textbox', { name: 'Mobile number' }).fill(ANANYA.typed)
    await form.getByRole('button', { name: 'Track order' }).click()
    const result = form.getByRole('region', { name: /^Delivered/ })
    await expect(result).toContainText('Handed over at our stall')
    await expect(result).toContainText('Free returns within 15 days of delivery. To arrange a return, please chat with us on WhatsApp.')
    await expect(result).not.toContainText('Maharashtra')
    await check(page)
  })
})
