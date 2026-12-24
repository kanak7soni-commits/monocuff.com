import { readFileSync } from 'node:fs'
import { expect, test, tick } from './base'
import { deliveredOrder, dialog, look, newCustomer, signInCustomer } from './customers'
import { interactive } from './helpers'
import { db, main, openOffice } from './office'

/*
 * One wrong letter makes an email address somebody else's. What is held for an address a customer has only typed is
 * never taken for theirs: not in the copy of their data, not when it is erased, not on their account; and staff who
 * know that it is the customer's can say so. At 1440 px and 390 px.
 */

const OXFORD = { slug: 'the-oxford-shirt', colour: 'White', size: 'L' }
const RASH = 'The shirt from your stall gave me a rash, and my doctor has written about it.'
const BUTTON = 'One button of the shirt was loose.'

/** A complaint as staff record it. */
async function complaint(who: { name: string; email: string }, words: string, order: string | null = null): Promise<string> {
  const [row] = await db<{ number: string }[]>`
    insert into complaints (number, name, email, order_id, channel, words, received_at, acknowledged_at, answered_at, answer, created_by)
    select ${`GR-9${String(Date.now()).slice(-6)}${Math.floor(Math.random() * 10)}`}, ${who.name}, ${who.email}, ${order}, 'email', ${words}, now() - interval '2 days', now() - interval '1 day', now(), 'Refunded in full.', id
    from staff where email = 'arjun@stitchford.com' returning number`
  return row!.number
}

/** The answer to a complaint, sent to an address. */
async function answered(email: string, number: string) {
  await db`insert into outbox (channel, recipient, template, subject, body, sent_at)
    values ('email', ${email}, 'complaint-answered', ${`Your complaint ${number}`}, ${`We have looked into your complaint ${number}.`}, now())`
}

test('a copy of a customer’s data leaves out another person’s complaint, and erasing it leaves it in place', async ({ page }) => {
  const asha = await newCustomer()
  const order = await deliveredOrder(asha, [OXFORD])
  const own = await complaint(asha, BUTTON, order.id)
  // Somebody else has that address: a complaint of theirs, without an order.
  const other = await complaint({ name: 'Leela Menon', email: asha.email }, RASH)

  await openOffice(page, `/admin/customers/${asha.id}`, 'manager')
  await expect(main(page).getByText(`Anything else held for ${asha.email} is left out.`)).toBeVisible()
  await look(page, 'a customer whose email address has not been confirmed')
  const saved = async (link: string) => {
    const [download] = await Promise.all([page.waitForEvent('download'), main(page).getByRole('link', { name: link }).click()])
    return readFileSync((await download.path())!, 'utf8')
  }
  const file = await saved('Download their data')
  for (const theirs of [own, BUTTON, order.number]) expect(file).toContain(theirs)
  for (const hers of [other, RASH]) expect(file).not.toContain(hers)
  expect(file).toContain(`Anything else held for ${asha.email}, as this address has not been confirmed as yours.`)
  const whole = await saved(`Download with everything held for ${asha.email}`)
  for (const all of [own, BUTTON, other, RASH]) expect(whole).toContain(all)

  // The tick says what it does, and whose the address may be. Left out, the other person's messages stay.
  await answered(asha.email, other)
  const messages = async (email: string) => (await db`select 1 from outbox where recipient = ${email} and template = 'complaint-answered'`).length
  const erase = await dialog(page, 'Close account and erase data', 'Close account and erase data?')
  await expect(erase.getByRole('checkbox', { name: `Also erase everything else held for ${asha.email}` })).not.toBeChecked()
  await expect(erase.getByText(`${asha.email} has not been confirmed with a code, and may belong to another person.`)).toBeVisible()
  await erase.getByRole('button', { name: 'Close account and erase data' }).click()
  await expect(page).toHaveURL(/\/admin\/customers\?erased=1/)
  expect(await db`select 1 from users where id = ${asha.id}`).toHaveLength(0)
  expect(await messages(asha.email)).toBe(1)

  // Another customer, who has shown staff that the address is their own.
  const ravi = await newCustomer()
  await answered(ravi.email, other)
  await openOffice(page, `/admin/customers/${ravi.id}`, 'manager')
  const all = await dialog(page, 'Close account and erase data', 'Close account and erase data?')
  await tick(all.getByRole('checkbox', { name: `Also erase everything else held for ${ravi.email}` }))
  await all.getByRole('button', { name: 'Close account and erase data' }).click()
  await expect(page).toHaveURL(/\/admin\/customers\?erased=1/)
  expect(await messages(ravi.email)).toBe(0)
  await db`delete from complaints where number in (${own}, ${other})`
})

test('a newsletter somebody joined with an address is not the account’s that only typed it, until its customer joins too', async ({ page, browser }) => {
  const asha = await newCustomer()
  // Somebody types her address at the foot of a page.
  await page.goto('/about')
  const footer = page.getByRole('contentinfo')
  await footer.getByRole('textbox', { name: /Email/ }).fill(asha.email)
  await footer.getByRole('button', { name: /^(Join|Subscribe|Sign up)/ }).click()
  await expect.poll(async () => (await db`select 1 from newsletter_subscribers where email = ${asha.email}`).length).toBe(1)

  const theirs = await signInCustomer(browser, asha, '/account/details')
  const choice = main(theirs).getByRole('switch', { name: /newsletter/i })
  await interactive(choice)
  await expect(choice).not.toBeChecked()
  await openOffice(page, `/admin/customers/${asha.id}`, 'manager')
  await expect(main(page).getByText('Not subscribed', { exact: true })).toBeVisible()

  await choice.click()
  await expect(main(theirs).getByRole('status').filter({ hasText: 'You are now subscribed to our newsletter.' })).toBeAttached()
  await expect(choice).toBeChecked()
  await theirs.context().close()
  await page.reload()
  await expect(main(page).getByText('Subscribed', { exact: true })).toBeVisible()
  await db`delete from newsletter_subscribers where email = ${asha.email}`
})

test('the office says that a period changed on the privacy page is changed in the shop too', async ({ page }) => {
  const [policy] = await db<{ id: number }[]>`select id from content_pages where section = 'legal' and slug = 'privacy'`
  await openOffice(page, `/admin/site/pages/${policy!.id}`, 'manager')
  await expect(main(page).getByText('If you change a period here, please ask a developer to change it in the shop as well.')).toBeVisible()
  // Every other page has only what its sections may hold.
  const [cookies] = await db<{ id: number }[]>`select id from content_pages where section = 'legal' and slug = 'cookies'`
  await openOffice(page, `/admin/site/pages/${cookies!.id}`, 'manager')
  await expect(main(page).getByText('Open a section to edit it.')).toBeVisible()
  await expect(main(page).getByText('ask a developer')).toHaveCount(0)
})
