import { spawn, type ChildProcess } from 'node:child_process'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test, type Page } from './base'
import { expectNoOverflow, expectProfessionalCopy } from './helpers'
import { addToBag, db, fillCheckout, main, openCheckout, openOffice, placeInCash, SHOPPER, toast } from './office'

/*
 * The shop with an email provider connected (src/server/send-messages.ts, src/server/senders): the same
 * build, served a second time with the provider's settings, its emails going to a server here that
 * answers as the provider does. A customer's order is confirmed by email once the page has answered;
 * staff see that it was sent, send it again, and send what waited while the provider was down.
 */

const PORT = Number(process.env.E2E_PORT ?? 3200) + 1000
const SHOP = `http://localhost:${PORT}`
test.use({ baseURL: SHOP })
// The second shop starts with nothing kept from earlier visits, so its first pages take longer.
test.slow()

interface Email {
  to: string[]
  from: string
  reply_to: string
  subject: string
  text: string
  html: string
}

let provider: Server
let shop: ChildProcess
let taken: Email[] = []
let up = true

test.beforeAll(async () => {
  provider = createServer((request, response) => {
    const parts: Buffer[] = []
    request.on('data', (part: Buffer) => parts.push(part))
    request.on('end', () => {
      if (up) taken.push(JSON.parse(Buffer.concat(parts).toString()))
      response.writeHead(up ? 200 : 503, { 'Content-Type': 'application/json' })
      response.end(JSON.stringify(up ? { id: `email-${taken.length}` } : { name: 'service_unavailable', message: 'The API is temporarily unavailable.' }))
    })
  })
  await new Promise<void>((done) => provider.listen(0, '127.0.0.1', done))
  shop = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(PORT)], {
    env: {
      ...process.env,
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgres://tenter:tenter@127.0.0.1:5432/tenter_test',
      SESSION_SECRET: 'e2e-session-secret-e2e-session-secret-e2e',
      SITE_URL: SHOP,
      PAYMENT_PROVIDER: 'test',
      NEXT_DIST_DIR: process.env.E2E_DIST_DIR ?? '.next-e2e',
      MESSAGE_PROVIDER: 'resend',
      RESEND_API_KEY: 're_test',
      RESEND_API_URL: `http://127.0.0.1:${(provider.address() as AddressInfo).port}`,
      EMAIL_FROM: 'orders@stitchford.com',
    },
    stdio: 'ignore',
  })
  await expect(async () => expect((await fetch(`${SHOP}/api/health`)).ok).toBe(true)).toPass({ timeout: 40_000 })
})

test.afterAll(async () => {
  shop.kill()
  await new Promise((done) => provider.close(done))
  await db.end()
})

test.beforeEach(async () => {
  taken = []
  up = true
  await db`delete from outbox`
})

/** Places an order in cash as a guest, from the product page to the confirmation. */
async function order(page: Page): Promise<string> {
  await addToBag(page, 'the-oxford-shirt', 'M')
  await openCheckout(page)
  await fillCheckout(page, '400050', /Mumbai, Maharashtra/)
  return placeInCash(page)
}

/** The line of the Messages list about the newest message of a kind. */
const line = (page: Page, message: string) => main(page).getByRole('row').filter({ hasText: message }).first()

test('an order is confirmed by email, and staff can see that it was sent and send it again', async ({ page, browser }) => {
  const number = await order(page)
  await expect.poll(() => taken.length).toBe(1)
  expect(taken[0]).toMatchObject({ to: [SHOPPER.email], from: 'Stitchford <orders@stitchford.com>', reply_to: 'care@stitchford.com', subject: `Your order ${number} is confirmed` })
  expect(taken[0]!.text).toContain(`order ${number}`)
  expect(taken[0]!.html).toContain('wordmark-email.png')

  const office = await (await browser.newContext({ baseURL: SHOP })).newPage()
  await openOffice(office, '/admin/messages', 'assistant')
  await expect(office.getByText('Messages are not being sent.')).toHaveCount(0)
  const email = line(office, SHOPPER.email)
  await expect(email).toContainText('Sent')
  // No service carries the SMS: it is kept, and cannot be sent from here, but its words can be copied.
  const sms = line(office, 'SMS')
  await expect(sms).toContainText('Not sent')
  await expect(sms.getByRole('button', { name: /^Send/ })).toHaveCount(0)
  await expect(sms.getByRole('button', { name: /^Copy ?: Order confirmed to \+91 / })).toBeVisible()
  await expectProfessionalCopy(office)
  await expectNoOverflow(office, 'Messages')

  // A copy within a minute of the first is refused; afterwards the customer receives it.
  const send = async () => {
    await email.getByRole('button', { name: `Send again Order confirmed to ${SHOPPER.email}` }).click()
    const dialog = office.getByRole('dialog', { name: `Send again to ${SHOPPER.email}?` })
    await expect(dialog).toContainText('A second copy will be sent.')
    await dialog.getByRole('button', { name: 'Send again', exact: true }).click()
    return dialog
  }
  const dialog = await send()
  await expect(dialog.getByRole('alert')).toContainText('less than a minute ago')
  // Closing the dialog reads the list again. Without a connection the page stays as it is, and so does the button.
  const asked = office.waitForEvent('requestfailed', (request) => request.url().endsWith('/api/health'))
  await office.context().setOffline(true)
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await asked
  await send()
  await expect(dialog.getByRole('alert')).toContainText('The connection was lost before your changes were confirmed.')
  await office.context().setOffline(false)
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await db`update outbox set sent_at = now() - interval '5 minutes', created_at = now() - interval '5 minutes' where channel = 'email'`
  await send()
  await expect(toast(office, `Message sent to ${SHOPPER.email}.`)).toBeVisible()
  await expect.poll(() => taken.length).toBe(2)
  expect(taken[1]!.text).toBe(taken[0]!.text)
  await expect(main(office).getByRole('row').filter({ hasText: SHOPPER.email })).toHaveCount(2)

  // The order's own page has the same message and the same button.
  await openOffice(office, `/admin/orders/${number}`)
  await expect(main(office).getByRole('region', { name: 'Messages to the customer' }).getByRole('button', { name: /^Send again/ })).toHaveCount(2)
  await office.context().close()
})

