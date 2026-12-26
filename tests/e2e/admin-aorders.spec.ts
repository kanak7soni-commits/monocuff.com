import AxeBuilder from '@axe-core/playwright'
import { expect, test, tick, type Browser, type Locator, type Page } from './base'
import { readFileSync } from 'node:fs'
import { db } from './db'
import { expectProfessionalCopy, forgetSignInCodeLimits, latestCode, latestMessage } from './helpers'

/*
 * Orders, returns, refunds and messages in the office, at 1440 px (desktop project) and 390 px
 * (phone project): an order packed, sent, tracked and delivered while the customer follows it on
 * Track an order and in their account; a paid order cancelled and its refund paid; a return
 * collected, received and refunded; an assistant who is not offered cancelling or refunding; and
 * everything else staff do with orders: taking one by telephone, correcting it, sending a replacement,
 * parcels that come back, steps put right, orders on hold and unpaid, the couriers' cash, several
 * orders at once, finding them, printing and downloads.
 * Each test makes its own orders in the database, so the two projects never share one.
 */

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
async function makeOrder(options: { status?: string; cod?: boolean; slug?: string; colour?: string; size?: string; /** Days from today to its delivery date. */ arrivesIn?: number } = {}): Promise<Made> {
  const { status = 'confirmed', cod = false, arrivesIn = 3, slug = 'the-oxford-shirt', colour = 'Sky', size = 'M' } = options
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
      ${Math.floor(tax / 2)}, ${tax - Math.floor(tax / 2)}, 0, ${v!.price}, '27', ${db.json(address)}, false, ${istDate(new Date(Date.now() + arrivesIn * 86_400_000))}, ${placed}, ${placed})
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

/** An order of Ananya's whose payment was started and never made, its time to pay over. */
async function makeUnpaid(): Promise<Made> {
  const order = await makeOrder({ status: 'pending_payment' })
  await db`update orders set payment_status = 'pending', placed_at = null, payment_due_by = now() - interval '1 hour' where id = ${order.id}`
  await db`update payments set status = 'created', card_last4 = null, events = ${db.json([{ at: new Date(Date.now() - 2 * 3_600_000).toISOString(), type: 'created' }])} where order_id = ${order.id}`
  return order
}

const newAwb = () => `7731${String(Date.now()).slice(-7)}`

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

/** Opens an office page, or papers with a heading each, and waits until it answers to a press. */
async function open(page: Page, path: string) {
  await page.goto(path)
  await expect(page.getByRole('heading', { level: 1 }).filter({ visible: true }).first()).toBeVisible()
  await page.waitForLoadState('networkidle')
}

/** Presses a step that asks first, fills in what it asks, and confirms it. */
async function step(page: Page, button: string | RegExp, title: string | RegExp, confirm: string | RegExp, fill?: (dialog: Locator) => Promise<unknown>) {
  await main(page).getByRole('button', { name: button }).click()
  const dialog = page.getByRole('dialog', { name: title })
  await expect(dialog).toBeVisible()
  await fill?.(dialog)
  await dialog.getByRole('button', { name: confirm }).click()
  await expect(dialog).toBeHidden()
}

/** Opens one of the papers under Print. */
async function print(page: Page, paper: string) {
  await main(page).getByText('Print', { exact: true }).filter({ visible: true }).click()
  await main(page).getByRole('link', { name: paper }).filter({ visible: true }).click()
}

const dispatch = (page: Page, number: string, awb: string, button = 'Mark as dispatched') =>
  step(page, button, button, `Mark order ${number} as dispatched`, (dialog) => dialog.getByLabel('AWB').fill(awb))

/** What Track an order says of an order, to a customer who is not signed in. */
async function tracked(page: Page, number: string) {
  await page.goto('/track')
  await main(page).getByRole('textbox', { name: 'Order number' }).fill(number)
  await main(page).getByRole('textbox', { name: 'Mobile number' }).fill(ANANYA.typed)
  await main(page).getByRole('button', { name: 'Track order' }).click()
  await expect(main(page).getByText(`Order ${number}, placed`)).toBeVisible()
}

