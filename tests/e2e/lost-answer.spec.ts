import sharp from 'sharp'
import { expect, test, tick, type Page } from './base'
import { confirm, deliveredOrder, dialog, newCustomer, signInCustomer } from './customers'
import { db, main, openOffice, toast } from './office'

/*
 * The connection fails as a form of the office, or a customer's request for a return, is on its way back:
 * the change has been made, and the person has not been told. The form says that the answer was lost, the
 * same button brings it, and nothing is paid, received, placed or booked twice.
 */

test.beforeEach(() => test.skip(test.info().project.name !== 'desktop', 'The same forms on a phone: once is enough'))
test.afterAll(async () => {
  await db.end()
})

const LOST = 'The connection was lost before your changes were confirmed. Please check your connection and try again.'

/** The next form sent from this page arrives, and its answer never comes back. */
async function loseNextAnswer(page: Page, pages = '**/admin/**') {
  let lost = false
  await page.route(pages, async (route) => {
    const request = route.request()
    if (lost || request.method() !== 'POST' || !request.headers()['next-action']) return route.fallback()
    lost = true
    await route.fetch()
    await route.abort('connectionreset')
  })
}

/** The same for a photograph, which the page uploads by itself: Playwright cannot pass a file on, so its answer is taken away in the browser. */
async function loseNextUpload(page: Page) {
  const browser = await page.context().newCDPSession(page)
  let lost = false
  browser.on('Fetch.requestPaused', ({ requestId, request }) => {
    const lose = !lost && request.method === 'POST'
    lost ||= lose
    void (lose ? browser.send('Fetch.failRequest', { requestId, errorReason: 'ConnectionReset' }) : browser.send('Fetch.continueRequest', { requestId }))
  })
  await browser.send('Fetch.enable', { patterns: [{ urlPattern: '*/photographs*', requestStage: 'Response' }] })
}

/** An order on its way to its customer, or packed and still in the shop, with the delivery date still to come. */
async function orderNow(status: 'packed' | 'out_for_delivery') {
  const order = await deliveredOrder(await newCustomer({ guest: true }), [{ slug: 'the-poplin-shirt', colour: 'White', size: 'M' }])
  await db`update orders set status = ${status}, estimated_delivery = (now() at time zone 'Asia/Kolkata')::date + 3 where id = ${order.id}`
  if (status === 'packed') await db`delete from shipments where order_id = ${order.id}`
  else await db`update shipments set events = events - 1 where order_id = ${order.id}`
  return order
}
/** How often the customer has been told of the order, in each way they are written to. */
const told = async (number: string) => (await db<{ copies: number }[]>`select count(*)::int as copies from outbox where body like ${`%${number}%`} group by channel`).map((way) => way.copies)

const refundsOf = (number: string) => db<{ amount: number }[]>`select r.amount from refunds r join orders o on o.id = r.order_id where o.number = ${number}`

test('a refund whose answer was lost is paid once, also when the dialog was closed in between', async ({ page }) => {
  const { number } = await deliveredOrder(await newCustomer({ guest: true }), [{ slug: 'the-poplin-shirt', colour: 'White', size: 'M' }])
  await openOffice(page, `/admin/orders/${number}`)
  const dialog = page.getByRole('dialog')
  const fill = async () => {
    await main(page).getByRole('button', { name: 'Issue refund' }).first().click()
    await dialog.getByLabel('Amount', { exact: true }).fill('250')
  }
  const refund = dialog.getByRole('button', { name: /^Refund order/ })
  await fill()
  await loseNextAnswer(page)
  await refund.click()
  await expect(dialog.getByText(LOST)).toBeVisible()
  await expect.poll(async () => (await refundsOf(number)).length).toBe(1)
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  await fill()
  await refund.click()
  await expect(toast(page, `₹250 refunded on order ${number}.`)).toBeVisible()
  await expect(dialog).toBeHidden()
  expect(await refundsOf(number)).toEqual([{ amount: 250_00 }])
})

test('pieces received are added once', async ({ page }) => {
  const [size] = await db<{ id: number; stock: number }[]>`select v.id, v.stock from variants v join products p on p.id = v.product_id where p.slug = 'the-oxford-shirt' and v.size = 'L' order by v.id limit 1`
  const { id, stock } = size!
  const now = async () => (await db<{ stock: number }[]>`select stock from variants where id = ${id}`)[0]!.stock
  await openOffice(page, `/admin/stock/${id}`)
  const quantity = main(page).getByLabel('Quantity received')
  await quantity.fill('20')
  await loseNextAnswer(page)
  const save = main(page).getByRole('button', { name: /^Save adjustment/ })
  await save.click()
  await expect(main(page).getByText(LOST)).toBeVisible()
  await expect.poll(now).toBe(stock + 20)
  await save.click()
  await expect(toast(page, /stock/i).last()).toBeVisible()
  expect(await now()).toBe(stock + 20)

  // The next delivery of the same number is another one.
  await quantity.fill('20')
  await save.click()
  await expect.poll(now).toBe(stock + 40)
})

