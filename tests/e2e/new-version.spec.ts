import type { ChildProcess } from 'node:child_process'
import { cpSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, request, type Server } from 'node:http'
import path from 'node:path'
import { expect, test, tick, type Locator, type Page } from './base'
import { deliveredOrder, newCustomer, signInCustomer } from './customers'
import { forgetSignInCodeLimits, interactive, latestCode } from './helpers'
import { addToBag, db, fillCheckout, main, openCheckout, openOffice, placeInCash, toast } from './office'
import { serveShop, stopShop } from './second-shop'

/*
 * A new version of the shop goes online while its pages are open (src/ui/after-update.ts). Both versions are served
 * behind one address: the build under test, and the same one with another build number. What is pressed on a page of the
 * first is done by the second; the framework loads the page again, and the customer is brought to where the answer led and
 * is told what it said.
 */

const PORT = Number(process.env.E2E_PORT ?? 3200)
const [NEWER, WAY] = [PORT + 3000, PORT + 4000]
const BUILD = process.env.E2E_DIST_DIR ?? '.next-e2e'
const NEWER_BUILD = `${BUILD}-newer`

let online = PORT
let newer: ChildProcess | undefined
let way: Server | undefined

/** The build with another build number, as the next deployment has; without what the shop has kept while it was running. */
function buildAgain() {
  const kept = [path.join(BUILD, 'cache'), path.join(BUILD, 'server', 'route-cache')]
  cpSync(BUILD, NEWER_BUILD, { recursive: true, verbatimSymlinks: true, filter: (file) => !kept.includes(file) })
  const id = readFileSync(path.join(BUILD, 'BUILD_ID'), 'utf8')
  const next = [...id].reverse().join('')
  for (const entry of readdirSync(NEWER_BUILD, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue
    const file = path.join(entry.parentPath, entry.name)
    const was = readFileSync(file, 'latin1')
    const now = was.replaceAll(id, next).replaceAll(path.basename(BUILD) + '/', path.basename(NEWER_BUILD) + '/')
    if (now !== was) writeFileSync(file, now, 'latin1')
  }
  renameSync(path.join(NEWER_BUILD, 'static', id), path.join(NEWER_BUILD, 'static', next))
}

test.use({ baseURL: `http://localhost:${WAY}` })
test.slow()

test.beforeAll(async () => {
  test.setTimeout(180_000)
  rmSync(NEWER_BUILD, { recursive: true, force: true })
  buildAgain()
  newer = await serveShop(NEWER, { NEXT_DIST_DIR: NEWER_BUILD, SITE_URL: `http://localhost:${WAY}` })
  way = createServer((asked, answer) => {
    const on = request({ host: '127.0.0.1', port: online, method: asked.method, path: asked.url, headers: asked.headers }, (given) => {
      answer.writeHead(given.statusCode!, given.rawHeaders)
      given.pipe(answer)
    })
    on.on('error', () => answer.destroy())
    asked.pipe(on)
  })
  await new Promise<void>((ready) => way!.listen(WAY, ready))
})
test.beforeEach(() => {
  online = PORT
})
test.afterAll(async () => {
  way?.closeAllConnections()
  way?.close()
  if (newer) await stopShop(newer)
  rmSync(NEWER_BUILD, { recursive: true, force: true })
})

/** The new version goes online while `page` is open. */
async function update(page: Page) {
  await page.evaluate(() => void Object.assign(window, { before: true }))
  online = NEWER
}

/** The page is one of the new version: another document, on which something said or opened by the former one must have been said or opened again. */
async function isNew(page: Page) {
  await expect.poll(() => page.evaluate(() => 'before' in window).catch(() => true), { timeout: 20_000 }).toBe(false)
}

test('Add to bag still opens the bag', async ({ page }) => {
  await page.goto('/products/the-linen-shirt')
  const size = main(page).getByRole('group', { name: /^Size/ }).getByRole('button', { name: /^M( |$)/ })
  await interactive(size)
  await size.click()
  await update(page)
  await main(page).getByRole('button', { name: 'Add to bag', exact: true }).first().click()
  await isNew(page)
  const bag = page.getByRole('dialog', { name: 'Added to your bag' })
  await expect(bag.getByRole('link', { name: 'The Linen Shirt' }).first()).toBeVisible()
  // A page loaded again by the customer says nothing of it.
  await page.reload()
  await expect(page.getByRole('banner').getByRole('link', { name: 'Bag, 1 item' })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('an order placed leads to its confirmation, and a payment to the payment page', async ({ page }) => {
  await addToBag(page, 'the-linen-shirt', 'M')
  await openCheckout(page)
  await fillCheckout(page, '560001', /Bengaluru/)
  await update(page)
  await placeInCash(page)
  await isNew(page)

  online = PORT
  await addToBag(page, 'the-linen-shirt', 'M')
  await openCheckout(page)
  await fillCheckout(page, '560001', /Bengaluru/)
  await tick(main(page).getByRole('radio', { name: 'UPI' }))
  await main(page).getByLabel('UPI ID').fill('meera@okhdfcbank')
  await update(page)
  await page.getByRole('button', { name: /^Pay ₹/ }).click()
  await page.waitForURL(/\/checkout\/pay\/[^/]+$/)
  await expect(page.getByRole('heading', { name: 'Approve the payment in your UPI app' })).toBeVisible()
  await isNew(page)
})

test('the checkout keeps what was typed, and says why the order was not placed', async ({ page }) => {
  await addToBag(page, 'the-linen-shirt', 'M')
  await openCheckout(page)
  const { typed, email, mobile } = await newCustomer({ guest: true })
  const m = main(page)
  await fillCheckout(page, '560001', /Bengaluru/)
  const fields: [Locator, string][] = [
    [m.getByLabel('Mobile number'), typed],
    [m.getByLabel('Email address'), email],
    [m.getByLabel('Full name'), 'Meera R. Iyer'],
    [m.getByLabel('PIN code'), '560001'],
    [m.getByLabel('Flat, house no., building'), '22 Lake Road'],
    [m.getByLabel('Street, area, locality'), 'Market Road'],
    [m.getByLabel('Landmark'), 'Next to the post office'],
    [m.getByLabel('City'), 'Bengaluru'],
  ]
  for (const [field, value] of fields) await field.fill(value)
  const card = m.getByRole('radio', { name: 'Credit or debit card' })
  await tick(card)
  const kept = async () => {
    for (const [field, value] of fields) await expect(field).toHaveValue(value)
    await expect(card).toBeChecked()
  }

  // A discount code, whose answer the new version gives.
  if (page.viewportSize()!.width < 1080) await page.getByRole('button', { name: /Show order summary/ }).click()
  await page.getByRole('button', { name: 'Add a discount code' }).filter({ visible: true }).first().click()
  await page.getByRole('textbox', { name: 'Discount code' }).filter({ visible: true }).fill('WELCOME10')
  await update(page)
  await page.getByRole('button', { name: 'Apply', exact: true }).filter({ visible: true }).click()
  await isNew(page)
  await kept()

  // An order refused, because a price has changed since the page was opened.
  online = PORT
  await openCheckout(page)
  for (const [field, value] of fields) await field.fill(value)
  await tick(card)
  await db`update products set price = price + 10000 where slug = 'the-linen-shirt'`
  try {
    await update(page)
    await page.getByRole('button', { name: /^Pay ₹/ }).click()
    await isNew(page)
    await expect(page.getByRole('alert').filter({ hasText: 'Your total is now' })).toContainText('You have not been charged. Please review your order and place it again.')
    await kept()
    expect((await db`select 1 from orders where mobile = ${mobile}`).length).toBe(0)
  } finally {
    await db`update products set price = price - 10000 where slug = 'the-linen-shirt'`
  }
})

test('who signs in at checkout finds the details saved in the account, not what a guest had left blank', async ({ page }) => {
  const customer = await newCustomer()
  await db`insert into addresses (user_id, full_name, mobile, line1, line2, city, state_code, pin, is_default)
    values (${customer.id}, ${customer.name}, ${customer.mobile}, '22 Lake Road', 'Market Road', 'Bengaluru', '29', '560001', true)`
  await addToBag(page, 'the-linen-shirt', 'M')
  await openCheckout(page)
  await forgetSignInCodeLimits()
  await main(page).getByRole('button', { name: 'Sign in', exact: true }).click()
  const drawer = page.getByRole('dialog', { name: 'Sign in' })
  await drawer.getByLabel('Mobile number').fill(customer.typed)
  await drawer.getByRole('button', { name: 'Send code' }).click()
  await expect(drawer.getByLabel('6-digit code')).toBeVisible()
  await drawer.getByLabel('6-digit code').fill(await latestCode(customer.mobile))
  await update(page)
  await drawer.getByRole('button', { name: 'Verify and sign in' }).click()
  await isNew(page)
  const m = main(page)
  await expect(m.getByText('Signed in as Meera')).toBeVisible()
  await expect(m.getByLabel('Mobile number')).toHaveValue(customer.typed)
  await expect(m.getByLabel('Email address')).toHaveValue(customer.email)
  await expect(m.getByLabel('Full name')).toHaveValue(customer.name)
  await expect(m.getByLabel('Flat, house no., building')).toHaveValue('22 Lake Road')
})

test('a return requested still gives its number', async ({ browser }) => {
  const customer = await newCustomer()
  const { number } = await deliveredOrder(customer, [{ slug: 'the-linen-shirt', colour: 'White', size: 'M' }])
  const page = await signInCustomer(browser, customer, `/account/orders/${number}/return`)
  await tick(main(page).getByRole('checkbox', { name: 'The Linen Shirt' }))
  await main(page).getByRole('combobox', { name: 'Reason for return' }).selectOption({ index: 1 })
  await update(page)
  await main(page).getByRole('button', { name: 'Request pickup' }).click()
  await isNew(page)
  await expect(toast(page, 'Your pickup is booked')).toBeVisible()
  await expect(toast(page, /^Your return number is RT-\d{4}\.$/)).toBeVisible()
  await page.getByRole('region', { name: 'Notifications' }).getByRole('link', { name: 'View your order' }).click()
  await expect(page).toHaveURL(new RegExp(`/account/orders/${number}$`))
})

test('an order taken in the office opens, with the message that it is placed', async ({ page }) => {
  const { number } = await deliveredOrder(await newCustomer({ guest: true }), [{ slug: 'the-linen-shirt', colour: 'White', size: 'M' }])
  await openOffice(page, `/admin/orders/new?replaces=${number}`)
  const send = main(page).getByRole('button', { name: 'Send the replacement' })
  await interactive(send)
  await update(page)
  await send.click()
  await isNew(page)
  await expect(page).toHaveURL(/\/admin\/orders\/SF-\d+$/)
  await expect(toast(page, /^Order SF-\d+ placed\./)).toBeVisible()
  await expect(main(page)).toContainText(number)
})