const stockOf = async (order: Made) => (await db<{ stock: number }[]>`select stock from variants where id = ${order.lines[0]!.variantId}`)[0]!.stock

const noSidewaysScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)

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
    await expect(main(neha).getByRole('heading', { name: 'History' })).toBeVisible()
    await expect(main(neha).getByText('Marked as delivered')).toBeVisible()

    // Signed in, the customer sees it delivered in her account.
    const ananya = await customer(browser, `/account/orders/${order.number}`, viewport)
    await expect(main(ananya).getByText(/^Delivered on \w+day \d+ \w+/).first()).toBeVisible()
    await ananya.context().close()

    // The office's copy of the GST invoice, and what the customer was sent.
    await print(neha, 'GST invoice')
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

    // The customer's page keeps what was paid, and says it will be refunded.
    const ananya = await customer(browser, `/account/orders/${order.number}`, viewport)
    await expect(main(ananya)).toContainText(/Paid ₹[\d,]+ by card/)
    await expect(main(ananya)).toContainText(/We will refund ₹[\d,]+ to your card ending 1111 within 5 to 7 working days\./)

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
    await ananya.reload()
    await expect(main(ananya)).toContainText('This order has been cancelled. Your payment has been refunded in full.')
    await expect(main(ananya)).toContainText(/₹[\d,]+ refunded to your card ending 1111 on \d+ [A-Z][a-z]+\./)
    await check(ananya)
    await ananya.context().close()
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
    await expect(pickUp).toContainText('A message is queued for the customer.')
    await pickUp.getByRole('button', { name: `Mark return ${number} as picked up` }).click()
    await expect(pickUp).toBeHidden()
    await expect(chips(neha)).toContainText('Picked up')
    await main(neha).getByRole('button', { name: 'Mark as received' }).click()
    const receive = neha.getByRole('dialog', { name: 'Receive return' })
    await expect(receive.getByLabel('Quantity received')).toHaveValue('1')
    await expect(receive.getByLabel('Return to stock')).toHaveValue('1')
    await expect(receive.getByRole('checkbox', { name: 'Do not accept this item' })).not.toBeChecked()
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
    await expect(refund.getByLabel('Amount for the items')).toHaveValue(String(order.total / 100))
    // It says who makes the refund: the payment provider, or staff themselves to another account.
    await expect(refund).toContainText('The refund is processed immediately. The return will be marked as refunded.')
    await refund.getByRole('radio', { name: /^UPI ID/ }).check()
    await expect(refund).toContainText('Transfer the money from your bank or UPI app first, then record the refund here.')
    await refund.getByRole('radio', { name: /^Original payment method/ }).check()
    await refund.getByLabel('Amount for the items').fill(String(order.total / 100 + 1))
    await refund.getByRole('button', { name: `Refund return ${number}` }).click()
    await expect(refund.getByLabel('Amount for the items')).toBeFocused()
    await expect(refund.getByRole('alert').first()).toContainText('The maximum refund for this return is')
    await refund.getByLabel('Amount for the items').fill(String(order.total / 100))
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

