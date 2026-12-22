import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Browser, type Page } from '@playwright/test'
import postgres from 'postgres'
import { expectProfessionalCopy, forgetSignInCodeLimits, latestCode, latestMessage } from './helpers'

/*
 * Orders, returns, refunds and messages in the office, at 1440 px (desktop project) and 390 px
 * (phone project): an order packed, sent, tracked and delivered while the customer follows it on
 * Track an order and in their account; a paid order cancelled and its refund paid; a return
 * collected, received and refunded; and an assistant who is not offered cancelling or refunding.
 * Each test makes its own orders in the database, so the two projects never share one.
 */

const db = postgres(process.env.TEST_DATABASE_URL ?? 'postgres://tenter:tenter@127.0.0.1:5432/tenter_test', { max: 1 })
const PASSWORD = 'stitchford-office-2026'
const STAFF = { owner: 'priya@stitchford.com', manager: 'arjun@stitchford.com', assistant: 'neha@stitchford.com' } as const
const ANANYA = { e164: '+919820041873', typed: '98200 41873' }

/** The orders each test makes for Ananya; they leave her account once the test is over. */
const made: string[] = []

test.beforeEach(async () => {
  await db`delete from rate_limit_hits where bucket like 'staff-%' or bucket like 'track:%'`
  await forgetSignInCodeLimits()
})

// The shop's own journeys (account.spec.ts, a11y.spec.ts) read Ananya's account as the seed left
// it, in this run's other project too: the orders, returns and refunds made here become a guest's.
test.afterEach(async () => {
  if (made.length) await db`update orders set user_id = null where id in ${db(made.splice(0))}`
})

test.afterAll(async () => {
  await db.end()
})

const main = (page: Page) => page.getByRole('main')

async function axe(page: Page) {
  // The paper grain is a background image, which axe cannot see behind; it is set aside while it runs.
  const plain = await page.addStyleTag({ content: '*, *::before, *::after { background-image: none !important; }' })
  // A title streams in just after a client-side navigation: check the page once it has settled.
  await expect(page).not.toHaveTitle('')
  const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).analyze()
  await plain.evaluate((element) => (element as Element).remove())
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
}

async function check(page: Page) {
  await expectProfessionalCopy(page)
  await axe(page)
}

/** A browser of its own, signed in to the office. */
async function office(browser: Browser, who: keyof typeof STAFF, viewport: { width: number; height: number } | null): Promise<Page> {
  const context = await browser.newContext({ viewport: viewport ?? undefined, locale: 'en-IN', timezoneId: 'Asia/Kolkata' })
  const page = await context.newPage()
  await page.goto('/admin/sign-in')
  await page.getByLabel('Email address').fill(STAFF[who])
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).not.toHaveURL(/\/admin\/sign-in/)
  return page
}

/** Signs the customer in with a code by SMS on the shop's /sign-in page, then opens `next`. */
async function customer(browser: Browser, next: string, viewport: { width: number; height: number } | null): Promise<Page> {
  const context = await browser.newContext({ viewport: viewport ?? undefined, locale: 'en-IN', timezoneId: 'Asia/Kolkata' })
  const page = await context.newPage()
  await db`delete from otp_challenges where mobile = ${ANANYA.e164}`
  await page.goto(`/sign-in?next=${encodeURIComponent(next)}`)
  const form = main(page)
  await form.getByLabel('Mobile number').fill(ANANYA.typed)
  await form.getByRole('button', { name: 'Send code' }).click()
  const code = form.getByLabel('6-digit code')
  await expect(code).toBeVisible()
  await code.fill(await latestCode(ANANYA.e164))
  await form.getByRole('button', { name: 'Verify and sign in' }).click()
  await expect(page).toHaveURL(new RegExp(`${next}$`))
  return page
}

/* ───────────────────────── Orders made for each test ───────────────────────── */

const istDate = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10)

interface Made {
  id: string
  number: string
  total: number
  lines: { lineId: number; variantId: number; price: number; quantity: number }[]
}