test('the next delivery of a number already saved is told of as done, and counted once it is saved again', async ({ page }) => {
  const [size, other] = await db<{ id: number; size: string; stock: number }[]>`
    select v.id, v.size, v.stock from variants v join products p on p.id = v.product_id where p.slug = 'the-everyday-oxford-14' order by v.id limit 2`
  const now = async (id: number) => (await db<{ stock: number }[]>`select stock from variants where id = ${id}`)[0]!.stock
  await openOffice(page, '/admin/stock?q=Everyday+Oxford+14')
  const row = (id: number) => main(page).getByRole('row').filter({ has: page.locator(`a[href="/admin/stock/${id}"]`) })
  const receive = async (id: number, pieces: string) => {
    await row(id).locator('summary').click()
    await row(id).getByLabel('Quantity received').fill(pieces)
    await row(id).getByRole('button', { name: /^Save adjustment/ }).click()
  }
  await loseNextAnswer(page)
  await receive(size!.id, '10')
  await expect(row(size!.id).getByText(LOST)).toBeVisible()
  await expect.poll(() => now(size!.id)).toBe(size!.stock + 10)
  await page.keyboard.press('Escape')

  // The list is read again with another size, and shows the 10. When the next 10 arrive the form says that 10 have been added.
  await receive(other!.id, '4')
  await expect.poll(() => now(other!.id)).toBe(other!.stock + 4)
  await expect(row(size!.id)).toContainText(String(size!.stock + 10))
  await receive(size!.id, '10')
  await expect(toast(page, new RegExp(`^Already done\\. .+ now has ${size!.stock + 10} in stock\\.$`))).toBeVisible()
  expect(await now(size!.id)).toBe(size!.stock + 10)
  await receive(size!.id, '10')
  await expect.poll(() => now(size!.id)).toBe(size!.stock + 20)
})

test('orders dispatched together whose answer was lost leave once, and are told of as dispatched', async ({ page }) => {
  const both = [await orderNow('packed'), await orderNow('packed')]
  await openOffice(page, `/admin/orders/dispatch?orders=${both.map((o) => o.number).join(',')}`)
  for (const { number } of both) await main(page).getByLabel(`AWB for order ${number}`).fill(`7741${number.slice(3)}${String(Date.now()).slice(-5)}`)
  const dispatch = main(page).getByRole('button', { name: 'Mark 2 orders as dispatched' })
  await loseNextAnswer(page)
  await dispatch.click()
  await expect(main(page).getByText(LOST)).toBeVisible()
  const left = async () => (await db`select 1 from orders o join shipments s on s.order_id = o.id where o.number in ${db(both.map((o) => o.number))} and o.status = 'shipped'`).length
  await expect.poll(left).toBe(2)
  await dispatch.click()
  await expect(toast(page, /^Already done\. 2 orders marked as dispatched\./)).toBeVisible()
  await expect(main(page).getByRole('alert')).toHaveCount(0)
  expect(await left()).toBe(2)
  for (const { number } of both) expect(await told(number)).toEqual([1, 1])
})

test('an order moved back to To pack after a lost answer is packed again from the list', async ({ page }) => {
  const { number } = await orderNow('packed')
  await db`update orders set status = 'confirmed' where number = ${number}`
  const status = async () => (await db<{ status: string }[]>`select status from orders where number = ${number}`)[0]!.status
  await openOffice(page, '/admin/orders?status=confirmed')
  const pack = main(page).getByRole('button', { name: 'Mark as packed' })
  await tick(main(page).getByRole('checkbox', { name: `Tick order ${number}` }))
  await loseNextAnswer(page)
  await pack.click()
  await expect(main(page).getByText(LOST)).toBeVisible()
  await expect.poll(status).toBe('packed')

  await main(page).getByRole('link', { name: number }).filter({ visible: true }).first().click()
  const back = await dialog(page, 'Move back to To pack', `Move order ${number} back to To pack?`)
  await back.getByLabel('Reason').fill('Packed in the wrong bag')
  await back.getByRole('button', { name: 'Move back to To pack' }).click()
  await expect(back).toBeHidden()
  await page.goBack()
  await tick(main(page).getByRole('checkbox', { name: `Tick order ${number}` }))
  await pack.click()
  await expect(toast(page, '1 order marked as packed.')).toBeVisible()
  expect(await status()).toBe('packed')
})

