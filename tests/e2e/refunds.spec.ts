import { expect, test, tick, type Browser, type Page } from './base'
import { confirm, deliveredOrder, dialog, look, newCustomer } from './customers'
import { db, main, openOffice, toast } from './office'

/*
 * Refunds that must not reach a customer twice, or in part: one the payment provider is being asked to pay, or did
 * not confirm (the test gateway always answers, so the state is made in the database), and the refund of a return,
 * or the account it goes to, on a page opened before a colleague's change.
 */

const POPLIN = { slug: 'the-poplin-shirt', colour: 'White', size: 'M' }
const OXFORD = { slug: 'the-oxford-shirt', colour: 'White', size: 'M' }

test.afterAll(async () => {
  await db.end()
})

const state = (page: Page) => main(page).locator('header').first()
const BEING_PAID = 'The payment provider is being asked to pay this refund. Please reload the page in a few minutes.'
const NOT_MADE = 'The payment provider has not made this refund'
const LOOK_IT_UP = 'The payment provider may have made this refund. Please look it up in the provider’s dashboard, then tick the box to confirm that it has not been made.'

/** A refund of a card payment, recorded and not paid: the provider has been asked for it, and may take another minute to answer. */
async function asked(order: { id: string }, amount: number, returnId: string | null = null): Promise<string> {
  const [refund] = await db<{ id: string }[]>`
    insert into refunds (order_id, payment_id, return_id, amount, method, reason, status, asked_until, staff_id)
    select ${order.id}, p.id, ${returnId}, ${amount}, 'original', ${returnId ? 'returned' : 'goodwill'}, 'pending', now() + interval '10 minutes', s.id
    from payments p, staff s where p.order_id = ${order.id} and s.email = 'arjun@stitchford.com' returning id`
  return refund!.id
}
/** Its time to answer is over. */
const timeUp = (id: string) => db`update refunds set asked_until = now() - interval '1 minute' where id = ${id}`
const refundsOf = (order: { id: string }) => db<{ amount: number; status: string; method: string; reference: string | null }[]>`select amount, status, method, provider_ref as reference from refunds where order_id = ${order.id} order by created_at`

/** A return of a whole order, received and accepted: the items for a refund, the one named for size L. */
async function received(order: { id: string }, forSizeL?: string): Promise<{ id: string; number: string }> {
  const [next] = await db<{ n: number }[]>`select nextval('return_number_seq')::int as n`
  const number = `RT-${String(next!.n).padStart(4, '0')}`
  const [ret] = await db<{ id: string }[]>`
    insert into returns (number, order_id, status, resolution, refund_to, refund_amount, sent_by, exchange_at, pickup_address)
    select ${number}, id, 'received', 'refund', 'original', (select sum(unit_price) from order_lines where order_id = orders.id and product_slug is distinct from ${forSizeL ?? null}), 'customer', 'after', shipping_address
    from orders where id = ${order.id} returning id`
  await db`insert into return_lines (return_id, order_line_id, quantity, reason, paid, accepted, received_quantity, exchange_size)
    select ${ret!.id}, id, 1, 'Too small', unit_price, true, 1, case when product_slug = ${forSizeL ?? null} then 'L' end from order_lines where order_id = ${order.id} order by id`
  return { id: ret!.id, number }
}

/** A colleague at another computer. */
async function manager(browser: Browser, path: string): Promise<Page> {
  const page = await (await browser.newContext({ locale: 'en-IN', timezoneId: 'Asia/Kolkata' })).newPage()
  await openOffice(page, path, 'manager')
  return page
}
const CHANGED = /^Arjun .+ changed this return at .+ Open the latest version to see their changes\./

test('a refund the payment provider is asked to pay has no other way while it may answer, and is then paid by hand or withdrawn only once it has been looked up', async ({ page }) => {
  const order = await deliveredOrder(await newCustomer({ guest: true }), [POPLIN])
  const [first, second] = [await asked(order, 249_00), await asked(order, 100_00)]
  await openOffice(page, `/admin/orders/${order.number}`)
  await expect(main(page).getByText(BEING_PAID)).toHaveCount(2)
  await expect(main(page).getByRole('button', { name: /^(Pay|Withdraw) refund/ })).toHaveCount(0)
  await look(page, 'an order whose refund is being asked for')

  await timeUp(first)
  await timeUp(second)
  await page.reload()
  await expect(main(page).getByText('The payment provider did not confirm it.')).toHaveCount(2)
  // To a UPI ID: only once staff say that it has not been paid already. Asking the provider again needs no such word.
  const pay = await dialog(page, 'Pay refund of ₹249', 'Pay this refund?')
  const checked = pay.getByRole('checkbox', { name: NOT_MADE })
  await expect(checked).toHaveCount(0)
  await tick(pay.getByRole('radio', { name: 'UPI ID' }))
  await pay.getByLabel('Customer’s UPI ID').fill('meera@okicici')
  await pay.getByLabel('Transfer reference (UTR)').fill('612233445566')
  await pay.getByRole('button', { name: 'Pay refund of ₹249' }).click()
  await expect(pay.getByRole('alert')).toHaveText(LOOK_IT_UP)
  expect((await refundsOf(order)).map((r) => r.status)).toEqual(['pending', 'pending'])
  await look(page, 'a refund to look up before it is paid')
  await tick(checked)
  await confirm(pay, 'Pay refund of ₹249')
  await expect(toast(page, `₹249 refunded on order ${order.number}.`)).toBeVisible()

  const withdraw = await dialog(page, 'Withdraw refund of ₹100', 'Withdraw this refund?')
  await withdraw.getByLabel('Reason').fill('Given at the shop')
  await withdraw.getByRole('button', { name: 'Withdraw refund of ₹100' }).click()
  await expect(withdraw.getByRole('alert')).toHaveText(LOOK_IT_UP)
  await tick(withdraw.getByRole('checkbox', { name: NOT_MADE }))
  await confirm(withdraw, 'Withdraw refund of ₹100')
  expect(await refundsOf(order)).toEqual([{ amount: 249_00, status: 'processed', method: 'upi', reference: '612233445566' }])
})