test('an email the provider could not take waits, and staff send it once the trouble is over', async ({ page, browser }) => {
  up = false
  await order(page)
  // Tried at once, and once more a few seconds later.
  await expect.poll(async () => (await db<{ attempts: number }[]>`select attempts from outbox where channel = 'email'`)[0]?.attempts, { timeout: 20_000 }).toBe(2)

  const office = await (await browser.newContext({ baseURL: SHOP })).newPage()
  await openOffice(office, '/admin/messages')
  await expect(main(office).getByText('1 message has not been sent yet.')).toBeVisible()
  await expect(line(office, SHOPPER.email)).toContainText('Waiting')
  await expect(line(office, SHOPPER.email)).toContainText('The provider did not respond.')
  await expectNoOverflow(office, 'Messages, one waiting')
  up = true
  await main(office).getByRole('button', { name: 'Send now', exact: true }).click()
  await expect(toast(office, '1 message sent.')).toBeVisible()
  await expect(line(office, SHOPPER.email)).toContainText('Sent')
  await expect(main(office).getByText('1 message has not been sent yet.')).toHaveCount(0)
  expect(taken).toHaveLength(1)
  await office.context().close()
})

test('customers sign in with a code by email while no SMS is sent', async ({ page }) => {
  await page.goto('/sign-in')
  // Only the email address is asked for. (The build knew of no provider, so its page asks for a mobile number until it is interactive.)
  await main(page).getByLabel('Email address', { exact: true }).fill(SHOPPER.email)
  await expect(page.getByLabel('Mobile number')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Use your mobile number instead' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Send code' }).click()
  await expect.poll(() => taken.length).toBe(1)
  expect(taken[0]).toMatchObject({ to: [SHOPPER.email], subject: 'Your Stitchford sign-in code' })
  await page.getByLabel('6-digit code').fill(taken[0]!.text.match(/\d{6}/)![0])
  await page.getByRole('button', { name: 'Verify and sign in' }).click()
  await expect(page).toHaveURL(/\/account$/)
})

