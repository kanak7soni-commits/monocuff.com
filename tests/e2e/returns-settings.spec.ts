import { expect, test } from './base'
import { deliveredOrder, dialog, look, newCustomer, signInCustomer } from './customers'
import { closeDb } from './helpers'
import { db, main, openOffice, putBack, save } from './office'

/*
 * The owner's choices about returns, changed in the office and followed in the shop, at 1440 px and
 * 390 px. Each test puts back what it changed; afterAll does it again for one that stopped half way.
 */

const SCREENS = { 'settings.contact': '/admin/settings/contact', 'settings.policies': '/admin/settings/policies' }
const OXFORD = { slug: 'the-oxford-shirt', colour: 'White', size: 'L' }

test.afterAll(async ({ browser }) => {
  await putBack(browser, SCREENS)
  await db.end()
  await closeDb()
})

test('parcels and returns go to their own address, and the registered office stays on the terms', async ({ page, browser }) => {
  const order = await deliveredOrder(await newCustomer({ guest: true }), [OXFORD])
  await openOffice(page, SCREENS['settings.contact'])
  const office = await main(page).getByLabel('Registered office').inputValue()
  const address = main(page).getByLabel('Address for parcels and returns')
  await address.fill('Gala 6, Rahul Industrial Estate, Bhiwandi, Maharashtra')
  await main(page).getByLabel('Telephone at this address').fill('98200 11223')
  // Without its PIN code a courier could not bring a parcel back.
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(main(page).getByText('Include the PIN code, so that parcels can be returned to you.')).toBeVisible()
  await address.fill('Gala 6, Rahul Industrial Estate, Bhiwandi, Maharashtra 421302')
  await save(page, 'Contact and legal details')
  await look(page, 'Contact and legal')

  // The label of an order placed before the change: the name customers know first, then the new address.
  await openOffice(page, `/admin/orders/labels?orders=${order.number}`)
  const label = page.getByRole('article', { name: `Address label for order ${order.number}` })
  await expect(label).toContainText(/If undelivered, return to\s*Stitchford\s*Stitchford Clothing Private Limited, Gala 6, Rahul Industrial Estate/)
  await expect(label).toContainText('421302. Telephone +91 98200 11223.')

  const shopper = await (await browser.newContext({ viewport: page.viewportSize() ?? undefined, locale: 'en-IN', timezoneId: 'Asia/Kolkata' })).newPage()
  await shopper.goto('/help/returns')
  await expect(main(shopper).getByText(/Gala 6, Rahul Industrial Estate, Bhiwandi, Maharashtra 421302 \(telephone \+91 98200 11223\)/)).toBeVisible()
  await look(shopper, 'Returns & exchanges with an address for parcels')
  await shopper.goto('/legal/terms')
  await expect(main(shopper).getByText(`with its registered office at ${office}`)).toBeVisible()
  await expect(main(shopper).getByText(/by tracked courier to Stitchford Clothing Private Limited, Gala 6/)).toBeVisible()
  await expect(shopper.getByRole('contentinfo')).toContainText(office)
  await shopper.context().close()

  await putBack(browser, { 'settings.contact': SCREENS['settings.contact'] })
})

test('the first pickup day and the packing instructions are followed on the return form and the help page', async ({ page, browser }) => {
  const customer = await newCustomer()
  const order = await deliveredOrder(customer, [OXFORD])
  const shopper = await signInCustomer(browser, customer, `/account/orders/${order.number}/return`)
  await shopper.setViewportSize(page.viewportSize()!)
  const dates = main(shopper).getByRole('group', { name: 'Pickup date' }).getByRole('radio')
  await expect(dates).toHaveCount(3)
  const third = await dates.nth(2).getAttribute('value')

  await openOffice(page, SCREENS['settings.policies'])
  await main(page).getByLabel('First pickup day').fill('3')
  await main(page).getByLabel('Packing instructions').fill('Please fold each item into a strong bag.')
  await save(page, 'Policies')
  await look(page, 'Policies')

  await shopper.reload()
  await expect(dates).toHaveCount(3)
  expect(await dates.first().getAttribute('value')).toBe(third)
  await expect(main(shopper)).toContainText('Please fold each item into a strong bag.')
  await expect(main(shopper)).not.toContainText('original bag')
  await shopper.goto('/help/returns')
  await expect(main(shopper)).toContainText('Choose a pickup date from three working days, starting 3 working days after your request.')
  await expect(main(shopper)).toContainText('Please fold each item into a strong bag.')
  await look(shopper, 'Returns & exchanges with a later first pickup')
  await shopper.context().close()
  await putBack(browser, { 'settings.policies': SCREENS['settings.policies'] })
})