test('a return whose refund the payment provider did not confirm is refunded by asking it again', async ({ page }) => {
  const order = await deliveredOrder(await newCustomer({ guest: true }), [POPLIN])
  const { id, number } = await received(order)
  const refund = await asked(order, order.total, id)
  await openOffice(page, `/admin/returns/${number}`)
  await expect(main(page).getByText(BEING_PAID)).toBeVisible()
  await expect(main(page).getByRole('button', { name: /^(Pay refund|Refund ₹)/ })).toHaveCount(0)
  await timeUp(refund)
  await page.reload()
  const pay = await dialog(page, /^Pay refund of/, 'Pay this refund?')
  await expect(pay).toContainText('To pay it to the original payment method again is safe, as the provider makes each refund only once.')
  await pay.getByRole('button', { name: /^Pay refund of/ }).click()
  await expect(pay).toBeHidden()
  await expect(state(page)).toContainText('Refunded')
  expect(await refundsOf(order)).toMatchObject([{ amount: order.total, status: 'processed', method: 'original' }])
})

test('a return is not refunded in part from a page opened before a colleague changed one of its items', async ({ page, browser }) => {
  const order = await deliveredOrder(await newCustomer({ guest: true }), [POPLIN, OXFORD])
  const { number } = await received(order, OXFORD.slug)
  await openOffice(page, `/admin/returns/${number}`)
  const old = await dialog(page, /^Refund ₹/, 'Refund return')

  const colleague = await manager(browser, `/admin/returns/${number}`)
  const item = await dialog(colleague, /^Change the outcome/, 'Change outcome')
  await item.getByLabel('Outcome').selectOption({ label: 'Refund' })
  await confirm(item, 'Change outcome')
  await colleague.context().close()

  await old.getByRole('button', { name: `Refund return ${number}` }).click()
  const refusal = old.getByRole('alert').filter({ hasText: 'changed this return' })
  await expect(refusal.getByText(CHANGED)).toBeVisible()
  expect(await refundsOf(order)).toEqual([])
  await refusal.getByRole('button', { name: 'Open latest version' }).click()
  await expect(old).toBeHidden()

  const rupees = `₹${(order.total / 100).toLocaleString('en-IN')}`
  await confirm(await dialog(page, `Refund ${rupees}`, 'Refund return'), `Refund return ${number}`)
  await expect(state(page)).toContainText('Refunded')
  expect(await refundsOf(order)).toMatchObject([{ amount: order.total, status: 'processed' }])
})

test('the account a colleague saved for a refund meanwhile is not written over', async ({ page, browser }) => {
  const order = await deliveredOrder(await newCustomer({ guest: true }), [POPLIN], { inCash: true })
  const { id, number } = await received(order)
  const saved = async () => (await db<{ account: { upiId: string } | null }[]>`select refund_account as account from returns where id = ${id}`)[0]!.account?.upiId
  await openOffice(page, `/admin/returns/${number}`)
  const mine = await dialog(page, 'Add account', 'Refund account')
  await mine.getByLabel('Customer’s UPI ID').fill('meera.old@ybl')

  const colleague = await manager(browser, `/admin/returns/${number}`)
  const theirs = await dialog(colleague, 'Add account', 'Refund account')
  await theirs.getByLabel('Customer’s UPI ID').fill('meera.new@okhdfcbank')
  await confirm(theirs, 'Save account')
  await colleague.context().close()
  expect(await saved()).toBe('meera.new@okhdfcbank')

  await mine.getByRole('button', { name: 'Save account' }).click()
  const refusal = mine.getByRole('alert').filter({ hasText: 'changed this return' })
  await expect(refusal.getByText(CHANGED)).toBeVisible()
  expect(await saved()).toBe('meera.new@okhdfcbank')
  await refusal.getByRole('button', { name: 'Open latest version' }).click()
  await expect(mine).toBeHidden()
  await expect(main(page).getByText(/okhdfcbank/).first()).toBeVisible()
  await expect(main(page).getByRole('button', { name: 'Change account' })).toBeVisible()
})
