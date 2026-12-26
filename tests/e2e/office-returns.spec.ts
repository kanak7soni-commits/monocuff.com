import { expect, test, type Page } from './base'
import { confirm, deliveredOrder, dialog, inStock, look, newCustomer, signInCustomer } from './customers'
import { latestMessage, restorePolicies, setPolicies, stockOf } from './helpers'
import { db, main, openOffice, toast } from './office'

/*
 * What staff can do about a return beyond the usual steps (admin-aorders.spec.ts), at 1440 px and
 * 390 px: book one for a customer, change an item and the pickup, let the customer send the parcel,
 * refund one item and then the other, refuse an item and send it back or not, close a return, and the
 * owner's return rules on the shop.
 */

const OXFORD = { slug: 'the-oxford-shirt', colour: 'White', size: 'L' }
const POPLIN = { slug: 'the-poplin-shirt', colour: 'Light blue', size: 'L' }

test.beforeEach(async () => {
  await inStock(OXFORD.slug, OXFORD.colour, 'M')
  await inStock(OXFORD.slug, OXFORD.colour, 'XL')
})
test.afterAll(async ({ browser }) => {
  await restorePolicies(browser)
})

const state = (page: Page) => main(page).locator('header').first()

/** Books a return from the order's page: the first item exchanged for `size`, any other refunded. */
async function book(page: Page, order: string, size: string): Promise<string> {
  await openOffice(page, `/admin/orders/${order}`, 'manager')
  await main(page).getByRole('link', { name: 'Book a return' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Book a return' })).toBeVisible()
  await page.waitForLoadState('networkidle')
  const items = main(page).getByRole('checkbox')
  await expect(items.first()).toBeVisible()
  for (let i = 0; i < (await items.count()); i++) await items.nth(i).press('Space')
  const reasons = main(page).getByLabel('Reason', { exact: true })
  for (let i = 0; i < (await reasons.count()); i++) await reasons.nth(i).selectOption({ label: 'Too big' })
  await main(page).getByLabel('Refund or exchange').first().selectOption({ label: `Exchange for size ${size}` })
  await look(page, 'Book a return')
  await main(page).getByRole('button', { name: 'Book return' }).click()
  const heading = page.getByRole('heading', { level: 1, name: /^Return RT-/ })
  await expect(heading).toBeVisible()
  return (await heading.innerText()).replace('Return ', '')
}

/** An order's only item, returned and checked: accepted, or not. */
async function receivedReturn(order: { id: string }, accepted: boolean): Promise<string> {
  const [next] = await db<{ n: number }[]>`select nextval('return_number_seq')::int as n`
  const number = `RT-${String(next!.n).padStart(4, '0')}`
  const [ret] = await db<{ id: string }[]>`
    insert into returns (number, order_id, status, resolution, refund_to, refund_amount, pickup_date, pickup_address)
    select ${number}, id, 'received', 'refund', 'original', ${accepted ? db`total` : 0}, current_date, shipping_address from orders where id = ${order.id} returning id`
  await db`insert into return_lines (return_id, order_line_id, quantity, reason, paid, accepted, refusal, received_quantity)
    select ${ret!.id}, id, 1, 'Too big', unit_price, ${accepted}, ${accepted ? null : 'The item has been worn'}, 1 from order_lines where order_id = ${order.id}`
  return number
}

/** How many messages a customer has been written. */
const messagesTo = async (customer: { email: string; mobile: string }) => (await db<{ n: number }[]>`select count(*)::int as n from outbox where recipient in (${customer.email}, ${customer.mobile})`)[0]!.n

test('a return booked by staff: an item changed to a refund, the pickup changed, then sent by the customer', async ({ page }) => {
  const customer = await newCustomer({ guest: true })
  const order = await deliveredOrder(customer, [OXFORD])
  const number = await book(page, order.number, 'M')
  expect((await latestMessage(customer.email, 'return-scheduled')).body).toContain(number)
  await expect(main(page).getByText('Exchange for size M').filter({ visible: true }).first()).toBeVisible()

  const item = await dialog(page, /^Change the outcome/, 'Change outcome')
  await item.getByLabel('Outcome').selectOption({ label: 'Refund' })
  await confirm(item, 'Change outcome')
  expect((await latestMessage(customer.email, 'return-changed')).body).toContain(number)

  const pickup = await dialog(page, 'Change pickup', 'Change pickup')
  await pickup.getByLabel('Flat or house number and building').fill('Flat 4, 9 Church Street')
  await confirm(pickup, 'Save pickup')
  await expect(main(page).getByText('Flat 4, 9 Church Street').first()).toBeVisible()
  expect((await latestMessage(customer.email, 'return-pickup-changed')).body).toContain('9 Church Street')

  const sends = await dialog(page, 'The customer sends it', 'The customer sends it')
  await sends.getByLabel('Customer’s courier').fill('India Post')
  await sends.getByLabel('AWB').fill('EA123456789IN')
  await confirm(sends, 'Save')
  await expect(main(page).getByText('EA123456789IN').first()).toBeVisible()
  await expect(state(page)).toContainText('Awaiting the parcel')
  await look(page, 'a return the customer sends')
})

test('a return of a stall sale, changed to an exchange, asks for the address the new size is sent to', async ({ page }) => {
  const order = await deliveredOrder(await newCustomer({ guest: true }), [OXFORD])
  // Handed over at a stall, so no address is known; the customer sends the parcel, for a refund.
  await db`update orders set source = 'stall', shipping_address = shipping_address || ${db.json({ line1: '', line2: '', city: '', pin: '' })} where id = ${order.id}`
  await openOffice(page, `/admin/orders/${order.number}/return`, 'manager')
  await page.waitForLoadState('networkidle')
  await main(page).getByRole('checkbox').first().press('Space')
  await main(page).getByLabel('Reason', { exact: true }).selectOption({ label: 'Too big' })
  await main(page).getByText('Sent by the customer', { exact: true }).click()
  await main(page).getByRole('button', { name: 'Book return' }).click()
  await expect(page.getByRole('heading', { level: 1, name: /^Return RT-/ })).toBeVisible()

  const item = await dialog(page, /^Change the outcome/, 'Change outcome')
  await expect(item.getByText('This order was handed over at a stall, so it has no address. Enter the delivery address for the new size.')).toBeVisible()
  await item.getByLabel('Outcome').selectOption({ label: 'Exchange for size M' })
  await item.getByRole('button', { name: 'Change outcome' }).click()
  await expect(item.getByLabel('Flat or house number and building')).toBeFocused()
  await expect(item.getByText('Enter a 6-digit PIN code, for example 400050.')).toBeVisible()
  await expect(item.getByLabel('Outcome')).toHaveValue('M')
  await item.getByLabel('Flat or house number and building').fill('Flat 4, 9 Church Street')
  await item.getByLabel('Street, area or locality').fill('Ashok Nagar')
  await item.getByLabel('City').fill('Bengaluru')
  await item.getByLabel('PIN code').fill('560001')
  await look(page, 'a new size that needs an address')
  await confirm(item, 'Change outcome')
  await expect(main(page).getByText('Exchange for size M').filter({ visible: true }).first()).toBeVisible()
  await expect(main(page).getByText('Flat 4, 9 Church Street').first()).toBeVisible()
})

test('a pickup opened before someone else changed it is not written over theirs, and the latest is one press away', async ({ page, browser }) => {
  const order = await deliveredOrder(await newCustomer({ guest: true }), [OXFORD])
  const number = await book(page, order.number, 'M')
  const priya = await (await browser.newContext({ locale: 'en-IN', timezoneId: 'Asia/Kolkata' })).newPage()
  await openOffice(priya, `/admin/returns/${number}`)

  const old = await dialog(page, 'Change pickup', 'Change pickup')
  const hers = await dialog(priya, 'Change pickup', 'Change pickup')
  await hers.getByLabel('Flat or house number and building').fill('Flat 4, 9 Church Street')
  await confirm(hers, 'Save pickup')
  await old.getByLabel('Landmark').fill('Opposite the park')
  await old.getByRole('button', { name: 'Save pickup' }).click()
  const refusal = old.getByRole('alert').filter({ hasText: 'Your changes were not saved.' })
  await expect(refusal).toContainText(/Priya .+ changed this return at .+ Open the latest version to see their changes\./)
  await refusal.getByRole('button', { name: 'Open latest version' }).click()
  await expect(main(page).getByText('Flat 4, 9 Church Street').first()).toBeVisible()

  // From the latest version it is saved, and keeps the address.
  const again = await dialog(page, 'Change pickup', 'Change pickup')
  await again.getByLabel('Landmark').fill('Opposite the park')
  await confirm(again, 'Save pickup')
  await expect(main(page).getByText('Opposite the park').first()).toBeVisible()
  await expect(main(page).getByText('Flat 4, 9 Church Street').first()).toBeVisible()
  await priya.context().close()
})

test('one item refunded before the new size of the other is sent: the return is still to complete, and the other can be refunded as well', async ({ page, browser }) => {
  await setPolicies(browser, {}, { 'Delivery of the new size': 'Sent afterwards' })
  const customer = await newCustomer({ guest: true })
  const order = await deliveredOrder(customer, [OXFORD, POPLIN])
  const number = await book(page, order.number, 'M')
  await confirm(await dialog(page, 'Mark as picked up', /picked up\?$/), `Mark return ${number} as picked up`)
  await confirm(await dialog(page, 'Mark as received', 'Receive return'), `Mark return ${number} as received`)
  await expect(main(page).getByRole('button', { name: 'Send the new size' })).toBeVisible()
  const refund = async () => confirm(await dialog(page, /^Refund ₹/, 'Refund return'), `Refund return ${number}`)
  await refund()
  await expect(state(page)).toContainText('Refunded')
  await expect(state(page)).toContainText('Parcel to send')
  await look(page, 'a refunded return with a new size to send')

  await openOffice(page, '/admin/returns?status=to_complete', 'manager')
  await expect(main(page).getByRole('link', { name: number }).filter({ visible: true }).first()).toBeVisible()
  await look(page, 'the returns to complete')

  await openOffice(page, `/admin/returns/${number}`, 'manager')
  const item = await dialog(page, /^Change the outcome/, 'Change outcome')
  await item.getByLabel('Outcome').selectOption({ label: 'Refund' })
  await confirm(item, 'Change outcome')
  await expect(state(page)).toContainText('Received')
  await expect(main(page).getByText('Still to be refunded')).toBeVisible()
  await refund()
  await expect(state(page)).toContainText('Refunded')
  await expect(state(page)).not.toContainText('Parcel to send')
  await expect(main(page).getByRole('button', { name: /^Refund ₹/ })).toHaveCount(0)
  // Each item once: the two refunds come to what was paid.
  const paid = await db<{ amount: number }[]>`select r.amount from refunds r join returns t on t.id = r.return_id where t.number = ${number} and r.status = 'processed'`
  expect(paid).toHaveLength(2)
  expect(paid.reduce((t, r) => t + r.amount, 0)).toBe(order.total)
  await look(page, 'a return refunded twice')
  await restorePolicies(browser)
})

test('an item refused with a reason is sent back, and the return ends with nothing refunded', async ({ page }) => {
  const customer = await newCustomer({ guest: true })
  const order = await deliveredOrder(customer, [OXFORD])
  const number = await book(page, order.number, 'M')
  const item = await dialog(page, /^Change the outcome/, 'Change outcome')
  await item.getByLabel('Outcome').selectOption({ label: 'Refund' })
  await confirm(item, 'Change outcome')
  await confirm(await dialog(page, 'Mark as picked up', /picked up\?$/), `Mark return ${number} as picked up`)

  const receive = await dialog(page, 'Mark as received', 'Receive return')
  await receive.getByText('Do not accept this item', { exact: true }).click()
  await receive.getByRole('button', { name: `Mark return ${number} as received` }).click()
  // The customer reads the reason, so it is asked for.
  await expect(receive.getByRole('alert').first()).toBeVisible()
  await receive.getByLabel('Reason for the customer').fill('The item has been worn and washed')
  await confirm(receive, `Mark return ${number} as received`)
  expect((await latestMessage(customer.email, 'return-received')).body).toContain('The item has been worn and washed')

  const back = await dialog(page, 'Send back to the customer', 'Send back to the customer')
  await back.getByLabel('AWB').fill('77310009999')
  await confirm(back, 'Mark as sent back')
  await expect(state(page)).toContainText('Closed')
  expect((await latestMessage(customer.email, 'return-sent-back')).body).toContain('77310009999')
  await look(page, 'a closed return')
})

test('a return marked as received by mistake is expected again, its item out of stock and the customer told', async ({ page }) => {
  const customer = await newCustomer({ guest: true })
  const order = await deliveredOrder(customer, [OXFORD, POPLIN])
  const number = await book(page, order.number, 'M')
  await confirm(await dialog(page, 'Mark as picked up', /picked up\?$/), `Mark return ${number} as picked up`)
  const stock = () => stockOf(POPLIN.slug, POPLIN.size, POPLIN.colour)
  const before = await stock()
  const receive = async () => confirm(await dialog(page, 'Mark as received', 'Receive return'), `Mark return ${number} as received`)
  await receive()
  await expect(state(page)).toContainText('Received')
  expect(await stock()).toBe(before + 1)

  const undo = await dialog(page, 'Undo Received', 'Undo Received?')
  await expect(undo).toContainText('Its status changes back to Picked up, and 2 items returned to stock are taken out, unless the stock has been counted since.')
  await expect(undo.getByRole('checkbox', { name: 'Notify the customer' })).toBeChecked()
  await expect(undo).toContainText('The message says that the parcel has not reached us yet.')
  await look(page, 'Undo Received')
  await undo.getByLabel('Reason').fill('The parcel of another customer had come')
  await confirm(undo, 'Undo Received')
  await expect(toast(page, new RegExp(`^Return ${number} is no longer marked as received\\. 2 items taken out of stock\\. A message is queued`))).toBeVisible()
  await expect(state(page)).toContainText('Picked up')
  expect(await stock()).toBe(before)
  expect((await latestMessage(customer.email, 'return-corrected')).body).toContain('Your parcel has not reached us yet.')
  await expect(main(page).getByText('Received status withdrawn').first()).toBeVisible()
  await look(page, 'a return no longer marked as received')

  await receive()
  await expect(state(page)).toContainText('Received')
  expect(await stock()).toBe(before + 1)

  // Now it is here, and one of its items was not checked correctly: what is in stock stays there until the new check.
  const written = await messagesTo(customer)
  const again = await dialog(page, 'Check items again', 'Check items again?')
  await expect(again).toContainText('Its status changes back to Picked up until you mark it as received again. 2 items returned to stock stay there, and the new check corrects the number.')
  await expect(again.getByRole('checkbox')).toHaveCount(0)
  await look(page, 'Check items again')
  await again.getByLabel('Reason').fill('A stain was found on the poplin shirt')
  await confirm(again, 'Check items again')
  await expect(toast(page, `Return ${number} is no longer marked as received. Please check its items, then mark it as received again.`)).toBeVisible()
  await expect(state(page)).toContainText('Picked up')
  expect(await stock()).toBe(before + 1)
  expect(await messagesTo(customer)).toBe(written)
  const check = await dialog(page, 'Mark as received', 'Receive return')
  await check.getByRole('group', { name: /Poplin/ }).getByLabel('Return to stock').fill('0')
  await confirm(check, `Mark return ${number} as received`)
  await expect(state(page)).toContainText('Received')
  expect(await stock()).toBe(before)
  await look(page, 'a return checked again')
})

test('the owner’s return rules: a fee and a new size sent afterwards, on the shop, in a return and in the account', async ({ page, browser }) => {
  await setPolicies(browser, { 'Return fee': '99' }, { 'Delivery of the new size': 'Sent afterwards' })
  await page.goto('/help/returns')
  await expect(main(page).getByText(/fee of ₹99/).first()).toBeVisible()
  await page.goto('/products/the-oxford-shirt')
  await expect(main(page).getByText(/for a fee of ₹99/).filter({ visible: true }).first()).toBeVisible()

  const customer = await newCustomer()
  const order = await deliveredOrder(customer, [OXFORD])
  const number = await book(page, order.number, 'XL')
  await confirm(await dialog(page, 'Mark as picked up', /picked up\?$/), `Mark return ${number} as picked up`)
  await confirm(await dialog(page, 'Mark as received', 'Receive return'), `Mark return ${number} as received`)
  await expect(main(page).getByRole('button', { name: 'Send the new size' })).toBeVisible()

  const theirs = await signInCustomer(browser, customer, `/account/orders/${order.number}`)
  await expect(main(theirs).getByText(/size XL/i).first()).toBeVisible()
  await look(theirs, 'an order whose new size is still to be sent')
  await test.info().attach('to-send', { body: await theirs.screenshot({ fullPage: true }), contentType: 'image/png' })

  const send = await dialog(page, 'Send the new size', 'Send the new size')
  await send.getByLabel('AWB').fill('77310008888')
  await confirm(send, 'Mark the new size as sent')
  await expect(state(page)).toContainText('Exchanged')
  expect((await latestMessage(customer.email, 'return-new-size-sent')).body).toContain('77310008888')
  await theirs.reload()
  await expect(main(theirs).getByText('77310008888').first()).toBeVisible()
  await theirs.context().close()

  // Without exchanges, the home page offers returns alone.
  await setPolicies(browser, { 'Return fee': '0' }, { Exchanges: 'Not offered' })
  await page.goto('/')
  const promise = main(page).getByText(/^Free returns (within|and size exchanges)/)
  await expect(promise.first()).toBeAttached()
  await expect(promise.first()).not.toContainText('exchanges')
  await restorePolicies(browser)
  await page.goto('/')
  await expect(promise.first()).toContainText('and size exchanges')
})

test('two pieces are exchanged only for a size with two left, and a return refunds no more than was collected for the order', async ({ page, browser }) => {
  const customer = await newCustomer()
  const order = await deliveredOrder(customer, [OXFORD], { inCash: true })
  // Two pieces, of which the courier collected ₹1,200 at the door.
  await db`update order_lines set quantity = 2, taxable = taxable * 2, tax = tax * 2 where order_id = ${order.id}`
  await db`update payments set amount = 1200_00 where order_id = ${order.id}`
  await db`update variants v set stock = 1 from products p, product_colours c where p.id = v.product_id and c.id = v.colour_id and p.slug = ${OXFORD.slug} and c.name = ${OXFORD.colour} and v.size = 'M'`

  await openOffice(page, `/admin/orders/${order.number}/return`, 'manager')
  const [item, outcome, quantity] = [main(page).getByRole('checkbox').first(), main(page).getByLabel('Refund or exchange'), main(page).getByLabel('Quantity', { exact: true })]
  await item.press('Space')
  await expect(outcome.getByRole('option', { name: 'Exchange for size M, only 1 left' })).toBeDisabled()
  await expect(main(page).getByText('Refund once received: ₹1,200, limited to the amount available to refund on this order')).toBeVisible()
  await quantity.selectOption('1')
  await outcome.selectOption({ label: 'Exchange for size M' })
  await quantity.selectOption('2')
  await expect(outcome).toHaveValue('refund')
  await look(page, 'a return limited to what was collected')

  const theirs = await signInCustomer(browser, customer, `/account/orders/${order.number}/return`)
  await expect(async () => {
    await main(theirs).getByRole('combobox', { name: 'Reason for return' }).selectOption('Too big')
    await expect(main(theirs).getByText('Your refund is limited to the amount you paid for this order, less any refund already issued or due.')).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 30_000 })
  await look(theirs, 'the customer’s form of the same order')
  await theirs.context().close()
})

test('an item not accepted that the customer does not want back is not sent, and only then is the return closed', async ({ page }) => {
  const customer = await newCustomer({ guest: true })
  const number = await receivedReturn(await deliveredOrder(customer, [POPLIN]), false)
  await openOffice(page, `/admin/returns/${number}`, 'manager')
  const before = await messagesTo(customer)
  // The item is the customer's: the return cannot simply be closed.
  await expect(main(page).getByRole('button', { name: 'Send back to the customer' })).toBeVisible()
  await expect(main(page).getByRole('button', { name: 'Close without a refund' })).toHaveCount(0)
  const kept = await dialog(page, 'The customer does not want them back', 'The customer does not want the items back')
  await kept.getByLabel('Note').fill('Told us by phone.')
  await confirm(kept, 'Do not send them back')
  await expect(state(page)).toContainText('Closed')
  await expect(main(page).getByRole('button', { name: 'Send back to the customer' })).toHaveCount(0)
  await expect(main(page).getByText('Told us by phone.').first()).toBeVisible()
  expect(await messagesTo(customer)).toBe(before)
  await look(page, 'a return whose items are not sent back')
})

test('a return closed by hand says why, and tells the customer nothing', async ({ page }) => {
  const customer = await newCustomer({ guest: true })
  const number = await receivedReturn(await deliveredOrder(customer, [POPLIN]), true)
  await openOffice(page, `/admin/returns/${number}`, 'manager')
  const before = await messagesTo(customer)
  await confirm(await dialog(page, 'Close without a refund', `Close return ${number} without a refund?`), `Close return ${number}`)
  await expect(state(page)).toContainText('Closed')
  await expect(toast(page, /closed/i).last()).toBeVisible()
  expect(await messagesTo(customer)).toBe(before)
  await look(page, 'a return closed by hand')
  await test.info().attach('closed', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' })
})