test('a failed delivery whose answer was lost is recorded again the next day, once the order has been opened anew', async ({ page }) => {
  const { id, number } = await orderNow('out_for_delivery')
  const attempts = async () => (await db<{ n: number }[]>`select count(*)::int as n from shipments, jsonb_array_elements(events) e where order_id = ${id} and e->>'label' like 'Delivery attempted%'`)[0]!.n
  await openOffice(page, `/admin/orders/${number}`)
  const record = () => dialog(page, 'Record failed delivery', 'Record a failed delivery attempt')
  const first = await record()
  await loseNextAnswer(page)
  await first.getByRole('button', { name: 'Record the attempt' }).click()
  await expect(first.getByText(LOST)).toBeVisible()
  await expect.poll(attempts).toBe(1)
  await first.getByRole('button', { name: 'Cancel' }).click()
  await expect(first).toBeHidden()

  await page.getByRole('link', { name: 'Orders', exact: true }).first().click()
  await main(page).getByRole('link', { name: number }).filter({ visible: true }).first().click()
  await expect(main(page).getByText(/^Delivery attempted/).filter({ visible: true }).first()).toBeVisible()
  await confirm(await record(), 'Record the attempt')
  await expect.poll(attempts).toBe(2)
  await expect(toast(page, /^Already done/)).toHaveCount(0)
  expect(await told(number)).toEqual([2, 2])
})

test('a note changed after its answer was lost is another note', async ({ page }) => {
  const { id, number } = await orderNow('packed')
  const notes = async () => (await db<{ body: string }[]>`select body from order_notes where order_id = ${id} order by created_at`).map((note) => note.body)
  await openOffice(page, `/admin/orders/${number}`)
  const note = main(page).getByLabel('Add a note').first()
  const add = main(page).getByRole('button', { name: 'Add note' }).first()
  await note.fill('Call before delivery')
  await loseNextAnswer(page)
  await add.click()
  await expect(main(page).getByText(LOST)).toBeVisible()
  await expect.poll(notes).toEqual(['Call before delivery'])
  await note.fill('The gate is on the side street')
  await add.click()
  await expect(note).toHaveValue('')
  expect(await notes()).toEqual(['Call before delivery', 'The gate is on the side street'])
})

test('a complaint is offered the time it is recorded at, however long the page has been open', async ({ page }) => {
  await page.clock.install()
  await openOffice(page, '/admin/complaints')
  const offered = async () => {
    const record = await dialog(page, 'Record a complaint', 'Record a complaint')
    const time = await record.getByRole('textbox', { name: 'Received' }).inputValue()
    await record.getByRole('button', { name: 'Cancel' }).click()
    await expect(record).toBeHidden()
    return Date.parse(`${time}:00+05:30`)
  }
  const opened = await offered()
  expect(Math.abs(opened - Date.now())).toBeLessThan(120_000)
  await page.clock.fastForward('03:00:00')
  const later = await offered()
  expect(Math.abs(later - opened - 3 * 3_600_000)).toBeLessThan(120_000)
})

test('an order corrected after its answer was lost says that it has been placed as it was, and leads to it', async ({ page }) => {
  await openOffice(page, '/admin/orders/new')
  const form = main(page)
  await form.getByRole('button', { name: 'Add item' }).click()
  const items = page.getByRole('dialog', { name: 'Add items' })
  await items.getByLabel('Search items').fill('Oxford Shirt White')
  await items.getByRole('list', { name: 'Sizes of the Oxford Shirt, White' }).getByRole('button', { name: /in stock$/ }).first().click()
  await items.getByRole('button', { name: 'Continue with 1 item' }).click()
  await expect(items).toBeHidden()
  const mobile = `98117 ${String(Date.now()).slice(-5)}`
  await form.getByLabel('Mobile number').fill(mobile)
  await expect(form.getByText('New customer.')).toBeVisible()
  await form.getByLabel('Full name').fill('Kavya Menon')
  await form.getByLabel('PIN code').fill('560001')
  await expect(form.getByRole('radio', { name: 'Standard delivery' })).toBeChecked()
  await form.getByLabel('Flat, house no., building').fill('22 Lavelle Road')
  await form.getByLabel('Street, area, locality').fill('Ashok Nagar')
  await loseNextAnswer(page)
  await form.getByRole('button', { name: 'Place order' }).click()
  await expect(form.getByText(LOST)).toBeVisible()
  const placed = () => db<{ number: string }[]>`select number from orders where mobile = ${`+91${mobile.replace(' ', '')}`}`
  await expect.poll(async () => (await placed()).length).toBe(1)
  const [{ number } = { number: '' }] = await placed()

  await form.getByLabel('Flat, house no., building').fill('24 Lavelle Road')
  await form.getByRole('button', { name: 'Place order' }).click()
  await expect(form.getByText(`Order ${number} had already been placed, without the changes made since. Open the order to make them there, or place this as another order.`)).toBeVisible()
  await form.getByRole('link', { name: `Open order ${number}` }).click()
  await expect(page.getByRole('heading', { level: 1, name: new RegExp(number) })).toBeVisible()
  await expect(main(page).getByText('22 Lavelle Road').first()).toBeVisible()
  expect(await placed()).toHaveLength(1)
})

