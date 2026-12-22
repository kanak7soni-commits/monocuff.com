import { expect, test, type Page } from '@playwright/test'
import postgres from 'postgres'
import { closeDb, forgetSignInCodeLimits, latestCode } from './helpers'

/*
 * The router keeps the pages visited last, hidden, and shows them again as they were left. These
 * journeys move by the shop's own links (never a full load) and come back: a form that has been sent
 * is ready for the next thing, a list follows what was changed elsewhere, and nothing of a customer
 * is left after they sign out.
 */

const db = postgres(process.env.TEST_DATABASE_URL ?? 'postgres://tenter:tenter@127.0.0.1:5432/tenter_test', { max: 1 })
const PEOPLE = {
  desktop: { mobile: '+919900490001', typed: '99004 90001', order: 'SF-9811' },
  phone: { mobile: '+919900490002', typed: '99004 90002', order: 'SF-9812' },
} as const

test.use({ actionTimeout: 20_000 })
test.beforeEach(async () => {
  await forgetSignInCodeLimits()
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
})
test.afterAll(async () => {
  await db.end()
  await closeDb()
})

const main = (page: Page) => page.getByRole('main')
/** Words a person can see: the pages kept behind this one may say the same (the order page tells of the pickup too). */
const seen = (page: Page, words: string) => main(page).getByText(words).filter({ visible: true })

/** Moves within the shop, as a link does. */
async function follow(page: Page, path: string) {
  await page.evaluate((to) => (window as unknown as { next: { router: { push: (to: string) => void } } }).next.router.push(to), path)
  await page.waitForURL((url) => url.pathname === path)
}

/** Signs in a customer of their own, with an order of two shirts delivered two days ago. */
async function customer(page: Page, person: (typeof PEOPLE)[keyof typeof PEOPLE]) {
  await db`delete from orders where number = ${person.order}`
  await db`delete from users where mobile = ${person.mobile}`
  await db`delete from otp_challenges where mobile = ${person.mobile}`
  const [user] = await db<{ id: string }[]>`insert into users (mobile, name) values (${person.mobile}, 'Meera Iyer') returning id`
  const [sample] = await db`select * from orders where number = 'SF-0322'`
  const order = { ...sample! }
  delete order.id
  // An invoice number belongs to one order.
  for (const field of ['invoice_number', 'invoiced_at', 'invoice_details']) delete order[field]
  const [placed] = await db<{ id: string }[]>`
    insert into orders ${db({ ...order, number: person.order, user_id: user!.id, shipping_address: db.json(order.shipping_address), billing_address: order.billing_address ? db.json(order.billing_address) : null, seller: order.seller ? db.json(order.seller) : null })} returning id`
  for (const slug of ['the-linen-shirt', 'the-denim-shirt']) {
    const [bought] = await db`
      select v.id as variant_id, p.id as product_id, p.name, p.fabric_line, c.name as colour_name from products p
      join variants v on v.product_id = p.id join product_colours c on c.id = v.colour_id where p.slug = ${slug} and v.size = 'M' order by v.id limit 1`
    await db`insert into order_lines ${db({ order_id: placed!.id, product_slug: slug, size: 'M', size_label: 'Size M (40)', image_src: '/images/products/the-oxford-shirt/white-front.jpg', image_alt: 'The shirt, laid flat', unit_price: 119900, quantity: 1, gst_rate: 5, taxable: 114190, tax: 5710, hsn: '62052000', ...bought! })}`
  }
  const days = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()
  const events = [
    { at: days(4), label: 'Dispatched with Delhivery' },
    { at: days(2), label: 'Delivered', location: 'Indiranagar, Bengaluru' },
  ]
  await db`insert into shipments (order_id, carrier, awb, events) values (${placed!.id}, 'Delhivery', ${`14932207${person.mobile.slice(-6)}`}, ${db.json(events)})`
  await page.goto('/sign-in?next=/account')
  await main(page).getByLabel('Mobile number').fill(person.typed)
  await main(page).getByRole('button', { name: 'Send code' }).click()
  await main(page).getByLabel('6-digit code').fill(await latestCode(person.mobile))
  await main(page).getByRole('button', { name: 'Verify and sign in' }).click()
  await page.waitForURL((url) => url.pathname === '/account')
  return { user: user!.id }
}