/** An order of Ananya's (signed in when she placed it), paid by card unless `cod`, placed two hours ago. */
async function makeOrder(options: { status?: string; cod?: boolean; slug?: string; colour?: string; size?: string } = {}): Promise<Made> {
  const { status = 'confirmed', cod = false, slug = 'the-oxford-shirt', colour = 'Sky', size = 'M' } = options
  const [user] = await db<{ id: string; name: string; email: string; mobile: string }[]>`select id, name, email, mobile from users where mobile = ${ANANYA.e164}`
  const [next] = await db<{ n: number }[]>`select nextval('order_number_seq')::int as n`
  const number = `SF-${String(next!.n).padStart(4, '0')}`
  const [v] = await db<{ id: number; stock: number; product_id: number; name: string; fabric_line: string; price: number; hsn: string; src: string; alt: string }[]>`
    select v.id, v.stock, p.id as product_id, p.name, p.fabric_line, p.price, p.hsn, i.src, i.alt
    from variants v join products p on p.id = v.product_id join product_colours c on c.id = v.colour_id
    left join lateral (select src, alt from product_images where product_id = p.id and role = 'main' order by sort limit 1) i on true
    where p.slug = ${slug} and c.name = ${colour} and v.size = ${size}`
  if (v!.stock < 1) {
    await db`update variants set stock = 3 where id = ${v!.id}`
    await db`insert into stock_movements (variant_id, delta, stock_after, reason, note) values (${v!.id}, ${3 - v!.stock}, 3, 'received', 'Test stock')`
  }
  // A shirt: 5% GST, inside the price (src/lib/gst.ts).
  const taxable = Math.round((v!.price * 100) / 105)
  const tax = v!.price - taxable
  const address = { fullName: user!.name, mobile: user!.mobile, pin: '400050', line1: 'Flat 12B, Sea Breeze Apartments', line2: 'Carter Road, Bandra West', landmark: null, city: 'Mumbai', stateCode: '27', stateName: 'Maharashtra' }
  const placed = new Date(Date.now() - 2 * 3_600_000)
  const [order] = await db<{ id: string }[]>`
    insert into orders (number, user_id, email, mobile, status, payment_status, payment_method, delivery_method, delivery_fee, fee_gst_rate, delivery_fee_tax, subtotal, tax_total, cgst, sgst, igst, total,
      place_of_supply, shipping_address, whatsapp_updates, estimated_delivery, placed_at, created_at)
    values (${number}, ${user!.id}, ${user!.email}, ${user!.mobile}, ${status}, ${cod ? 'cash_on_delivery' : 'paid'}, ${cod ? 'cod' : 'card'}, 'standard', 0, 5, 0, ${v!.price}, ${tax},
      ${Math.floor(tax / 2)}, ${tax - Math.floor(tax / 2)}, 0, ${v!.price}, '27', ${db.json(address)}, false, ${istDate(new Date(Date.now() + 3 * 86_400_000))}, ${placed}, ${placed})
    returning id`
  const [line] = await db<{ id: number }[]>`
    insert into order_lines (order_id, variant_id, product_id, product_slug, name, fabric_line, colour_name, size, size_label, image_src, image_alt, unit_price, quantity, gst_rate, taxable, tax, hsn)
    values (${order!.id}, ${v!.id}, ${v!.product_id}, ${slug}, ${v!.name}, ${v!.fabric_line}, ${colour}, ${size}, ${`Size ${size}`}, ${v!.src}, ${v!.alt}, ${v!.price}, 1, 5, ${taxable}, ${tax}, ${v!.hsn})
    returning id`
  const [after] = await db<{ stock: number }[]>`update variants set stock = stock - 1 where id = ${v!.id} returning stock`
  await db`insert into stock_movements (variant_id, delta, stock_after, reason, order_id) values (${v!.id}, -1, ${after!.stock}, 'order', ${order!.id})`
  const events = cod ? [{ at: placed.toISOString(), type: 'created' }] : [{ at: placed.toISOString(), type: 'created' }, { at: placed.toISOString(), type: 'captured', detail: 'Test card' }]
  made.push(order!.id)
  await db`insert into payments (order_id, provider, provider_ref, method, amount, status, card_last4, events, created_at)
    values (${order!.id}, 'test', ${`pay_test_${number}`}, ${cod ? 'cod' : 'card'}, ${v!.price}, ${cod ? 'created' : 'captured'}, ${cod ? null : '1111'}, ${db.json(events)}, ${placed})`
  return { id: order!.id, number, total: v!.price, lines: [{ lineId: line!.id, variantId: v!.id, price: v!.price, quantity: 1 }] }
}