test('no page promises an SMS or a WhatsApp message while only emails are sent', async ({ page, browser }) => {
  // A sold-out size: the email address is asked for, and a mobile number is refused.
  await page.goto('/products/the-oxford-shirt')
  const box = main(page)
  await expect(async () => {
    await box.getByRole('button', { name: '3XL Sold out' }).click({ timeout: 5000 })
    await expect(box.getByRole('group', { name: 'Size: 3XL' })).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 30_000 })
  await expect(box.getByText('Size 3XL is sold out. Enter your email address and we will notify you when it is back in stock.')).toBeVisible()
  const contact = box.getByRole('textbox', { name: 'Email address', exact: true })
  await contact.fill('99000 12345')
  await box.getByRole('button', { name: 'Notify me' }).click()
  await expect(box.getByRole('alert')).toHaveText('Enter an email address.')

  // Checkout asks for the number for the courier's sake, and offers no updates on WhatsApp.
  await addToBag(page, 'the-poplin-shirt', 'M')
  await openCheckout(page)
  await expect(main(page).getByText('For the courier to call you about your delivery')).toBeVisible()
  await expect(main(page)).not.toContainText(/WhatsApp|SMS/)
  await fillCheckout(page, '400050', /Mumbai, Maharashtra/)
  const number = await placeInCash(page)
  await expect(main(page)).toContainText(`We have emailed your order confirmation to ${SHOPPER.email} and will send delivery updates to the same address.`)
  await expect(main(page)).toContainText('We will send your tracking number by email as soon as')
  await expect(page.getByRole('region', { name: 'Delivery updates on WhatsApp' })).toHaveCount(0)
  await expect(main(page)).not.toContainText('SMS')
  await expectProfessionalCopy(page)
  await expectNoOverflow(page, 'Confirmation, by email only')

  // The office names the same ways, before and after the order is dispatched.
  const office = await (await browser.newContext({ baseURL: SHOP })).newPage()
  await openOffice(office, `/admin/orders/${number}`, 'assistant')
  await expect(main(office).getByRole('region', { name: 'Customer', exact: true })).toContainText(/Order updates\s*Email(?! and)/)
  await main(office).getByRole('button', { name: 'Mark as packed' }).click()
  await main(office).getByRole('button', { name: 'Mark as dispatched' }).click()
  const dispatch = office.getByRole('dialog', { name: 'Mark as dispatched' })
  await expect(dispatch).toContainText('The customer receives the tracking number, the GST invoice and the delivery code by email.')
  // A number of its own each time: the phone's run follows the desktop's in one database.
  await dispatch.getByLabel('AWB').fill(`7731${String(Date.now()).slice(-7)}`)
  await dispatch.getByRole('button', { name: `Mark order ${number} as dispatched` }).click()
  await expect.poll(() => taken.map((email) => email.subject)).toContain(`Your order ${number} is on its way`)
  expect(taken.at(-1)!.text).toMatch(/Your delivery code is \d{4}\./)

  await page.goto('/track')
  await main(page).getByRole('textbox', { name: 'Order number' }).fill(number)
  await main(page).getByRole('textbox', { name: 'Mobile number' }).fill(SHOPPER.mobile)
  await main(page).getByRole('button', { name: /^Track/ }).click()
  await expect(main(page)).toContainText('We have sent a delivery code by email. Please share it with the courier only when your parcel arrives.')
  await office.context().close()
})

test('a message that could not be sent is listed on the Overview', async ({ page }) => {
  await db`insert into outbox (channel, recipient, template, subject, body, failed_at, problem) values ('email', 'meera@example.invalid', 'order-dispatched', 'Your order SF-0999 is on its way', 'Order SF-0999 is on its way.', now(), 'address')`
  await openOffice(page, '/admin', 'assistant')
  const failed = main(page).getByRole('region', { name: 'Messages not sent' })
  await expect(failed).toContainText('Order dispatched')
  await expect(failed).toContainText('To meera@example.invalid')
  await expect(failed).toContainText('The address was not accepted. Please check it with the customer.')
  await expectProfessionalCopy(page)
  await expectNoOverflow(page, 'Overview, a failed message')
  await failed.getByRole('link', { name: 'View failed messages' }).click()
  await expect(page).toHaveURL(/\/admin\/messages\?state=failed$/)
  await expect(line(page, 'meera@example.invalid')).toContainText('Failed')
})

test('the owner sees which providers are connected and tests the email', async ({ page }) => {
  await openOffice(page, '/admin/messages/providers')
  await expect(main(page)).toContainText('Sent by Resend from Stitchford, orders@stitchford.com. Replies go to care@stitchford.com.')
  await expect(main(page)).toContainText('Until it is connected, customers sign in with a code sent to their email address, and order updates are sent by email only.')
  await expect(page.getByRole('heading', { name: 'How to connect email' })).toHaveCount(0)
  await expectProfessionalCopy(page)
  await expectNoOverflow(page, 'Providers')
  await main(page).getByRole('button', { name: 'Send a test email' }).click()
  await expect(toast(page, 'Test email sent to priya@stitchford.com.')).toBeVisible()
  expect(taken[0]).toMatchObject({ to: ['priya@stitchford.com'], subject: 'Test email from Stitchford' })
})

test('without a provider the office says that nothing is sent, and how to connect one', async ({ browser }) => {
  // The shop as the other specs know it.
  const office = await (await browser.newContext({ baseURL: `http://localhost:${process.env.E2E_PORT ?? 3200}` })).newPage()
  await db`insert into outbox (channel, recipient, template, subject, body) values ('email', ${SHOPPER.email}, 'order-confirmed', 'Your order SF-0999 is confirmed', 'Thank you, Meera.')`
  await openOffice(office, '/admin/messages')
  await expect(main(office).getByText('Messages are not being sent.')).toBeVisible()
  await expect(line(office, SHOPPER.email)).toContainText('Not sent')
  await expect(line(office, SHOPPER.email).getByRole('button', { name: /^Send/ })).toHaveCount(0)
  await main(office).getByRole('link', { name: 'How to connect email' }).click()
  await expect(office.getByRole('heading', { name: 'How to connect email' })).toBeVisible()
  await expect(main(office)).toContainText('add stitchford.com under Domains')
  await expectProfessionalCopy(office)
  await expectNoOverflow(office, 'Providers, none connected')
  await office.context().close()
})