test('customers send their returns themselves, and no page promises a pickup', async ({ page, browser }) => {
  await openOffice(page, SCREENS['settings.policies'])
  await main(page).getByLabel('How items are returned').selectOption({ label: 'The customer sends the parcel' })
  await save(page, 'Policies')
  const customer = await newCustomer()
  const order = await deliveredOrder(customer, [OXFORD])
  // An order keeps the way it was placed with: this one was placed after the change.
  await db`update orders set return_courier_cap = 50000 where id = ${order.id}`

  const shopper = await signInCustomer(browser, customer, `/account/orders/${order.number}/return`)
  await shopper.setViewportSize(page.viewportSize()!)
  await expect(main(shopper).getByRole('group', { name: 'Pickup date' })).toHaveCount(0)
  await expect(main(shopper)).not.toContainText(/pickup/i)
  await look(shopper, 'Return form for a parcel the customer sends')
  await main(shopper).getByRole('combobox', { name: 'Reason for return' }).selectOption('Too big')
  await main(shopper).getByRole('button', { name: 'Request return' }).click()
  const done = main(shopper).getByRole('status').filter({ hasText: /Your return number is RT-/ })
  await expect(done).toBeFocused()
  await expect(done).toContainText(/to us by tracked courier, with this number inside the parcel\./)
  await expect(main(shopper).getByRole('heading', { name: 'Send your parcel to' }).locator('xpath=..')).toContainText(/Stitchford Clothing Private Limited.*Telephone \+91/)
  await look(shopper, 'A return the customer sends, requested')

  for (const path of ['/', '/help/returns', '/help/faqs', '/legal/terms', `/products/${OXFORD.slug}`]) {
    await shopper.goto(path)
    await expect(main(shopper), path).not.toContainText(/doorstep pickup|free returns/i)
  }
  await shopper.context().close()
  await putBack(browser, { 'settings.policies': SCREENS['settings.policies'] })
})

test('the refund of an order paid in cash goes to the account the customer gives, and can be changed until it is paid', async ({ page, browser }) => {
  const customer = await newCustomer()
  const order = await deliveredOrder(customer, [OXFORD], { inCash: true })
  const shopper = await signInCustomer(browser, customer, `/account/orders/${order.number}/return`)
  await shopper.setViewportSize(page.viewportSize()!)
  await main(shopper).getByRole('combobox', { name: 'Reason for return' }).selectOption('Too big')
  const account = main(shopper).getByRole('group', { name: 'Where should we send your refund?' })
  await expect(account.getByRole('radio', { name: /^By phone/ })).toBeChecked()
  await account.getByRole('radio', { name: /^UPI ID/ }).check()
  await account.getByLabel('Your UPI ID').fill('meera')
  await main(shopper).getByRole('button', { name: 'Request pickup' }).click()
  await expect(account.getByText('Enter your UPI ID, for example name@okicici.')).toBeVisible()
  await expect(account.getByLabel('Your UPI ID')).toBeFocused()
  await look(shopper, 'Return form with an account to correct')
  await account.getByLabel('Your UPI ID').fill('meera.iyer@okaxis')
  await main(shopper).getByRole('button', { name: 'Request pickup' }).click()
  await expect(main(shopper).getByRole('status').filter({ hasText: 'Your pickup is booked' })).toBeFocused()
  await expect(main(shopper)).toContainText('to UPI ID me••••@okaxis')
  await expect(main(shopper)).not.toContainText(/We will call you/)

  // Changed on the return, in the account.
  await shopper.goto(`/account/orders/${order.number}`)
  await main(shopper).getByRole('button', { name: 'Change refund account' }).click()
  // The keyboard goes to the form, back to the button when it is left, and to the form again.
  await expect(main(shopper).getByLabel('Your UPI ID')).toBeFocused()
  await main(shopper).getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(main(shopper).getByRole('button', { name: 'Change refund account' })).toBeFocused()
  await shopper.keyboard.press('Enter')
  const change = main(shopper).getByRole('group', { name: 'Where should we send your refund?' })
  await change.getByRole('radio', { name: 'Bank account' }).check()
  await change.getByLabel('Account holder’s name').fill('Meera Iyer')
  await change.getByLabel('Account number').fill('1234 5678 9012')
  await change.getByLabel('IFSC').fill('hdfc0000123')
  await look(shopper, 'An order with its refund account being changed')
  await main(shopper).getByRole('button', { name: 'Save refund account' }).click()
  await expect(main(shopper).getByText('Saved. Your refund will be sent to bank account •••• 9012, HDFC0000123.')).toBeFocused()
  await shopper.context().close()

  // The office's Refund dialog opens with it, in full for the transfer.
  const [ret] = await db<{ number: string }[]>`update returns set status = 'received' where order_id = ${order.id} returning number`
  await openOffice(page, `/admin/returns/${ret!.number}`)
  await expect(main(page)).not.toContainText('123456789012')
  const refund = await dialog(page, /^Refund ₹/, 'Refund return')
  await expect(refund).toContainText('Meera Iyer, account 123456789012, IFSC HDFC0000123')
  await expect(refund).toContainText('Transfer the money from your bank or UPI app first, then record the refund here.')
  await refund.getByLabel(/UTR/).fill('UTR990011')
  await refund.getByRole('button', { name: /^Refund return / }).click()
  await expect(main(page)).toContainText('Refunded')
})
