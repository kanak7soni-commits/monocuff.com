import { expect, test, type Page } from '@playwright/test'
import { confirm, deliveredOrder, dialog, look, newCustomer, signInCustomer } from './customers'
import { latestMessage } from './helpers'
import { addToBag, db, fillCheckout, main, openCheckout, openOffice, placeInCash, putBack, SHOPPER, toast } from './office'

/*
 * Messages, Wording in the office: the owner's words are seen in the preview, published and written to
 * customers; a message switched off is not queued and no page promises it; words that would leave out
 * what a customer needs are not published; an assistant reads the wording and changes nothing.
 */

const WORDING = '/admin/messages/wording'
const CONFIRMED = `${WORDING}/order-confirmed`
const ORIGINAL = 'Thank you, {{firstName}}. Your {{storeName}} order {{orderNumber}} is confirmed'

test.slow()

/** The orders placed here, which leave the queue of orders to pack once the tests are done. */
const placed: string[] = []

test.afterAll(async ({ browser }) => {
  if (placed.length) await db`update orders set status = 'cancelled' where number in ${db(placed.splice(0))}`
  const page = await browser.newPage()
  await discardDraft(page)
  await page.close()
  await putBack(browser, { messages: CONFIRMED })
  if (await hasDraft()) {
    const last = await browser.newPage()
    await openOffice(last, CONFIRMED)
    await publish(last)
    await last.close()
  }
})

const hasDraft = async () => (await db<{ draft: unknown }[]>`select draft from site_documents where key = 'messages'`)[0]?.draft != null

/** Leaves nothing of a test that stopped half-way in the draft. */
async function discardDraft(page: Page) {
  if (!(await hasDraft())) return
  await openOffice(page, CONFIRMED)
  await page.getByRole('button', { name: 'Discard changes' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /^Discard/ }).click()
  await expect.poll(hasDraft).toBe(false)
}

async function publish(page: Page) {
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(toast(page, 'Message wording published.').last()).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText(/^Unsaved changes\./)).toHaveCount(0)
}

const email = (page: Page) => page.frameLocator('iframe[title]')

const queued = async (template: string, recipient: string) => (await db<{ n: number }[]>`select count(*)::int as n from outbox where template = ${template} and recipient = ${recipient}`)[0]!.n

async function placeOrder(page: Page): Promise<string> {
  await addToBag(page, 'the-oxford-shirt', 'M')
  await openCheckout(page)
  await fillCheckout(page, '400050', /Mumbai/)
  const number = await placeInCash(page)
  placed.push(number)
  return number
}