/** A delivered order of Ananya's with a return booked for a refund. */
async function makeReturn(): Promise<{ order: Made; number: string }> {
  const order = await makeOrder({ status: 'delivered', slug: 'the-poplin-shirt', colour: 'Grey', size: 'S' })
  await db`insert into shipments (order_id, carrier, awb, delivery_code, events) values (${order.id}, 'Delhivery', ${`7731${String(Date.now()).slice(-7)}`}, '4821',
    ${db.json([
      { at: new Date(Date.now() - 3 * 86_400_000).toISOString(), label: 'Dispatched with Delhivery', location: 'Mumbai' },
      { at: new Date(Date.now() - 86_400_000).toISOString(), label: 'Delivered', location: 'Mumbai' },
    ])})`
  const [next] = await db<{ n: number }[]>`select nextval('return_number_seq')::int as n`
  const number = `RT-${String(next!.n).padStart(4, '0')}`
  const line = order.lines[0]!
  const [ret] = await db<{ id: string }[]>`
    insert into returns (number, order_id, status, resolution, refund_to, refund_amount, pickup_date, pickup_address)
    select ${number}, ${order.id}, 'pickup_scheduled', 'refund', 'original', ${line.price}, ${istDate(new Date(Date.now() + 86_400_000))}, shipping_address from orders where id = ${order.id}
    returning id`
  await db`insert into return_lines (return_id, order_line_id, quantity, reason, comment, paid) values (${ret!.id}, ${line.lineId}, 1, 'Too big', 'A size too large.', ${line.price})`
  return { order, number }
}

const chips = (page: Page) => main(page).locator('header').first()

/* ───────────────────────── Journeys ───────────────────────── */