test('the account: a second return, an address added elsewhere, a saved message gone, and nothing left after signing out', async ({ page }, info) => {
  test.setTimeout(150_000)
  const person = PEOPLE[info.project.name === 'phone' ? 'phone' : 'desktop']
  const { user } = await customer(page, person)

  // One shirt goes back; on the next visit the other can.
  await follow(page, `/account/orders/${person.order}/return`)
  await main(page).getByRole('checkbox', { name: 'The Linen Shirt' }).check({ force: true })
  await main(page).getByRole('combobox', { name: 'Reason for return' }).selectOption('Too big')
  await main(page).getByRole('button', { name: 'Request pickup' }).click()
  await expect(main(page).getByRole('status').filter({ hasText: 'Your pickup is booked' })).toBeVisible()
  await main(page).getByRole('link', { name: 'Track your return' }).first().click()
  await page.waitForURL((url) => url.pathname === `/account/orders/${person.order}`)
  await follow(page, `/account/orders/${person.order}/return`)
  await expect(main(page).getByRole('checkbox', { name: 'The Denim Shirt' })).toBeChecked()
  await expect(main(page).getByRole('checkbox', { name: 'The Linen Shirt' })).toBeDisabled()
  await expect(seen(page, 'Your pickup is booked')).toHaveCount(0)
  await main(page).getByRole('combobox', { name: 'Reason for return' }).selectOption('Too small')
  await main(page).getByRole('button', { name: 'Request pickup' }).click()
  await expect(main(page).getByRole('status').filter({ hasText: 'Your pickup is booked' })).toBeVisible()

  // The address book follows an address saved somewhere else since.
  await follow(page, '/account/addresses')
  await expect(main(page).getByRole('heading', { name: 'Saved addresses' })).toBeVisible()
  await follow(page, '/account')
  await db`insert into addresses (user_id, full_name, mobile, line1, line2, city, state_code, pin, is_default) values (${user}, 'Meera Iyer', ${person.mobile}, '14 Residency Road', '', 'Bengaluru', '29', '560025', true)`
  await follow(page, '/account/addresses')
  await expect(main(page).getByText('14 Residency Road')).toBeVisible()

  // "Saved" is said once.
  await follow(page, '/account/details')
  await main(page).getByLabel('Full name').fill('Meera R Iyer')
  await main(page).getByRole('button', { name: 'Save changes' }).click()
  await expect(main(page).getByText('Your details have been saved.')).toBeVisible()
  await follow(page, '/account')
  await follow(page, '/account/details')
  await expect(main(page).getByLabel('Full name')).toHaveValue('Meera R Iyer')
  await expect(seen(page, 'Your details have been saved.')).toHaveCount(0)

  // Signing out loads the shop anew: nothing typed or shown before is in the document.
  await page.evaluate(() => Object.assign(window, { before: true }))
  await follow(page, '/account')
  await main(page).getByRole('button', { name: 'Sign out' }).filter({ visible: true }).first().click()
  await page.waitForURL((url) => url.pathname === '/')
  await expect(async () => expect(await page.evaluate(() => 'before' in window)).toBe(false)).toPass({ timeout: 15_000 })
  await expect(page.getByText('Meera')).toHaveCount(0)
})

test('the wishlist shows an item saved again after it was removed, and Track an order starts afresh', async ({ page }) => {
  await page.goto('/products/the-pinstripe-shirt')
  const heart = main(page).getByRole('button', { name: /wishlist/i }).first()
  await expect(async () => {
    if ((await heart.getAttribute('aria-pressed')) !== 'true') await heart.click()
    await expect(heart).toHaveAttribute('aria-pressed', 'true', { timeout: 3000 })
  }).toPass({ timeout: 30_000 })
  await follow(page, '/wishlist')
  await expect(main(page).getByRole('link', { name: /The Pinstripe Shirt/ }).first()).toBeVisible()
  await main(page).getByRole('button', { name: /^Remove .*Pinstripe Shirt/ }).first().click()
  await expect(main(page).getByText('The Pinstripe Shirt has been removed from your wishlist.')).toBeVisible()
  await follow(page, '/products/the-pinstripe-shirt')
  await expect(heart).toHaveAttribute('aria-pressed', 'false')
  await heart.click()
  await expect(heart).toHaveAttribute('aria-pressed', 'true')
  await follow(page, '/wishlist')
  await expect(main(page).getByRole('link', { name: /The Pinstripe Shirt/ }).first()).toBeVisible()
  await expect(seen(page, 'has been removed from your wishlist.')).toHaveCount(0)

  await follow(page, '/track')
  await main(page).getByRole('textbox', { name: 'Order number' }).fill('SF-0322')
  await main(page).getByRole('textbox', { name: 'Mobile number' }).fill('98200 41873')
  await main(page).getByRole('button', { name: /^Track/ }).click()
  await expect(main(page).getByRole('button', { name: 'Track another order' })).toBeVisible()
  await follow(page, '/wishlist')
  await follow(page, '/track')
  await expect(main(page).getByRole('textbox', { name: 'Order number' })).toHaveValue('')
})

test('the office opens an empty form after something was added', async ({ page }, info) => {
  const name = `Kurta shirts ${info.project.name}`
  await db`delete from categories where name = ${name}`
  await page.goto('/admin/sign-in?next=/admin/categories/new')
  await page.getByLabel('Email address').fill('priya@stitchford.com')
  await page.getByLabel('Password', { exact: true }).fill('stitchford-office-2026')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.waitForURL((url) => url.pathname === '/admin/categories/new')
  const field = main(page).getByLabel('Name', { exact: true }).filter({ visible: true })

  // Left half-way, what was typed is still there.
  await field.fill('Half a name')
  await follow(page, '/admin/categories')
  await follow(page, '/admin/categories/new')
  await expect(field).toHaveValue('Half a name')

  await field.fill(name)
  await main(page).getByRole('checkbox', { name: 'Show in the shop' }).uncheck({ force: true })
  await main(page).getByRole('checkbox', { name: 'Add to the menu' }).uncheck({ force: true })
  await main(page).getByRole('button', { name: 'Add category' }).click()
  await page.waitForURL((url) => /\/admin\/categories\/\d+$/.test(url.pathname))
  await follow(page, '/admin/categories')
  await follow(page, '/admin/categories/new')
  await expect(field).toHaveValue('')
  await db`delete from categories where name = ${name}`
})