test('a customer’s return whose answer was lost is booked once, and the same button brings its number', async ({ browser }) => {
  const customer = await newCustomer()
  const { id, number } = await deliveredOrder(customer, [{ slug: 'the-poplin-shirt', colour: 'White', size: 'M' }])
  const page = await signInCustomer(browser, customer, `/account/orders/${number}/return`)
  const form = main(page)
  const reason = form.getByRole('combobox', { name: 'Reason for return' })
  await expect(async () => {
    await reason.selectOption('Too big')
    await expect(form.getByRole('radio', { name: /^Refund/ })).toBeChecked({ timeout: 1000 })
  }).toPass({ timeout: 30_000 })
  await form.getByRole('radio', { name: /^Refund/ }).check()
  const booked = () => db<{ number: string }[]>`select number from returns where order_id = ${id}`
  const ask = form.getByRole('button', { name: 'Request pickup' })
  await loseNextAnswer(page, '**/account/**')
  await ask.click()
  await expect(form.getByRole('alert')).toHaveText('The connection was lost before we could confirm your return. Please try again.')
  await expect.poll(async () => (await booked()).length).toBe(1)
  await ask.click()
  const [ret] = await booked()
  await expect(form.getByRole('status').filter({ hasText: 'Your pickup is booked' })).toContainText(`Your return number is ${ret!.number}.`)
  expect(await booked()).toHaveLength(1)
  await page.context().close()
})

test('a second refund from a page opened before a colleague’s is refused, with who gave the first', async ({ page, browser }) => {
  const { number } = await deliveredOrder(await newCustomer({ guest: true }), [{ slug: 'the-poplin-shirt', colour: 'White', size: 'M' }])
  const colleague = await (await browser.newContext()).newPage()
  await openOffice(page, `/admin/orders/${number}`)
  await openOffice(colleague, `/admin/orders/${number}`, 'manager')
  for (const at of [colleague, page]) {
    await main(at).getByRole('button', { name: 'Issue refund' }).first().click()
    await at.getByRole('dialog').getByLabel('Amount', { exact: true }).fill('200')
  }
  const refund = (at: Page) => at.getByRole('dialog').getByRole('button', { name: /^Refund order/ })
  await refund(colleague).click()
  await expect(toast(colleague, `₹200 refunded on order ${number}.`)).toBeVisible()
  await refund(page).click()
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText(/Arjun .+ changed this order .+ Open the latest version to see their changes\./)
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Open latest version' })).toBeVisible()
  expect(await refundsOf(number)).toEqual([{ amount: 200_00 }])
  await colleague.context().close()
})

test('prices raised together whose answer was lost are raised once', async ({ page }) => {
  const slugs = ['the-everyday-oxford-13', 'the-everyday-oxford-14']
  const prices = async () => (await db<{ price: number }[]>`select coalesce(compare_at_price, price) as price from products where slug in ${db(slugs)} order by slug`).map((p) => p.price)
  const before = await prices()
  const change = async (direction: 'Raise the prices' | 'Lower the prices') => {
    await openOffice(page, `/admin/products/price?products=${slugs.join(',')}`)
    await tick(page.getByRole('radio', { name: direction }))
    await tick(page.getByRole('radio', { name: /^An amount/ }))
    await page.getByRole('textbox', { name: 'Amount' }).fill('50')
  }
  const save = page.getByRole('button', { name: 'Change the price of 2 products' })
  await change('Raise the prices')
  await loseNextAnswer(page)
  await save.click()
  await expect(main(page).getByText(LOST)).toBeVisible()
  const raised = before.map((price) => price + 50_00)
  await expect.poll(prices).toEqual(raised)
  await save.click()
  await expect(toast(page, 'Already done. 2 products given a new price.')).toBeVisible()
  await expect(page).toHaveURL(/\/admin\/products$/)
  expect(await prices()).toEqual(raised)
  // As the other specs expect them.
  await change('Lower the prices')
  await save.click()
  await expect(toast(page, '2 products given a new price.').first()).toBeVisible()
  expect(await prices()).toEqual(before)
})