test('the owner’s words for Order confirmed are previewed, published and written to a customer, and the original words are put back', async ({ page, browser }) => {
  await openOffice(page, '/admin/messages')
  await main(page).getByRole('link', { name: 'Wording', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Message wording' })).toBeVisible()
  await look(page, 'Message wording')
  await main(page).getByRole('link', { name: 'Order confirmed', exact: true }).filter({ visible: true }).click()
  await expect(page).toHaveURL(new RegExp(`${CONFIRMED}$`))
  await page.waitForLoadState('networkidle')

  const text = main(page).getByLabel('Email text')
  await expect(text).toHaveValue(new RegExp(`^${ORIGINAL.replace(/[{}]/g, '\\$&')}`))
  await expect(email(page).getByText(/^Thank you, Ananya\. Your Stitchford order SF-0419 is confirmed/)).toBeVisible()

  // The words, with a detail chosen from the list; the preview follows as they are typed.
  await main(page).getByLabel('Subject').fill('Namaste, order {{orderNumber}} is confirmed')
  await text.fill('Namaste {{firstName}}, we are preparing order {{orderNumber}} for you. It will arrive on ')
  const insert = page.getByRole('dialog', { name: 'Insert a detail' })
  await main(page).getByRole('button', { name: 'Insert a detail' }).nth(1).click()
  await insert.getByLabel('Find a detail').fill('delivery date')
  await insert.getByRole('button', { name: /^Delivery date/ }).click()
  await expect(insert).toBeHidden()
  await expect(text).toBeFocused()
  await expect(text).toHaveValue(/It will arrive on \{\{deliveryDate\}\}$/)
  await page.keyboard.type('.')
  await expect(email(page).getByText('Namaste Ananya, we are preparing order SF-0419 for you. It will arrive on Thursday 29 October.')).toBeVisible()
  await expect(email(page).getByRole('heading', { name: 'Namaste, order SF-0419 is confirmed' })).toBeVisible()
  await main(page).getByLabel('Message text').fill('Order {{orderNumber}} is confirmed.')
  await expect(main(page).getByText('Order SF-0419 is confirmed.', { exact: true })).toBeVisible()
  await expect(main(page).getByText(/this example has 27 characters and is charged as 1 SMS\./)).toBeVisible()
  await look(page, 'Order confirmed')

  await publish(page)
  const shopper = await browser.newPage()
  const number = await placeOrder(shopper)
  const sent = await latestMessage(SHOPPER.email, 'order-confirmed')
  expect(sent.subject).toBe(`Namaste, order ${number} is confirmed`)
  expect(sent.body).toMatch(new RegExp(`^Namaste Meera, we are preparing order ${number} for you\\. It will arrive on \\w+day \\d+ \\w+\\.\\n\\nIf you have any questions, `))

  // The list says it is reworded; the original words come back with one press.
  await openOffice(page, WORDING)
  await expect(main(page).getByRole('row', { name: /Order confirmed/ }).or(main(page).getByRole('listitem').filter({ hasText: 'Order confirmed' })).first()).toContainText('Changed')
  await openOffice(page, CONFIRMED)
  await main(page).getByRole('button', { name: 'Use the original words' }).click()
  await expect(text).toHaveValue(/^Thank you, \{\{firstName\}\}\./)
  await toastUndo(page)
  await expect(text).toHaveValue(/^Namaste \{\{firstName\}\}/)
  await main(page).getByRole('button', { name: 'Use the original words' }).click()
  await publish(page)
  const again = await placeOrder(shopper)
  expect((await latestMessage(SHOPPER.email, 'order-confirmed')).body).toContain(`Thank you, Meera. Your Stitchford order ${again} is confirmed`)
  await shopper.close()
})

const toastUndo = (page: Page) => page.getByRole('region', { name: 'Notifications' }).getByRole('button', { name: 'Undo' }).click()

test('a message switched off is not queued, and no page promises it', async ({ page, browser }) => {
  const customer = await newCustomer()
  const order = await deliveredOrder(customer, [{ slug: 'the-oxford-shirt', colour: 'Sky', size: 'M' }])
  await db`update orders set status = 'shipped', estimated_delivery = current_date + 1 where id = ${order.id}`
  await db`update shipments set delivery_code = '4821', events = jsonb_build_array(events -> 0) where order_id = ${order.id}`
  const promise = /We will also send it .*on the day of delivery\./
  const account = await signInCustomer(browser, customer, `/account/orders/${order.number}`)
  await expect(main(account).getByText(promise)).toBeVisible()

  for (const [kind, name] of [['out-for-delivery', 'Out for delivery'], ['order-delivered', 'Order delivered']] as const) {
    await openOffice(page, `${WORDING}/${kind}`)
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
    await main(page).getByRole('switch', { name: 'Send this message' }).click()
    await publish(page)
  }
  await openOffice(page, WORDING)
  await expect(main(page).getByText('Off', { exact: true }).filter({ visible: true })).toHaveCount(2)

  await account.reload()
  await expect(main(account).getByText('Your delivery code is 4821.')).toBeVisible()
  await expect(main(account).getByText(promise)).toHaveCount(0)

  await openOffice(page, `/admin/orders/${order.number}`)
  const update = await dialog(page, 'Add tracking update', 'Add tracking update')
  await expect(update.getByText('The update appears in the customer’s order tracking.')).toBeVisible()
  await expect(update.getByText(/sends the customer a message/)).toHaveCount(0)
  await update.getByLabel('Status').selectOption('out_for_delivery')
  await confirm(update, 'Add tracking update')
  const deliver = await dialog(page, 'Mark as delivered', 'Mark as delivered')
  await expect(deliver.getByText(/A message is queued/)).toHaveCount(0)
  await confirm(deliver, `Mark order ${order.number} as delivered`)
  await expect.poll(async () => (await db`select status from orders where id = ${order.id}`)[0]!.status).toBe('delivered')
  for (const kind of ['out-for-delivery', 'order-delivered']) for (const to of [customer.email, customer.mobile]) expect(await queued(kind, to)).toBe(0)

  // Back on, the promise is back.
  for (const kind of ['out-for-delivery', 'order-delivered']) {
    await openOffice(page, `${WORDING}/${kind}`)
    await main(page).getByRole('switch', { name: 'Send this message' }).click()
    await publish(page)
  }
  await account.context().close()
})

test('an unknown detail and a missing order number are not published; a draft keeps them to finish', async ({ page }) => {
  await openOffice(page, CONFIRMED)
  const text = main(page).getByLabel('Email text')
  const press = () => page.getByRole('button', { name: 'Publish', exact: true }).click()

  await text.fill('Thank you. Order {{orderNumber}} is confirmed. {{refundAmount}}')
  await press()
  await expect(text).toHaveAttribute('aria-invalid', 'true')
  await expect(text).toBeFocused()
  await expect(text).toHaveAccessibleDescription(/“Refund amount” is a detail this text does not have\. Remove it, or choose another with Insert a detail\./)

  // A detail that does not apply to every order would leave a hole beside the order number.
  await text.fill('Thank you. You saved {{discount}} on your order {{orderNumber}}.')
  await press()
  await expect(text).toHaveAccessibleDescription(/“Discount amount” does not always apply\. Put it in a sentence of its own, or in brackets, so that it can be left out\./)
  await text.fill('Thank you. Order {{orderNumber}} is confirmed. You saved {{discount}}.')
  await expect(text).not.toHaveAttribute('aria-invalid', 'true')
  await expect(email(page).getByText('Thank you. Order SF-0419 is confirmed. You saved ₹200.')).toBeVisible()
  await main(page).getByLabel('Leave out the details that do not always apply').check()
  await expect(email(page).getByText('Thank you. Order SF-0419 is confirmed.', { exact: true })).toBeVisible()
  await main(page).getByLabel('Leave out the details that do not always apply').uncheck()

  await text.fill('Thank you, {firstName}. Order {{orderNumber}} is confirmed.')
  await press()
  await expect(text).toHaveAccessibleDescription(/Remove the curly brackets, or use Insert a detail\./)

  await text.fill('Thank you. Your order is confirmed.')
  await expect(text).not.toHaveAttribute('aria-invalid', 'true')
  await press()
  await expect(text).toHaveAccessibleDescription(/“Order number” must stay in this text\. Use Insert a detail to put it back\./)
  await look(page, 'Order confirmed, with a problem')
  expect((await db`select published from site_documents where key = 'messages'`)[0]!.published.kinds['order-confirmed']).toBeUndefined()

  await page.getByRole('button', { name: 'Save draft' }).click()
  await expect(toast(page, /^Message wording draft saved\./)).toBeVisible()
  await openOffice(page, `${WORDING}/order-delivered`)
  await expect(main(page).getByRole('link', { name: 'Order confirmed', exact: true })).toBeVisible()
  await openOffice(page, WORDING)
  await expect(main(page).getByText(/Changed: Order confirmed\./)).toBeVisible()
  // Discarding from another message says what else goes.
  await openOffice(page, `${WORDING}/order-delivered`)
  await page.getByRole('button', { name: 'Discard changes' }).click()
  await expect(page.getByRole('dialog').getByText('This also discards the changes to Order confirmed.')).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
  await discardDraft(page)
  await openOffice(page, CONFIRMED)
  await expect(text).toHaveValue(/^Thank you, \{\{firstName\}\}\./)
})

test('the sender’s name, the reply address and the closing words are set for every email', async ({ page, browser }) => {
  await openOffice(page, `${WORDING}/sender`)
  await main(page).getByLabel('Sender’s name').fill('Stitchford orders')
  await main(page).getByLabel('Reply address').fill('not an address')
  // Emptied again, the store's own address is used, as the hint says.
  const envelope = main(page).locator('dl').filter({ hasText: 'Subject' })
  await expect(envelope).toContainText('not an address')
  await main(page).getByLabel('Reply address').fill('')
  await expect(envelope).toContainText(/Reply address\s*\S+@/)
  await main(page).getByLabel('Reply address').fill('not an address')
  await expect(page.getByText('Unsaved changes. Save them as a draft, or publish them to use them in new messages.')).toBeVisible()
  await main(page).getByLabel('Closing words').fill('With thanks,\n{{storeName}}')
  await expect(email(page).getByText(/^With thanks,/)).toBeVisible()
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(main(page).getByLabel('Reply address')).toHaveAttribute('aria-invalid', 'true')
  await main(page).getByLabel('Reply address').fill('replies@stitchford.com')
  await look(page, 'Sender and closing words')
  await publish(page)
  const shopper = await browser.newPage()
  await placeOrder(shopper)
  expect((await latestMessage(SHOPPER.email, 'order-confirmed')).body).toMatch(/\n\nWith thanks,\nStitchford$/)
  await shopper.close()
  await main(page).getByLabel('Sender’s name').fill('')
  await main(page).getByLabel('Reply address').fill('')
  await main(page).getByRole('button', { name: 'Use the original words' }).click()
  await publish(page)
})

test('an assistant reads the wording and changes nothing', async ({ page }) => {
  await openOffice(page, CONFIRMED, 'assistant')
  await expect(page.getByRole('heading', { level: 1, name: 'Order confirmed' })).toBeVisible()
  await expect(main(page).getByLabel('Email text')).toBeDisabled()
  await expect(email(page).getByText(/^Thank you, Ananya\./)).toBeVisible()
  await expect(page.getByText('You can view the wording of messages. Only managers and owners can edit it.')).toBeVisible()
  for (const name of ['Publish', 'Save draft', 'Insert a detail', 'Restore', 'Use the original words']) await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0)
  await look(page, 'Order confirmed, for an assistant')
  await openOffice(page, `${WORDING}/order-delivered`, 'assistant')
  await expect(main(page).getByRole('switch', { name: 'Send this message' })).toBeDisabled()
})