test.describe('more that staff do with orders', () => {
  test('a manager takes an order by telephone, corrects its details and cancels one of its items', async ({ browser, viewport }) => {
    const arjun = await office(browser, 'manager', viewport)
    await open(arjun, '/admin/orders')
    await main(arjun).getByRole('link', { name: 'New order' }).click()
    await expect(arjun.getByRole('heading', { level: 1, name: 'New order' })).toBeVisible()
    // The list left behind is kept, hidden: the form is the one in view.
    const form = main(arjun).filter({ visible: true })
    await form.getByRole('region', { name: 'How the order was received' }).getByLabel('Source').selectOption({ label: 'Phone' })

    await form.getByRole('button', { name: 'Add item' }).click()
    const items = arjun.getByRole('dialog', { name: 'Add items' })
    for (const [name, colour] of [
      ['The Poplin Shirt', 'Grey'],
      ['The Oxford Shirt', 'White'],
    ] as const) {
      await items.getByLabel('Search items').fill(`${name.slice(4)} ${colour}`)
      await items.getByRole('list', { name: `Sizes of ${name.replace('The', 'the')}, ${colour}` }).getByRole('button', { name: /^(M|L|XL)\b.*in stock$/ }).first().click()
    }
    await items.getByRole('button', { name: 'Continue with 2 items' }).click()
    await expect(items).toBeHidden()

    // Placed without an address: each problem is said beside its field.
    await form.getByRole('button', { name: 'Place order' }).click()
    await expect(form.getByLabel('Mobile number')).toBeFocused()
    const mobile = `98118 ${String(Date.now()).slice(-5)}`
    await form.getByLabel('Mobile number').fill(mobile)
    await expect(form.getByText('New customer.')).toBeVisible()
    await form.getByLabel('Email address').fill('kavya.menon@example.in')
    await form.getByLabel('Full name').fill('Kavya Menon')
    await form.getByLabel('PIN code').fill('560001')
    await expect(form.getByRole('radio', { name: 'Standard delivery' })).toBeChecked()
    await form.getByLabel('Flat, house no., building').fill('22 Lavelle Road')
    await form.getByLabel('Street, area, locality').fill('Ashok Nagar')
    await check(arjun)
    await noSidewaysScroll(arjun)
    await form.getByRole('button', { name: 'Place order' }).click()
    await expect(arjun).toHaveURL(/\/admin\/orders\/SF-\d+$/)
    const number = arjun.url().split('/').pop()!
    await expect(chips(arjun)).toContainText('To pack')
    await expect(chips(arjun)).toContainText('Phone')
    expect((await latestMessage('kavya.menon@example.in', 'order-confirmed')).body).toContain(number)

    await step(arjun, 'Edit details', `Edit details of order ${number}`, 'Save details', async (dialog) => {
      await dialog.getByLabel('Flat, house no., building').fill('24 Lavelle Road')
    })
    await expect(main(arjun).getByText('24 Lavelle Road').first()).toBeVisible()
    expect((await latestMessage('kavya.menon@example.in', 'order-updated')).body).toContain(number)

    await step(arjun, /^Cancel item ?: The Oxford Shirt/, /^Cancel the Oxford Shirt/, 'Cancel item')
    await expect(main(arjun).getByRole('table', { name: `Items in order ${number}` }).getByText('The Oxford Shirt')).toHaveCount(0)
    expect((await latestMessage('kavya.menon@example.in', 'order-items-changed')).body).toContain('Oxford Shirt')
    await arjun.context().close()
  })

  test('a corrected mobile number takes the other customer’s details with it, and an order without cash on delivery is never marked paid by itself', async ({ browser, viewport }) => {
    // Nisha has ordered as a guest, and is not offered cash on delivery any more.
    const digits = String(Date.now()).slice(-5)
    const nisha = { typed: `98107 ${digits}`, e164: `+9198107${digits}`, email: `nisha.${digits}@example.in` }
    const before = await makeOrder()
    await db`update orders set user_id = null, mobile = ${nisha.e164}, email = ${nisha.email}, shipping_address = shipping_address || ${db.json({ fullName: 'Nisha Verma', mobile: nisha.e164, landmark: 'Opposite the post office' })} where id = ${before.id}`
    await db`insert into cod_blocks (contact) values (${nisha.e164}), (${nisha.email})`

    const arjun = await office(browser, 'manager', viewport)
    await open(arjun, '/admin/orders/new')
    const form = main(arjun)
    await form.getByRole('button', { name: 'Add item' }).click()
    const items = arjun.getByRole('dialog', { name: 'Add items' })
    await items.getByLabel('Search items').fill('Poplin Shirt Grey')
    await items.getByRole('list', { name: 'Sizes of the Poplin Shirt, Grey' }).getByRole('button', { name: /^(M|L|XL)\b.*in stock$/ }).first().click()
    await items.getByRole('button', { name: 'Continue with 1 item' }).click()
    await expect(items).toBeHidden()

    const payment = form.getByRole('group', { name: 'How the order is paid' })
    await expect(payment.getByRole('radio', { name: 'Cash on delivery' })).toBeChecked()
    await form.getByLabel('Mobile number').fill(nisha.typed)
    await expect(form.getByText('Cash on delivery has been stopped for this customer.', { exact: false })).toBeVisible()
    await expect(form.getByLabel('Email address')).toHaveValue(nisha.email)
    await expect(form.getByLabel('Full name')).toHaveValue('Nisha Verma')
    await expect(form.getByLabel('Landmark')).toHaveValue('Opposite the post office')
    await expect(form.getByLabel('PIN code')).toHaveValue('400050')

    // Nothing is chosen in place of cash on delivery: whoever takes the order says how it was paid.
    await expect(payment.getByRole('radio', { name: 'Cash on delivery' })).toHaveCount(0)
    await expect(payment.getByRole('radio', { checked: true })).toHaveCount(0)
    await form.getByRole('button', { name: 'Place order' }).click()
    await expect(payment.getByText('Choose how the order is paid.')).toBeVisible()
    await expect(arjun).toHaveURL(/\/admin\/orders\/new$/)

    // The number was somebody else’s: nothing of Nisha’s stays on the order, and what is typed since does.
    await form.getByLabel('Mobile number').fill(`98118 ${digits}`)
    await expect(form.getByText('New customer.')).toBeVisible()
    for (const label of ['Email address', 'Full name', 'PIN code', 'Flat, house no., building', 'Street, area, locality', 'Landmark']) await expect(form.getByLabel(label), label).toHaveValue('')
    await expect(payment.getByRole('radio', { name: 'Cash on delivery' })).toBeChecked()
    await form.getByLabel('Full name').fill('Rohan Mehta')
    await form.getByLabel('PIN code').fill('560001')
    await expect(form.getByRole('radio', { name: 'Standard delivery' })).toBeChecked()
    await form.getByLabel('Flat, house no., building').fill('22 Lavelle Road')
    await form.getByLabel('Street, area, locality').fill('Ashok Nagar')
    await form.getByRole('button', { name: 'Place order' }).click()
    await expect(arjun).toHaveURL(/\/admin\/orders\/SF-\d+$/)
    const number = arjun.url().split('/').pop()!
    const [placed] = await db<{ email: string; payment_status: string; landmark: string | null }[]>`select email, payment_status, shipping_address->>'landmark' as landmark from orders where number = ${number}`
    expect(placed).toEqual({ email: '', payment_status: 'cash_on_delivery', landmark: null })
    await arjun.context().close()
  })

  test('details opened before someone else corrected them are not written over theirs, and the latest is one press away', async ({ browser, viewport }) => {
    const order = await makeOrder()
    const priya = await office(browser, 'owner', viewport)
    const arjun = await office(browser, 'manager', viewport)
    for (const page of [priya, arjun]) await open(page, `/admin/orders/${order.number}`)
    const title = `Edit details of order ${order.number}`
    await step(arjun, 'Edit details', title, 'Save details', (dialog) => dialog.getByLabel('Flat, house no., building').fill('Flat 14B, Sea Breeze Apartments'))

    await main(priya).getByRole('button', { name: 'Edit details' }).click()
    const dialog = priya.getByRole('dialog', { name: title })
    await dialog.getByLabel('Full name').fill('Ananya S. Rao')
    await dialog.getByRole('button', { name: 'Save details' }).click()
    const refusal = dialog.getByRole('alert').filter({ hasText: 'Your changes were not saved.' })
    await expect(refusal).toContainText(/Arjun .+ changed this order at .+ Open the latest version to see their changes\./)
    await refusal.getByRole('button', { name: 'Open latest version' }).click()
    await expect(main(priya).getByText('Flat 14B, Sea Breeze Apartments').first()).toBeVisible()

    // From the latest version it is saved, and keeps the address.
    await priya.waitForLoadState('networkidle')
    await step(priya, 'Edit details', title, 'Save details', (again) => again.getByLabel('Full name').fill('Ananya S. Rao'))
    await expect(main(priya).getByText('Ananya S. Rao').first()).toBeVisible()
    await expect(main(priya).getByText('Flat 14B, Sea Breeze Apartments').first()).toBeVisible()
    await priya.context().close()
    await arjun.context().close()
  })

  test('a replacement is sent for a delivered order, with a delivery note in place of an invoice', async ({ browser, viewport }) => {
    const order = await makeOrder({ status: 'packed' })
    const arjun = await office(browser, 'manager', viewport)
    await open(arjun, `/admin/orders/${order.number}`)
    await dispatch(arjun, order.number, newAwb())
    await expect(chips(arjun)).toContainText('Dispatched')
    await main(arjun).getByRole('link', { name: 'Send a replacement' }).click()
    await expect(main(arjun).getByText(`Replacement for order ${order.number}, free of charge.`)).toBeVisible()
    await main(arjun).getByRole('button', { name: 'Send the replacement' }).click()
    await expect(arjun).toHaveURL(/\/admin\/orders\/SF-\d+$/)
    const number = arjun.url().split('/').pop()!
    expect(number).not.toBe(order.number)
    const [made2] = await db<{ id: string; total: number }[]>`select id, total from orders where number = ${number}`
    made.push(made2!.id)
    expect(made2!.total).toBe(0)
    await expect(chips(arjun)).toContainText('Replacement')
    await expect(chips(arjun)).toContainText('Free of charge')
    await expect(main(arjun).getByRole('link', { name: order.number }).first()).toBeVisible()
    await print(arjun, 'Delivery note')
    await expect(arjun.getByRole('heading', { level: 1, name: 'Delivery note' })).toBeVisible()
    await expect(arjun.getByText(number).first()).toBeVisible()
    await arjun.context().close()
  })

  test('a parcel that could not be delivered comes back and is sent again, and the customer reads so', async ({ page, browser, viewport }) => {
    const order = await makeOrder({ status: 'packed' })
    const neha = await office(browser, 'assistant', viewport)
    await open(neha, `/admin/orders/${order.number}`)
    await dispatch(neha, order.number, newAwb())
    await step(neha, 'Record failed delivery', 'Record a failed delivery attempt', 'Record the attempt', (dialog) => dialog.getByLabel('What happens next').selectOption('back'))
    await expect(chips(neha)).toContainText('Returning to us')
    await tracked(page, order.number)
    await expect(main(page).getByRole('heading', { name: 'Delivery not completed' })).toBeVisible()

    await open(neha, '/admin/orders')
    await neha.getByRole('navigation', { name: 'Orders by status' }).getByRole('link', { name: /^Returning to us/ }).click()
    await main(neha).getByRole('link', { name: order.number, exact: true }).click()
    await step(neha, 'Mark as returned to us', 'Mark as returned to us', `Mark order ${order.number} as returned to us`)
    await expect(chips(neha)).toContainText('Returned to us')
    const second = `8842${String(Date.now()).slice(-7)}`
    await dispatch(neha, order.number, second, 'Send again')
    await expect(chips(neha)).toContainText('Dispatched')
    await expect(main(neha).getByText('returned to us', { exact: false }).first()).toBeVisible()
    await tracked(page, order.number)
    await expect(main(page).getByText(`AWB ${second}`)).toBeVisible()
    await neha.context().close()
  })

  test('an order is held, released and moved back a step, and cash on delivery is followed until the courier has paid it', async ({ browser, viewport }) => {
    const order = await makeOrder({ cod: true })
    const arjun = await office(browser, 'manager', viewport)
    await open(arjun, `/admin/orders/${order.number}`)
    await step(arjun, 'Put on hold', `Put order ${order.number} on hold?`, 'Put on hold', (dialog) => dialog.getByLabel('Reason').fill('Customer is confirming the address'))
    await expect(chips(arjun)).toContainText('On hold')
    await expect(main(arjun).getByRole('button', { name: 'Mark as packed' })).toHaveCount(0)
    await main(arjun).getByRole('button', { name: 'Release from hold' }).click()
    await main(arjun).getByRole('button', { name: 'Mark as packed' }).click()
    await step(arjun, 'Move back to To pack', `Move order ${order.number} back to To pack?`, 'Move back to To pack', (dialog) => dialog.getByLabel('Reason').fill('The wrong size was packed'))
    await expect(chips(arjun)).toContainText('To pack')
    await main(arjun).getByRole('button', { name: 'Mark as packed' }).click()
    await dispatch(arjun, order.number, newAwb())

    // Marked as delivered by mistake, undone, and delivered again.
    await step(arjun, 'Mark as delivered', 'Mark as delivered', `Mark order ${order.number} as delivered`)
    await step(arjun, 'Undo Delivered', 'Undo Delivered?', 'Undo Delivered', (dialog) => dialog.getByLabel('Reason').fill('It was another order'))
    await expect(chips(arjun)).toContainText('Dispatched')
    await step(arjun, 'Mark as delivered', 'Mark as delivered', `Mark order ${order.number} as delivered`)
    await expect(main(arjun).getByText('Not yet paid to the shop by the courier.', { exact: false })).toBeVisible()

    await open(arjun, '/admin/orders/cash')
    await tick(main(arjun).getByRole('checkbox', { name: `Order ${order.number}` }))
    const reference = `N${Date.now()}`
    await step(arjun, 'Record the courier’s payment', 'Record the payment from Delhivery', /^Record ₹/, (dialog) => dialog.getByLabel('Payment reference (UTR)').fill(reference))
    await expect(main(arjun).getByText(reference).first()).toBeVisible()
    await check(arjun)
    await open(arjun, `/admin/orders/${order.number}`)
    await expect(main(arjun).getByText(`Paid to the shop by the courier on`, { exact: false })).toBeVisible()
    // Delivered can no longer be undone, and the page says why.
    await expect(main(arjun).getByRole('button', { name: 'Undo Delivered' })).toHaveCount(0)
    await expect(main(arjun).getByText('so its delivery cannot be undone until that payment is removed.', { exact: false })).toBeVisible()
    await arjun.context().close()
  })

  test('an unpaid order is confirmed when it is paid another way, or its items are released', async ({ browser, viewport }) => {
    const [paid, dropped] = [await makeUnpaid(), await makeUnpaid()]
    const arjun = await office(browser, 'manager', viewport)
    await open(arjun, `/admin/orders/${paid.number}`)
    await step(arjun, 'Mark as paid', 'Mark as paid', `Mark order ${paid.number} as paid`, (dialog) => dialog.getByLabel('Payment reference (UTR)').fill('612233445566'))
    await expect(chips(arjun)).toContainText('To pack')
    await expect(chips(arjun)).toContainText('Paid')

    const before = await stockOf(dropped)
    await open(arjun, `/admin/orders/${dropped.number}`)
    await step(arjun, `Release the items of order ${dropped.number}`, `Release the items of order ${dropped.number}?`, 'Release the items')
    await expect(chips(arjun)).toContainText('Cancelled')
    expect(await stockOf(dropped)).toBe(before + 1)
    await arjun.context().close()
  })

  test('several orders are packed, printed, dispatched and downloaded together', async ({ browser, viewport }) => {
    const both = [await makeOrder(), await makeOrder({ cod: true })]
    const later = await makeOrder()
    const priya = await office(browser, 'owner', viewport)
    await open(priya, '/admin/orders')
    const tickBoth = async () => {
      for (const order of both) await tick(main(priya).getByRole('checkbox', { name: `Tick order ${order.number}` }))
      await expect(main(priya).getByText('2 orders ticked')).toBeVisible()
    }
    await tickBoth()
    await check(priya)
    await noSidewaysScroll(priya)
    // One ticked while the others are being saved keeps its tick.
    let answer = () => {}
    const held = new Promise<void>((resolve) => (answer = resolve))
    await priya.route('**/admin/orders*', async (route) => {
      if (route.request().method() === 'POST') await held
      await route.continue()
    })
    const another = main(priya).getByRole('checkbox', { name: `Tick order ${later.number}` })
    await main(priya).getByRole('button', { name: 'Mark as packed' }).click()
    await tick(another)
    await expect(main(priya).getByText('3 orders ticked')).toBeVisible()
    answer()
    await expect(priya.getByRole('status').filter({ hasText: '2 orders marked as packed.' })).toBeVisible()
    await expect(main(priya).getByText('1 order ticked')).toBeVisible()
    await expect(another).toBeChecked()
    await priya.unroute('**/admin/orders*')
    await tick(another, false)

    await tickBoth()
    const download = priya.waitForEvent('download')
    await main(priya).getByRole('link', { name: 'Download', exact: true }).click()
    const file = await download
    expect(file.suggestedFilename()).toMatch(/\.csv$/)
    const rows = readFileSync(await file.path(), 'utf8')
    for (const order of both) expect(rows).toContain(order.number)

    await main(priya).getByRole('link', { name: 'Packing slips' }).click()
    for (const order of both) await expect(priya.getByText(order.number).first()).toBeVisible()
    await expect(priya.getByText('The Oxford Shirt').first()).toBeVisible()
    // A long SKU goes on to a second line on a phone: the quantity stays in view, on the picking list too.
    const skus = await db<{ id: number; sku: string }[]>`select v.id, v.sku from variants v join order_lines l on l.variant_id = v.id where l.order_id in ${db(both.map((o) => o.id))}`
    await db`update variants set sku = 'STITCH-OXFORD-WHITE-42-L' where id = ${skus[0]!.id}`
    try {
      for (const paper of [`packing-slips?orders=${both.map((o) => o.number).join(',')}`, `picking-list?orders=${later.number}`]) {
        await open(priya, `/admin/orders/${paper}`)
        await expect(priya.getByText('STITCH-OXFORD-WHITE-42-L').first()).toBeVisible()
        await expect(priya.getByRole('columnheader', { name: 'Quantity' }).first()).toBeInViewport({ ratio: 1 })
        await check(priya)
        await noSidewaysScroll(priya)
      }
    } finally {
      await db`update variants set sku = ${skus[0]!.sku} where id = ${skus[0]!.id}`
    }
    await open(priya, `/admin/orders/labels?orders=${both.map((o) => o.number).join(',')}`)
    await expect(priya.getByText('Carter Road, Bandra West')).toHaveCount(2)
    // An ordinary address typed in capitals, with instructions, prints smaller: the address to return to stays within the space a printer reaches.
    await db`
      update orders set delivery_instructions = 'CALL ON THIS NUMBER BEFORE DELIVERY. SHOP OPENS 10 AM.',
        shipping_address = shipping_address || ${db.json({ fullName: 'LAKSHMI NARASIMHA ENTERPRISES C/O VENKATESWARA RAO', line1: 'SHOP NO 14, SRI SAI COMPLEX, MAIN BAZAAR ROAD', line2: 'BESIDE VIJAYA BANK, GANDHI CHOWK', landmark: 'OPPOSITE THE MUNICIPAL OFFICE' })}
      where id = ${both[1]!.id}`
    await priya.reload()
    const label = (order: Made) => priya.getByRole('article', { name: `Address label for order ${order.number}` })
    await expect(label(both[1]!)).toContainText('GANDHI CHOWK')
    const free = (order: Made) =>
      label(order).evaluate((sheet) => {
        const { paddingBottom } = getComputedStyle(sheet)
        return Math.round(sheet.getBoundingClientRect().bottom - parseFloat(paddingBottom) - sheet.lastElementChild!.getBoundingClientRect().bottom)
      })
    // The label's size is remembered in this browser.
    for (const size of ['a4', 'roll']) {
      if (size === 'roll') {
        await priya.getByLabel('Label size').selectOption({ label: 'Label printer, 100 × 150 mm' })
        await priya.reload()
        await expect(priya.getByLabel('Label size')).toHaveValue('roll')
      }
      await priya.emulateMedia({ media: 'print' })
      for (const order of both) expect(await free(order), `${order.number}, ${size}`).toBeGreaterThanOrEqual(0)
      await priya.emulateMedia({ media: 'screen' })
    }
    await check(priya)
    await noSidewaysScroll(priya)

    await open(priya, '/admin/orders')
    await tickBoth()
    await main(priya).getByRole('link', { name: 'GST invoices' }).click()
    await expect(priya.getByRole('heading', { level: 1, name: 'Tax invoice' })).toHaveCount(2)
    await expect(priya.getByText('Original for recipient')).toHaveCount(2)
    await check(priya)
    await noSidewaysScroll(priya)

    await open(priya, '/admin/orders')
    await tickBoth()
    await main(priya).getByRole('link', { name: 'Mark as dispatched' }).click()
    await expect(priya.getByRole('heading', { level: 1, name: 'Dispatch orders' })).toBeVisible()
    await check(priya)
    await noSidewaysScroll(priya)
    // An AWB that is too short is refused beside its field; the other order is dispatched meanwhile.
    const [first, second] = both as [Made, Made]
    await main(priya).getByLabel(`AWB for order ${first.number}`).fill(newAwb())
    await main(priya).getByLabel(`AWB for order ${second.number}`).fill('12')
    await main(priya).getByRole('button', { name: /as dispatched$/ }).click()
    await expect(main(priya).getByText('1 order not dispatched. Please check the details marked.')).toBeVisible()
    await expect(main(priya).getByLabel(`AWB for order ${second.number}`)).toBeFocused()
    await main(priya).getByLabel(`AWB for order ${second.number}`).fill(`8842${String(Date.now()).slice(-7)}`)
    await main(priya).getByRole('button', { name: /as dispatched$/ }).click()
    await expect
      .poll(async () => (await db<{ n: number }[]>`select count(*)::int as n from orders where id in ${db(both.map((o) => o.id))} and status = 'shipped'`)[0]!.n)
      .toBe(2)
    await priya.context().close()
  })

  test('an order is found by its AWB, and one past its delivery date is listed as running late', async ({ browser, viewport }) => {
    const order = await makeOrder({ status: 'packed', arrivesIn: -2 })
    const neha = await office(browser, 'assistant', viewport)
    await open(neha, `/admin/orders/${order.number}`)
    const awb = newAwb()
    await dispatch(neha, order.number, awb)
    // Dispatching late asks for a new date; this one's is put back into the past.
    await db`update orders set estimated_delivery = ${istDate(new Date(Date.now() - 2 * 86_400_000))} where id = ${order.id}`

    await open(neha, '/admin/orders')
    await main(neha).getByLabel('Search').fill(awb)
    await main(neha).getByRole('button', { name: 'Apply filters' }).click()
    await expect(neha).toHaveURL(new RegExp(`q=${awb}`))
    await expect(main(neha).getByRole('link', { name: order.number, exact: true })).toBeVisible()
    await expect(main(neha).getByText('Running late', { exact: true }).last()).toBeVisible()
    // Downloads are for managers and owners.
    await expect(main(neha).getByRole('link', { name: /as a spreadsheet$/ })).toHaveCount(0)

    await open(neha, '/admin')
    const late = main(neha).getByRole('region', { name: 'Deliveries running late' })
    await expect(late.getByRole('link', { name: new RegExp(order.number) }).first()).toBeVisible()
    await expect(neha.getByRole('navigation').getByRole('link', { name: /^Orders/ }).first()).toBeVisible()
    await neha.goto('/admin/orders/gst')
    await expect(neha.getByRole('heading', { level: 1, name: 'Tax invoices' })).toHaveCount(0)
    await neha.context().close()

    const arjun = await office(browser, 'manager', viewport)
    await open(arjun, '/admin/orders/gst')
    await expect(main(arjun).getByRole('heading', { name: 'Credit notes', exact: true })).toBeVisible()
    await check(arjun)
    await arjun.context().close()
  })
})