test('an offer whose answer was lost is added once, and opened', async ({ page }) => {
  const [{ last } = { last: 0 }] = await db<{ last: number }[]>`select coalesce(max(id), 0) as last from discounts`
  const added = () => db<{ id: number }[]>`select id from discounts where id > ${last}`
  await openOffice(page, '/admin/discounts/new')
  const form = main(page)
  await tick(form.getByRole('radio', { name: 'Automatic offer' }))
  await form.getByLabel('Percentage off').fill('3')
  await loseNextAnswer(page)
  await form.getByRole('button', { name: 'Add discount' }).click()
  await expect(form.getByText(LOST)).toBeVisible()
  await expect.poll(async () => (await added()).length).toBe(1)
  await form.getByRole('button', { name: 'Add discount' }).click()
  const [{ id } = { id: 0 }] = await added()
  await expect(page).toHaveURL(new RegExp(`/admin/discounts/${id}$`))
  await expect(toast(page, /^Already done\. .+ added\./)).toBeVisible()
  expect(await added()).toHaveLength(1)
  await main(page).getByRole('button', { name: 'Remove discount' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /^Remove / }).click()
  await expect(page).toHaveURL(/\/admin\/discounts$/)
})

test('a photograph whose upload was not confirmed is added once', async ({ page }) => {
  const [product] = await db<{ id: number; name: string }[]>`select id, name from products where slug = 'the-everyday-oxford-14'`
  const description = `The Everyday Oxford on a chair by the window ${Date.now()}`
  const added = async () => (await db`select 1 from product_images where product_id = ${product!.id} and alt = ${description}`).length
  await openOffice(page, '/admin/products/the-everyday-oxford-14')
  const upload = page.getByRole('form', { name: 'Upload photographs' })
  const photograph = await sharp({ create: { width: 1200, height: 1500, channels: 3, background: '#2b3248' } }).jpeg().toBuffer()
  await upload.getByLabel('Photographs', { exact: true }).setInputFiles({ name: 'chair.jpg', mimeType: 'image/jpeg', buffer: photograph })
  await upload.getByLabel('Description').fill(description)
  await loseNextUpload(page)
  const send = upload.getByRole('button', { name: 'Upload photograph' })
  await send.click()
  await expect(upload.getByText('The connection was lost before the upload was confirmed. Please check your connection and try again.')).toBeVisible()
  await expect.poll(added).toBe(1)
  await send.click()
  await expect(toast(page, 'Photograph uploaded.')).toBeVisible()
  await expect(main(page).getByRole('list', { name: `Photographs of ${product!.name}` }).getByRole('img', { name: description })).toHaveCount(1)
  expect(await added()).toBe(1)
})

for (const { what, path, table } of [
  { what: 'page', path: '/admin/site/pages', table: 'content_pages' },
  { what: 'story', path: '/admin/site/journal', table: 'journal_stories' },
] as const) {
  test(`a new ${what} typed on after its first answer was lost is the same ${what}, and opens at its own address`, async ({ page }) => {
    const title = `The mill at Karur ${Date.now()}`
    const saved = () => db<{ id: number; title: string }[]>`select id, draft->>'title' as title from ${db(table)} where draft->>'title' like ${`${title}%`}`
    await openOffice(page, `${path}/new`)
    const save = main(page).getByRole('button', { name: 'Save draft', exact: true })
    await main(page).getByLabel('Title', { exact: true }).fill(title)
    await loseNextAnswer(page)
    await save.click()
    await expect(main(page).getByText(LOST)).toBeVisible()
    await expect.poll(saved).toHaveLength(1)
    const [{ id } = { id: 0 }] = await saved()

    await main(page).getByLabel('Title', { exact: true }).fill(`${title}, in the rain`)
    await save.click()
    await expect(page).toHaveURL(new RegExp(`${path}/${id}$`))
    expect(await saved()).toEqual([{ id, title: `${title}, in the rain` }])
    // It goes on as any other: saved again, from its own page.
    await main(page).getByLabel('Title', { exact: true }).filter({ visible: true }).fill(`${title}, in the sun`)
    await save.click()
    await expect.poll(async () => (await saved())[0]!.title).toBe(`${title}, in the sun`)
    await db`delete from ${db(table)} where id = ${id}`
  })
}
