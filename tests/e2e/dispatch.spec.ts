import { expect, test, type Page } from './base'
import { deliveredOrder, newCustomer } from './customers'
import { expectNoOverflow } from './helpers'
import { db, main, openOffice, toast } from './office'

/*
 * Dispatch (/admin/orders/dispatch): packed orders sent off together, with an AWB for each. What the table says of an
 * order is true at the time: nothing while its AWB is being typed, nor of one dispatched on its own page; and one put
 * on hold or cancelled meanwhile is named with the AWB typed for it, until it is released.
 */

test.afterAll(async () => {
  await db.end()
})

const REFUSED = 'This order was not marked as dispatched.'
let last = Number(String(Date.now()).slice(-8))
const newAwb = () => `7${String(++last).padStart(9, '0')}`

/** Orders of a guest's, packed and waiting for the courier. */
async function packed(count: number): Promise<{ id: string; number: string; awb: string }[]> {
  const orders = []
  for (let i = 0; i < count; i++) {
    const { id, number } = await deliveredOrder(await newCustomer({ guest: true }), [{ slug: 'the-poplin-shirt', colour: 'White', size: 'M' }])
    await db`delete from shipments where order_id = ${id}`
    await db`update orders set status = 'packed', packed_at = now() - interval '1 hour', estimated_delivery = current_date + 4 where id = ${id}`
    orders.push({ id, number, awb: newAwb() })
  }
  return orders
}

const hold = (id: string) => db`update orders set held_at = now(), hold_reason = 'Customer is confirming the address' where id = ${id}`
const parcelOf = async (id: string) => (await db<{ status: string; awb: string | null }[]>`select o.status, s.awb from orders o left join shipments s on s.order_id = o.id where o.id = ${id}`)[0]

const openTable = (page: Page, orders: readonly { number: string }[]) => openOffice(page, `/admin/orders/dispatch?orders=${orders.map((o) => o.number).join(',')}`)
const awbOf = (page: Page, number: string) => main(page).getByRole('textbox', { name: `AWB for order ${number}` })
const alerts = (page: Page) => main(page).getByRole('alert')
const send = (page: Page) => main(page).getByRole('button', { name: /^Mark (\d+ orders? )?as dispatched$/ })

/** Marks the order open in `page` as dispatched, on its own page. */
async function dispatchHere(page: Page, { number, awb }: { number: string; awb: string }) {
  const open = page.getByRole('dialog', { name: 'Mark as dispatched' })
  await expect(async () => {
    await main(page).getByRole('button', { name: 'Mark as dispatched' }).click()
    await expect(open).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 30_000 })
  await open.getByLabel('AWB').fill(awb)
  await open.getByRole('button', { name: `Mark order ${number} as dispatched` }).click()
  await expect(open).toBeHidden()
}

test('typing an AWB raises no alarm, and an order dispatched on its own page is not missed at the table', async ({ page }) => {
  const [first, second] = await packed(2)
  await openTable(page, [first!, second!])
  await awbOf(page, first!.number).fill(first!.awb)
  await expect(send(page)).toHaveText('Mark 1 order as dispatched')
  await expect(alerts(page)).toHaveCount(0)
  await expectNoOverflow(page, 'Dispatch')

  await main(page).getByRole('link', { name: first!.number, exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: new RegExp(first!.number) })).toBeVisible()
  await dispatchHere(page, first!)
  await page.goBack()
  await expect(page).toHaveURL(/\/admin\/orders\/dispatch/)
  await expect(awbOf(page, first!.number)).toHaveCount(0)
  await expect(awbOf(page, second!.number)).toHaveValue('')
  await expect(main(page).getByText(/not (marked as )?dispatched/)).toHaveCount(0)

  await awbOf(page, second!.number).fill(second!.awb)
  await send(page).click()
  await expect(toast(page, /^1 order marked as dispatched\./)).toBeVisible()
  await expect(main(page)).toContainText('These orders are no longer awaiting dispatch.')
  await expect(main(page).getByText(REFUSED)).toHaveCount(0)
  for (const { id, awb } of [first!, second!]) expect(await parcelOf(id)).toEqual({ status: 'shipped', awb })
})

test('an order put on hold meanwhile is named with its AWB, and is back on the table with it once released', async ({ page }) => {
  const [held, other] = await packed(2)
  await openTable(page, [held!, other!])
  for (const { number, awb } of [held!, other!]) await awbOf(page, number).fill(awb)
  await hold(held!.id)
  await send(page).click()
  await expect(toast(page, /^1 order marked as dispatched\./)).toBeVisible()
  const named = main(page).getByRole('listitem').filter({ hasText: `Order ${held!.number} is on hold` })
  await expect(main(page).getByText(REFUSED)).toBeVisible()
  await expect(named).toContainText(`Order ${held!.number} is on hold (Customer is confirming the address). Release it first. You entered AWB ${held!.awb}. Open order ${held!.number}`)
  await expect(page.locator(':focus')).toContainText(REFUSED)
  await expectNoOverflow(page, 'Dispatch with an order named')
  expect(await parcelOf(held!.id)).toEqual({ status: 'packed', awb: null })

  await named.getByRole('link', { name: `Open order ${held!.number}` }).click()
  const release = main(page).getByRole('button', { name: 'Release from hold' })
  await expect(async () => {
    await release.click()
    await expect(toast(page, `Order ${held!.number} released from hold.`)).toBeVisible({ timeout: 3000 })
  }).toPass({ timeout: 30_000 })
  await page.goBack()
  await expect(awbOf(page, held!.number)).toHaveValue(held!.awb)
  // What was wrong with it no longer is. (The order's own page, kept hidden, has a button "Put on hold".)
  await expect(main(page).getByText(/on hold/).filter({ visible: true })).toHaveCount(0)
  await expect(main(page).getByText(/not (marked as )?dispatched/).filter({ visible: true })).toHaveCount(0)
  await expect(alerts(page)).toHaveCount(0)
  await send(page).click()
  await expect(toast(page, /^1 order marked as dispatched\./).last()).toBeVisible()
  await expect(main(page)).toContainText('These orders are no longer awaiting dispatch.')
  expect(await parcelOf(held!.id)).toEqual({ status: 'shipped', awb: held!.awb })
})

test('an order named above the table is not missed any more once it has been released and dispatched on its own page; a cancelled one is', async ({ page }) => {
  const [held, cancelled, other] = await packed(3)
  await openTable(page, [held!, cancelled!, other!])
  for (const { number, awb } of [held!, cancelled!]) await awbOf(page, number).fill(awb)
  await hold(held!.id)
  await db`update orders set status = 'cancelled' where id = ${cancelled!.id}`
  await send(page).click()
  await expect(main(page).getByText('These orders were not marked as dispatched.')).toBeVisible()
  await main(page).getByRole('link', { name: `Open order ${held!.number}` }).click()
  const release = main(page).getByRole('button', { name: 'Release from hold' })
  await expect(async () => {
    await release.click()
    await expect(release).toBeHidden({ timeout: 3000 })
  }).toPass({ timeout: 30_000 })
  await dispatchHere(page, held!)
  await page.goBack()
  await expect(awbOf(page, other!.number)).toBeVisible()
  await expect(main(page).getByText(REFUSED)).toBeVisible()
  await expect(main(page).getByRole('link', { name: /^Open order/ })).toHaveText([`Open order ${cancelled!.number}`])
  await expect(main(page)).toContainText(`You entered AWB ${cancelled!.awb}.`)
  // The page of the order itself stays in the document, hidden.
  await expect(main(page).getByText(held!.number).filter({ visible: true })).toHaveCount(0)
})