test.describe('orders in the office', () => {
  test('an assistant packs, sends, tracks and delivers an order, and the customer follows it on Track an order and in the account', async ({ page, browser, viewport }) => {
    const order = await makeOrder()
    const neha = await office(browser, 'assistant', viewport)

    // From the queue of orders to pack to the order.
    await neha.goto('/admin/orders')
    await neha.getByRole('navigation', { name: 'Orders by status' }).getByRole('link', { name: /^To pack/ }).click()
    await expect(neha).toHaveURL(/status=confirmed/)
    await main(neha).getByRole('link', { name: order.number, exact: true }).click()
    await expect(neha.getByRole('heading', { level: 1, name: `Order ${order.number}` })).toBeVisible()
    await expect(chips(neha)).toContainText('To pack')
    await check(neha)
    // An assistant is not offered cancelling or refunding.
    await expect(main(neha).getByRole('button', { name: 'Cancel order' })).toHaveCount(0)
    await expect(main(neha).getByRole('button', { name: 'Issue refund' })).toHaveCount(0)

    await main(neha).getByRole('button', { name: 'Mark as packed' }).click()
    await expect(neha.getByRole('status').filter({ hasText: `Order ${order.number} marked as packed.` })).toBeVisible()
    await expect(chips(neha)).toContainText('Packed')

    // Mark as dispatched: the AWB is asked for, and a missing one is said beside the field.
    await main(neha).getByRole('button', { name: 'Mark as dispatched' }).click()
    const ship = neha.getByRole('dialog', { name: 'Mark as dispatched' })
    await expect(ship.getByLabel('Courier')).toHaveValue('Delhivery')
    await ship.getByRole('button', { name: `Mark order ${order.number} as dispatched` }).click()
    await expect(ship.getByLabel('AWB')).toBeFocused()
    await expect(ship.getByRole('alert').first()).toContainText('Enter the AWB')
    const awb = `7731${String(Date.now()).slice(-7)}`
    await ship.getByLabel('AWB').fill(awb)
    await ship.getByRole('button', { name: `Mark order ${order.number} as dispatched` }).click()
    await expect(ship).toBeHidden()
    await expect(chips(neha)).toContainText('Dispatched')
    await expect(main(neha).getByText(awb).first()).toBeVisible()
    const dispatched = await latestMessage('ananya.rao@gmail.com', 'order-dispatched')
    expect(dispatched.body).toContain(`Your tracking number (AWB) is ${awb}.`)
    expect(dispatched.body).toContain(`/invoice/${order.number}`)

    // The customer, without signing in, finds it on Track an order.
    await page.goto('/track')
    await main(page).getByRole('textbox', { name: 'Order number' }).fill(order.number)
    await main(page).getByRole('textbox', { name: 'Mobile number' }).fill(ANANYA.typed)
    await main(page).getByRole('button', { name: 'Track order' }).click()
    await expect(main(page).getByText(`Dispatched with Delhivery, AWB ${awb}`)).toBeVisible()

    // Out for delivery, then delivered.
    await main(neha).getByRole('button', { name: 'Add tracking update' }).click()
    const update = neha.getByRole('dialog', { name: 'Add tracking update' })
    await update.getByLabel('Status').selectOption('out_for_delivery')
    await update.getByRole('button', { name: 'Add tracking update' }).click()
    await expect(update).toBeHidden()
    await expect(chips(neha)).toContainText('Out for delivery')
    await page.reload()
    await main(page).getByRole('textbox', { name: 'Order number' }).fill(order.number)
    await main(page).getByRole('textbox', { name: 'Mobile number' }).fill(ANANYA.typed)
    await main(page).getByRole('button', { name: 'Track order' }).click()
    await expect(main(page).getByRole('heading', { name: 'Arrives today' })).toBeVisible()

    await main(neha).getByRole('button', { name: 'Mark as delivered' }).click()
    const deliver = neha.getByRole('dialog', { name: 'Mark as delivered' })
    await deliver.getByRole('button', { name: `Mark order ${order.number} as delivered` }).click()
    await expect(deliver).toBeHidden()
    await expect(chips(neha)).toContainText('Delivered')
    await expect(main(neha).getByRole('link', { name: 'GST invoice' })).toBeVisible()
    await expect(main(neha).getByRole('heading', { name: 'History' })).toBeVisible()
    await expect(main(neha).getByText('Marked as delivered')).toBeVisible()

    // Signed in, the customer sees it delivered in her account.
    const ananya = await customer(browser, `/account/orders/${order.number}`, viewport)
    await expect(main(ananya).getByText(/^Delivered on \w+day \d+ \w+/).first()).toBeVisible()
    await ananya.context().close()

    // The office's copy of the GST invoice, and what the customer was sent.
    await main(neha).getByRole('link', { name: 'GST invoice' }).click()
    await expect(neha.getByRole('heading', { level: 1, name: 'Tax invoice' })).toBeVisible()
    await neha.goto(`/admin/messages?q=${order.number}`)
    await expect(main(neha).getByText('Order dispatched', { exact: true }).filter({ visible: true }).first()).toBeVisible()
    await check(neha)
    await neha.context().close()
  })

  test('a manager cancels a paid order: the item goes back into stock and the refund is paid', async ({ browser, viewport }) => {
    const order = await makeOrder({ slug: 'the-denim-shirt', colour: 'Indigo', size: 'M' })
    const stockNow = async () => (await db<{ stock: number }[]>`select stock from variants where id = ${order.lines[0]!.variantId}`)[0]!.stock
    const before = await stockNow()
    const arjun = await office(browser, 'manager', viewport)
    await arjun.goto(`/admin/orders/${order.number}`)

    await main(arjun).getByRole('button', { name: 'Cancel order' }).click()
    const cancel = arjun.getByRole('dialog', { name: `Cancel order ${order.number}?` })
    await expect(cancel.getByRole('checkbox', { name: /^The Denim Shirt/ })).toBeChecked()
    await expect(cancel).toContainText('the card ending 1111')
    await cancel.getByLabel('Reason').selectOption('customer')
    await cancel.getByRole('button', { name: `Cancel order ${order.number}` }).click()
    await expect(cancel).toBeHidden()
    await expect(chips(arjun)).toContainText('Cancelled')
    await expect(chips(arjun)).toContainText('Refund due')
    expect(await stockNow()).toBe(before + 1)
    expect((await latestMessage('ananya.rao@gmail.com', 'order-cancelled')).body).toContain('has been cancelled at your request')

    // The refund waits to be paid, then goes back to the card.
    await expect(main(arjun).getByText('Refund due.', { exact: true })).toBeVisible()
    await main(arjun).getByRole('button', { name: /^Pay refund of ₹[\d,]+$/ }).click()
    const pay = arjun.getByRole('dialog', { name: 'Pay this refund?' })
    await pay.getByRole('button', { name: /^Pay refund of ₹[\d,]+$/ }).click()
    await expect(pay).toBeHidden()
    await expect(main(arjun).getByText('Refund due.', { exact: true })).toHaveCount(0)
    await expect(chips(arjun)).toContainText('Refunded')
    const refunded = await latestMessage('ananya.rao@gmail.com', 'refund-issued')
    expect(refunded.body).toContain(`for your Stitchford order ${order.number} to your card ending 1111`)
    await check(arjun)
    await arjun.context().close()
  })
})

