import { readFileSync } from 'node:fs'
import { expect, test, type Page } from './base'
import { confirm, deliveredOrder, dialog, look, newCustomer, signInCustomer } from './customers'
import { latestMessage } from './helpers'
import { addToBag, db, main, openOffice, toast } from './office'

/*
 * What the office can do about people, at 1440 px and 390 px: a customer's details, cash on
 * delivery, notes and data; a guest forgotten; the newsletter; an owner's recovery codes and
 * devices; the history of everyone's changes; notices by email; and complaints.
 */

const OXFORD = { slug: 'the-oxford-shirt', colour: 'White', size: 'L' }

async function saved(page: Page, link: string | RegExp): Promise<string> {
  const [download] = await Promise.all([page.waitForEvent('download'), main(page).getByRole('link', { name: link }).click()])
  return readFileSync((await download.path())!, 'utf8')
}

test('a customer: details corrected, cash on delivery stopped, a note and an email, then the account closed and erased', async ({ page, browser }) => {
  const customer = await newCustomer()
  const order = await deliveredOrder(customer, [OXFORD])
  await db`insert into addresses (user_id, full_name, mobile, pin, line1, line2, city, state_code, is_default)
    values (${customer.id}, ${customer.name}, ${customer.mobile}, '560001', '22 Lavelle Road', 'Ashok Nagar', 'Bengaluru', '29', true)`
  await openOffice(page, `/admin/customers?q=${encodeURIComponent(customer.typed)}`, 'manager')
  await main(page).getByRole('link', { name: 'Meera Iyer' }).first().click()
  await expect(page.getByRole('heading', { level: 1, name: 'Meera Iyer' })).toBeVisible()
  await look(page, 'a customer')

  // Another account's mobile number is refused beside its field; the correction needs a reason.
  const edit = await dialog(page, 'Edit customer', 'Edit customer')
  await edit.getByLabel('Name').fill('Meera Iyer-Nair')
  await edit.getByLabel('Mobile number').fill('98200 41873')
  await edit.getByLabel('Reason').fill('Requested by telephone')
  await edit.getByRole('button', { name: 'Save changes' }).click()
  await expect(edit.getByRole('alert').first()).toBeVisible()
  await edit.getByLabel('Mobile number').fill(customer.typed)
  await edit.getByLabel('Email address').fill(`new.${customer.email}`)
  await confirm(edit, 'Save changes')
  await expect(page.getByRole('heading', { level: 1, name: 'Meera Iyer-Nair' })).toBeVisible()
  expect((await latestMessage(customer.email, 'email-changed')).body).toContain('email')
  // The address they had before is kept with the account, and finds it.
  await expect(main(page).getByText('Previous contact details')).toBeVisible()
  await expect(main(page).getByText(customer.email, { exact: true }).first()).toBeVisible()
  const list = await page.context().newPage()
  await openOffice(list, `/admin/customers?q=${encodeURIComponent(customer.email)}`, 'manager')
  await expect(main(list).getByRole('link', { name: 'Meera Iyer-Nair' })).toHaveCount(1)
  await list.close()

  // The customer's name changes in their account meanwhile: this page, opened before, does not put the old one back.
  await db`update users set name = 'Meera Nair' where id = ${customer.id}`
  const old = await dialog(page, 'Edit customer', 'Edit customer')
  await old.getByLabel('Reason').fill('Requested by phone')
  await old.getByRole('button', { name: 'Save changes' }).click()
  const refusal = old.getByRole('alert').filter({ hasText: 'Your changes were not saved.' })
  await expect(refusal).toContainText('These details have been changed since you opened them. Open the latest version to see the changes.')
  await refusal.getByRole('button', { name: 'Open latest version' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Meera Nair', exact: true })).toBeVisible()

  // Checkout offers the other ways to pay, and cash again once it is allowed.
  await confirm(await dialog(page, 'Stop cash on delivery', 'Stop cash on delivery?'), 'Stop cash on delivery')
  await expect(main(page).getByText('No cash on delivery').first()).toBeVisible()
  const theirs = await signInCustomer(browser, customer, '/account')
  await addToBag(theirs, 'the-oxford-shirt', 'M')
  await theirs.goto('/checkout')
  await expect(theirs.getByRole('radio', { name: 'UPI', exact: true })).toBeVisible()
  await expect(theirs.getByRole('radio', { name: 'Cash on delivery' })).toHaveCount(0)
  await confirm(await dialog(page, 'Offer cash on delivery', 'Offer cash on delivery?'), 'Offer cash on delivery')
  await theirs.reload()
  await expect(theirs.getByRole('radio', { name: 'Cash on delivery' })).toBeVisible()

  // A note is on their orders too.
  await main(page).getByLabel('Add a note').fill('Prefers delivery after 6 pm.')
  await main(page).getByRole('button', { name: 'Add note' }).click()
  await expect(main(page).getByText('Prefers delivery after 6 pm.').first()).toBeVisible()
  const write = await dialog(page, 'Write to the customer', 'Write to the customer')
  await write.getByLabel('Subject').fill('Your question about sizes')
  await write.getByLabel('Message').fill('The L measures 112 cm at the chest.')
  await confirm(write, 'Send email')
  expect((await latestMessage(`new.${customer.email}`, 'written')).body).toContain('The L measures 112 cm at the chest.')

  // A copy of their data, then the account closed: signed out at once, the order kept.
  const file = await saved(page, 'Download their data')
  expect(file).toContain(order.number)
  expect(file).toContain('22 Lavelle Road')
  const erase = await dialog(page, 'Close account and erase data', 'Close account and erase data?')
  await erase.getByRole('button', { name: 'Close account and erase data' }).click()
  await expect(page).toHaveURL(/\/admin\/customers\?erased=1/)
  await expect(main(page).getByText('Personal data erased.')).toBeVisible()
  expect(await db`select 1 from users where id = ${customer.id}`).toHaveLength(0)
  await theirs.goto('/account')
  await expect(theirs).toHaveURL(/\/sign-in/)
  await theirs.context().close()
  await openOffice(page, `/admin/orders/${order.number}`, 'manager')
  await expect(page.getByRole('heading', { level: 1, name: `Order ${order.number}` })).toBeVisible()
})

test('orders placed without signing in are added to an account: one by the customer, one by a manager', async ({ page, browser }, info) => {
  const customer = await newCustomer()
  const [own, other] = [await deliveredOrder(customer, [OXFORD]), await deliveredOrder(customer, [OXFORD])]
  // As if both had been placed signed out; the second with an address that no code has confirmed.
  const address = `asha.${info.project.name}.${Date.now()}@example.in`
  await db`update orders set user_id = null where number in (${own.number}, ${other.number})`
  await db`update orders set mobile = '+919800011122', email = ${address} where number = ${other.number}`
  await db`update users set email = ${address}, email_verified_at = null where id = ${customer.id}`

  const theirs = await signInCustomer(browser, customer, '/account')
  const number = main(theirs).getByRole('textbox', { name: 'Order number' })
  await number.fill(other.number)
  await main(theirs).getByRole('button', { name: 'Add order', exact: true }).click()
  await expect(main(theirs).getByText(/^We could not add this order\./)).toBeVisible()
  await number.fill(own.number)
  await main(theirs).getByRole('button', { name: 'Add order', exact: true }).click()
  await expect(toast(theirs, `Order ${own.number} has been added to your account.`)).toBeVisible()
  await expect(main(theirs).getByRole('link', { name: new RegExp(own.number) }).first()).toBeVisible()
  // Below a list of orders the form waits behind a button.
  await expect(number).toHaveCount(0)
  await expect(main(theirs).getByRole('button', { name: 'Add an order' })).toBeVisible()
  await theirs.context().close()

  await openOffice(page, `/admin/customers/${customer.id}`, 'manager')
  const add = await dialog(page, 'Add an order to this account', 'Add an order to this account')
  await add.getByLabel('Order number').fill(other.number)
  await add.getByRole('button', { name: 'Find order' }).click()
  await expect(add.getByText('Please check these with the customer before you add the order.')).toBeVisible()
  await expect(add.locator('.price')).toHaveText(/^₹/)
  await confirm(add, `Add order ${other.number}`)
  await expect(main(page).getByRole('link', { name: other.number }).filter({ visible: true }).first()).toBeVisible()
  expect(await db`select 1 from orders where user_id = ${customer.id}`).toHaveLength(2)
})

test('a guest is found by mobile number, and their data erased', async ({ page }) => {
  const guest = await newCustomer({ guest: true })
  const order = await deliveredOrder(guest, [OXFORD])
  await openOffice(page, '/admin/customers?kind=guest', 'manager')
  await main(page).getByRole('searchbox', { name: 'Search' }).fill(guest.typed)
  await main(page).getByRole('button', { name: 'Apply filters' }).click()
  // Other journeys' guests have the same name: the list has followed the search once hers is the only one.
  await expect(main(page).getByRole('link', { name: 'Meera Iyer' })).toHaveCount(1)
  await main(page).getByRole('link', { name: 'Meera Iyer' }).click()
  await expect(main(page).getByText('Guest', { exact: true }).first()).toBeVisible()
  await expect(main(page).getByRole('link', { name: order.number }).filter({ visible: true }).first()).toBeVisible()
  const erase = await dialog(page, 'Erase personal data', 'Erase personal data?')
  await erase.getByRole('button', { name: 'Erase personal data' }).click()
  await expect(page).toHaveURL(/erased=1/)
  await page.goto(`/admin/customers?q=${guest.mobile.slice(3)}`)
  await expect(main(page).getByText(/No customers match/)).toBeVisible()
})

test('the newsletter: a subscriber added with how they agreed, who leaves by their own link', async ({ page, browser }, info) => {
  const email = `asha.${info.project.name}.${Date.now()}@example.in`
  await openOffice(page, '/admin/newsletter', 'manager')
  await look(page, 'Newsletter')
  const add = await dialog(page, 'Add a subscriber', 'Add a subscriber')
  await add.getByLabel('Email address').fill(email)
  await add.getByRole('button', { name: 'Add subscriber' }).click()
  await expect(add.getByRole('alert').first()).toBeVisible()
  await add.getByLabel('How the person agreed').selectOption({ index: 1 })
  await confirm(add, 'Add subscriber')

  await page.goto(`/admin/newsletter?q=${encodeURIComponent(email)}`)
  const line = (await saved(page, /Download filtered list as a spreadsheet/)).split('\r\n').find((l) => l.startsWith(email))!
  const link = new URL(line.split(',').at(-1)!).pathname

  const reader = await (await browser.newContext()).newPage()
  await reader.goto(link)
  await expect(reader.getByRole('heading', { level: 1, name: 'Unsubscribe' })).toBeVisible()
  await look(reader, 'Unsubscribe')
  await reader.waitForLoadState('networkidle')
  await main(reader).getByRole('button', { name: /^Unsubscribe/ }).click()
  await expect(main(reader).getByText('You have been unsubscribed.')).toBeVisible()
  await reader.context().close()
  await page.goto(`/admin/newsletter?q=${encodeURIComponent(email)}&state=left`)
  await expect(main(page).getByText(email).filter({ visible: true }).first()).toBeVisible()
  await db`delete from newsletter_subscribers where email = ${email}`
})

test('an owner: recovery codes made, one used on Forgotten password, a device signed out and the history of it', async ({ page, browser }, info) => {
  // An owner of this test's own, with the sample owner's password.
  const name = `Kavya Menon ${info.project.name}`
  const email = `kavya.${info.project.name}.${Date.now()}@stitchford.com`
  const [kavya] = await db<{ id: string }[]>`insert into staff (email, name, role, password_hash, active, must_change_password)
    select ${email}, ${name}, 'owner', password_hash, true, false from staff where email = 'priya@stitchford.com' returning id`
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
  const hers = await (await browser.newContext({ locale: 'en-IN', timezoneId: 'Asia/Kolkata' })).newPage()
  await hers.goto('/admin/sign-in?next=/admin/password')
  await hers.getByLabel('Email address').fill(email)
  await hers.getByLabel('Password', { exact: true }).fill('stitchford-office-2026')
  await hers.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(hers).toHaveURL(/\/admin\/password/)
  await hers.waitForLoadState('networkidle')
  await main(hers).getByLabel('Password', { exact: true }).filter({ visible: true }).fill('stitchford-office-2026')
  await hers.getByRole('button', { name: /^Create/ }).click()
  await expect(hers.getByText('Your recovery codes')).toBeVisible()
  const code = (await main(hers).getByRole('listitem').first().innerText()).trim()
  await look(hers, 'recovery codes')

  // From another browser, with the password forgotten.
  const other = await (await browser.newContext({ locale: 'en-IN', timezoneId: 'Asia/Kolkata' })).newPage()
  await other.goto('/admin/sign-in')
  await other.getByRole('link', { name: 'Forgotten password' }).click()
  await expect(other.getByRole('heading', { level: 1, name: 'Forgotten password' })).toBeVisible()
  // A reload: the sign-in page's own fields stay in the document, hidden, after a visit.
  await other.reload()
  await other.waitForLoadState('networkidle')
  await look(other, 'Forgotten password')
  await other.getByLabel('Email address').fill(email)
  await other.getByLabel('Recovery code').fill('aaaa-bbbb-cccc')
  await other.getByLabel('New password', { exact: true }).fill('a-new-long-password-1')
  await other.getByRole('button', { name: 'Set password and sign in' }).click()
  await expect(other.getByText('Incorrect email address or recovery code.').first()).toBeVisible()
  await other.getByLabel('Recovery code').fill(code)
  await other.getByLabel('New password', { exact: true }).fill('a-new-long-password-1')
  await other.getByRole('button', { name: 'Set password and sign in' }).click()
  await expect(other).toHaveURL(/\/admin$/)
  await hers.goto('/admin/orders')
  await expect(hers).toHaveURL(/\/admin\/sign-in/)
  await hers.context().close()

  // The other owner corrects her name and signs her device out.
  await openOffice(page, `/admin/staff/${kavya!.id}`)
  await look(page, 'a staff member')
  const edit = await dialog(page, 'Edit details', 'Edit staff member')
  await edit.getByLabel('Full name').fill(`${name} Rao`)
  await confirm(edit, 'Save changes')
  await expect(page.getByRole('heading', { level: 1, name: `${name} Rao` })).toBeVisible()
  await confirm(await dialog(page, /^Sign out of/, /^Sign out of/), 'Sign out')
  await other.goto('/admin/orders')
  await expect(other).toHaveURL(/\/admin\/sign-in/)
  await other.context().close()

  await page.goto('/admin/history')
  await main(page).getByLabel('Section').selectOption({ label: 'Staff and signing in' })
  await main(page).getByRole('button', { name: 'Apply filters' }).click()
  await expect(page).toHaveURL(/section=staff/)
  await expect(main(page).getByRole('heading', { level: 2, name: 'Today' })).toBeVisible()
  await expect(main(page).getByRole('link', { name: `${name} Rao` }).first()).toHaveAttribute('href', `/admin/staff/${kavya!.id}`)
  await look(page, 'History')
  expect(await saved(page, 'Download filtered history as a spreadsheet')).toContain(`${name} Rao`)
  await db`update staff set active = false where id = ${kavya!.id}`
})

test('the details of a new staff member stay when their dialog is closed by Esc, and go with Cancel', async ({ page }) => {
  await openOffice(page, '/admin/staff')
  const open = await dialog(page, 'Add staff member', 'Add staff member')
  await open.getByLabel('Full name').fill('Rohan Shah')
  await open.getByLabel('Email address').fill('rohan.shah@stitchford.com')
  await page.keyboard.press('Escape')
  await expect(open).toBeHidden()
  await dialog(page, 'Add staff member', 'Add staff member')
  await expect(open.getByLabel('Full name')).toHaveValue('Rohan Shah')
  await expect(open.getByLabel('Email address')).toHaveValue('rohan.shah@stitchford.com')
  await open.getByRole('button', { name: 'Cancel' }).click()
  await expect(open).toBeHidden()
  await dialog(page, 'Add staff member', 'Add staff member')
  await expect(open.getByLabel('Full name')).toHaveValue('')
  expect(await db`select id from staff where email = 'rohan.shah@stitchford.com'`).toHaveLength(0)
})

test('office notices: an address told of a return, and only of what it asked for', async ({ page }, info) => {
  const email = `returns.${info.project.name}.${Date.now()}@stitchford.com`
  await openOffice(page, '/admin/settings/notices')
  await look(page, 'Office notices')
  const add = await dialog(page, 'Add an address', 'Add an address')
  await add.getByLabel('Email address').fill(email)
  for (const notice of ['New order', 'Return booked', 'Refund due', 'Size sold out']) await add.getByText(notice, { exact: true }).click()
  await add.getByRole('button', { name: 'Add address', exact: true }).click()
  await expect(add.getByText('Choose at least one notice.')).toBeVisible()
  await add.getByText('Return booked', { exact: true }).click()
  await confirm(add, 'Add address')
  await expect(main(page).getByText(email).filter({ visible: true }).first()).toBeVisible()

  const guest = await newCustomer({ guest: true })
  const order = await deliveredOrder(guest, [OXFORD])
  await page.goto(`/admin/orders/${order.number}/return`)
  await page.waitForLoadState('networkidle')
  await main(page).getByRole('checkbox').first().press('Space')
  await main(page).getByLabel('Reason', { exact: true }).first().selectOption({ label: 'Too big' })
  await main(page).getByRole('button', { name: 'Book return' }).click()
  await expect(page.getByRole('heading', { level: 1, name: /^Return RT-/ })).toBeVisible()
  const notice = await latestMessage(email, 'office-return')
  expect(notice.body).toContain(`from order ${order.number}`)
  expect(notice.body).not.toContain(guest.email)

  await page.goto('/admin/settings/notices')
  const remove = await dialog(page, `Remove ${email}`, `Remove ${email}?`)
  await confirm(remove, 'Remove address')
  await expect(main(page).getByText(email)).toHaveCount(0)
  expect(await db`select 1 from outbox where recipient = ${email}`).toHaveLength(1)
})

test('a complaint: recorded with a reference number, on the overview, and answered', async ({ page }, info) => {
  const email = `rohan.${info.project.name}.${Date.now()}@example.in`
  await openOffice(page, '/admin/complaints', 'manager')
  await look(page, 'Complaints')
  const record = await dialog(page, 'Record a complaint', 'Record a complaint')
  await record.getByRole('button', { name: 'Record complaint' }).click()
  await expect(record.getByText('Choose how the complaint was received.')).toBeVisible()
  await record.getByLabel('How it was received').selectOption({ label: 'Email' })
  await record.getByLabel('Complaint', { exact: true }).fill('The shirt I received has a torn cuff.')
  await record.getByLabel('Customer’s name').fill('Rohan Das')
  await record.getByLabel('Email address').fill(email)
  await record.getByRole('button', { name: 'Record complaint' }).click()
  const heading = page.getByRole('heading', { level: 1, name: /^Complaint GR-/ })
  await expect(heading).toBeVisible()
  const number = (await heading.innerText()).replace('Complaint ', '')
  const told = await latestMessage(email, 'complaint-acknowledged')
  expect(told.body).toContain(number)
  expect(told.body).toContain('The shirt I received has a torn cuff.')
  await look(page, 'a complaint')

  await page.goto('/admin')
  await expect(main(page).getByRole('heading', { name: 'Complaints to answer' })).toBeVisible()
  await page.goto(`/admin/complaints/${number}`)
  const answer = await dialog(page, 'Answer the complaint', `Answer complaint ${number}`)
  await answer.getByLabel('Answer', { exact: true }).fill('We have refunded the shirt in full.')
  await confirm(answer, 'Send answer')
  await expect(toast(page, 'Answer sent to the customer.').last()).toBeVisible()
  await expect(main(page).locator('header').first()).toContainText('Answered')
  expect((await latestMessage(email, 'complaint-answered')).body).toContain('We have refunded the shirt in full.')
})

test('the sample orders and customers can be cleared by an owner, who is asked first', async ({ page }) => {
  await openOffice(page, '/admin/settings/store')
  const clear = await dialog(page, 'Clear sample data', 'Clear the sample orders and customers?')
  await expect(clear).toContainText('2 customers')
  // Every other journey reads them: tests/integration/office-data.test.ts clears them.
  await clear.getByRole('button', { name: 'Cancel' }).click()
  await expect(clear).toBeHidden()
})