test.describe('returns in the office', () => {
  test('an assistant collects and receives a return; a manager refunds it and the customer sees the refund on its way', async ({ browser, viewport }) => {
    const { order, number } = await makeReturn()
    const neha = await office(browser, 'assistant', viewport)
    await neha.goto('/admin/returns')
    await main(neha).getByRole('link', { name: number, exact: true }).click()
    await expect(neha.getByRole('heading', { level: 1, name: `Return ${number}` })).toBeVisible()
    await check(neha)

    // Picking up messages the customer, so it is confirmed first.
    await main(neha).getByRole('button', { name: 'Mark as picked up' }).click()
    const pickUp = neha.getByRole('dialog', { name: `Mark return ${number} as picked up?` })
    await expect(pickUp).toContainText('An email and an SMS are queued for the customer.')
    await pickUp.getByRole('button', { name: `Mark return ${number} as picked up` }).click()
    await expect(pickUp).toBeHidden()
    await expect(chips(neha)).toContainText('Picked up')
    await main(neha).getByRole('button', { name: 'Mark as received' }).click()
    const receive = neha.getByRole('dialog', { name: 'Receive return' })
    await expect(receive.getByRole('checkbox', { name: 'Return to stock' })).toBeChecked()
    await receive.getByLabel('Condition').fill('As new, tags attached')
    await receive.getByRole('button', { name: `Mark return ${number} as received` }).click()
    await expect(receive).toBeHidden()
    await expect(chips(neha)).toContainText('Received')
    await expect(main(neha).getByText('Returned to stock', { exact: true })).toBeVisible()
    // Refunding is for managers and owners.
    await expect(main(neha).getByText('A manager or owner can issue this refund.')).toBeVisible()
    await expect(main(neha).getByRole('button', { name: /^Refund/ })).toHaveCount(0)
    await neha.context().close()

    const arjun = await office(browser, 'manager', viewport)
    await arjun.goto(`/admin/returns/${number}`)
    await main(arjun).getByRole('button', { name: /^Refund ₹/ }).click()
    const refund = arjun.getByRole('dialog', { name: 'Refund return' })
    await expect(refund.getByLabel('Amount')).toHaveValue(String(order.total / 100))
    await refund.getByLabel('Amount').fill(String(order.total / 100 + 1))
    await refund.getByRole('button', { name: `Refund return ${number}` }).click()
    await expect(refund.getByLabel('Amount')).toBeFocused()
    await expect(refund.getByRole('alert').first()).toContainText('The maximum refund for this return is')
    await refund.getByLabel('Amount').fill(String(order.total / 100))
    await refund.getByRole('button', { name: `Refund return ${number}` }).click()
    await expect(refund).toBeHidden()
    await expect(chips(arjun)).toContainText('Refunded')
    expect((await latestMessage('ananya.rao@gmail.com', 'return-refunded')).body).toContain(`for your Stitchford return ${number} (order ${order.number})`)
    await arjun.context().close()

    const ananya = await customer(browser, '/account', viewport)
    await expect(main(ananya).locator('p', { hasText: /We have refunded ₹[\d,]+ for the Poplin Shirt/ }).first()).toBeVisible()
    await ananya.context().close()
  })
})

test.describe('what an assistant is offered', () => {
  test('no cancelling or refunding, and a refund to pay is left to a manager', async ({ browser, viewport }) => {
    const order = await makeOrder({ slug: 'the-denim-shirt', colour: 'Light wash', size: 'M' })
    const priya = await office(browser, 'owner', viewport)
    await priya.goto(`/admin/orders/${order.number}`)
    await main(priya).getByRole('button', { name: 'Cancel order' }).click()
    await priya.getByRole('dialog', { name: `Cancel order ${order.number}?` }).getByRole('button', { name: `Cancel order ${order.number}` }).click()
    await expect(chips(priya)).toContainText('Cancelled')
    await priya.context().close()

    const neha = await office(browser, 'assistant', viewport)
    await neha.goto(`/admin/orders/${order.number}`)
    await expect(main(neha).getByText('A manager or owner can pay this refund.')).toBeVisible()
    await expect(main(neha).getByRole('button', { name: /^Pay refund/ })).toHaveCount(0)
    await expect(main(neha).getByRole('button', { name: 'Issue refund' })).toHaveCount(0)
    await neha.context().close()
  })
})
