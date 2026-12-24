import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Browser, type Page } from './base'
import { db } from './db'
import { expectProfessionalCopy, forgetSignInCodeLimits, latestCode } from './helpers'

/*
 * Customer reviews (STITCHFORD.md §7) at 1440 px (desktop project) and 390 px (phone project): a
 * customer reviews a shirt from their delivered order; a manager reads and publishes it, and the
 * product page and its cards show it at once; the customer changes it, which takes it off the shop
 * until it is read again; it is not published, for a reason they are told; and they remove it.
 * Each project has a customer and a shirt of its own, as the two share a database.
 */

const PASSWORD = 'stitchford-office-2026'

const JOURNEYS = {
  desktop: { mobile: '+919900480001', typed: '99004 80001', order: 'SF-9801', slug: 'the-linen-shirt', shirt: 'The Linen Shirt', collection: '/men/linen-shirts' },
  phone: { mobile: '+919900480002', typed: '99004 80002', order: 'SF-9802', slug: 'the-denim-shirt', shirt: 'The Denim Shirt', collection: '/men/denim-shirts' },
} as const
type Journey = (typeof JOURNEYS)[keyof typeof JOURNEYS]

// One long journey: a step that cannot be done says so at once, not when the whole time is up.
test.use({ actionTimeout: 20_000 })

test.beforeEach(async () => {
  await forgetSignInCodeLimits()
  await db`delete from rate_limit_hits where bucket like 'review:%' or bucket like 'staff-%'`
})

const main = (page: Page) => page.getByRole('main')

async function check(page: Page) {
  await expectProfessionalCopy(page)
  const plain = await page.addStyleTag({ content: '*, *::before, *::after { background-image: none !important; }' })
  await expect(page).not.toHaveTitle('')
  const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).analyze()
  await plain.evaluate((element) => (element as Element).remove())
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
}

/** A customer with one delivered shirt, copied from a sample order; returns the line's id. */
async function buyer(mobile: string, name: string, number: string, slug: string): Promise<{ user: string; line: number; product: number }> {
  await db`delete from orders where number = ${number}`
  await db`delete from users where mobile = ${mobile}`
  const [user] = await db<{ id: string }[]>`insert into users (mobile, name) values (${mobile}, ${name}) returning id`
  const [sample] = await db`select * from orders where number = 'SF-0322'`
  const { id: from, ...order } = sample!
  // An invoice number belongs to one order.
  for (const field of ['invoice_number', 'invoiced_at', 'invoice_details']) delete order[field]
  const [placed] = await db<{ id: string }[]>`
    insert into orders ${db({ ...order, number, user_id: user!.id, shipping_address: db.json({ ...order.shipping_address, fullName: name, city: 'Bengaluru' }), billing_address: order.billing_address ? db.json(order.billing_address) : null, seller: order.seller ? db.json(order.seller) : null })} returning id`
  const [product] = await db<{ id: number; name: string }[]>`select id, name from products where slug = ${slug}`
  const [like] = await db`select * from order_lines where order_id = ${from} order by id limit 1`
  const line = { ...like! }
  delete line.id
  const [bought] = await db<{ id: number }[]>`
    insert into order_lines ${db({ ...line, order_id: placed!.id, product_id: product!.id, product_slug: slug, name: product!.name })} returning id`
  return { user: user!.id, line: bought!.id, product: product!.id }
}

/** Six more customers whose reviews were published last month: the page opens with the newest five of seven. */
async function earlierReviews(journey: Journey, project: string) {
  const [manager] = await db<{ id: string }[]>`select id from staff where role = 'manager' limit 1`
  const words = [
    [5, 'Exactly as described', 'The colour and the fabric are just as they look in the photographs.', 'true'],
    [4, null, 'Comfortable from the first day. It creases a little, as I expected.', 'true'],
    [5, 'My third one', 'I have bought this shirt in three colours. They wash well and keep their shape.', 'true'],
    [2, 'Shorter than I expected', 'The shirt is well made, but the sleeves are short for me. I exchanged it for a larger size.', 'small'],
    [4, null, 'Neat stitching and good buttons. Delivery was a day early.', 'true'],
    [5, 'Suits our weather', 'Light enough for the summer in Chennai and smart enough for the office.', 'true'],
  ] as const
  for (const [index, [rating, title, body, fit]] of words.entries()) {
    const { user, line, product } = await buyer(`+9199004${project === 'phone' ? 7 : 6}000${index}`, 'Rohan Das', `SF-97${project === 'phone' ? 2 : 1}${index}`, journey.slug)
    const at = new Date(Date.now() - (40 - index) * 86_400_000)
    await db`
      insert into reviews (product_id, user_id, order_line_id, rating, title, body, fit, name, city, size_label, colour_name, status, written_at, decided_at, decided_by)
      values (${product}, ${user}, ${line}, ${rating}, ${title}, ${body}, ${fit}, 'Rohan D.', 'Chennai', 'Size M (40)', 'White', 'published', ${at}, ${at}, ${manager!.id})`
  }
}

async function signIn(page: Page, journey: Journey, next: string) {
  await db`delete from otp_challenges where mobile = ${journey.mobile}`
  await page.goto(`/sign-in?next=${encodeURIComponent(next)}`)
  await main(page).getByLabel('Mobile number').fill(journey.typed)
  await main(page).getByRole('button', { name: 'Send code' }).click()
  const code = main(page).getByLabel('6-digit code')
  await expect(code).toBeVisible()
  await code.fill(await latestCode(journey.mobile))
  await main(page).getByRole('button', { name: 'Verify and sign in' }).click()
  await page.waitForURL((url) => url.pathname === next)
}

async function office(browser: Browser, page: Page, email: string): Promise<Page> {
  const context = await browser.newContext({ viewport: page.viewportSize() ?? undefined, locale: 'en-IN', timezoneId: 'Asia/Kolkata' })
  const own = await context.newPage()
  await own.goto('/admin/sign-in')
  await own.getByLabel('Email address').fill(email)
  await own.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await own.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(own).not.toHaveURL(/\/admin\/sign-in/)
  return own
}

/** Opens the customer's review in the office from the list. */
async function openReview(staff: Page, journey: Journey) {
  await staff.goto(`/admin/reviews?q=${journey.order}`)
  await main(staff).getByRole('link', { name: new RegExp(`^${journey.shirt} .*by Meera I\\.$`) }).click()
  await expect(staff.getByRole('heading', { level: 1, name: journey.shirt })).toBeVisible()
}

test('a review from the order to the product page, changed, declined and removed', async ({ page, browser }, info) => {
  test.setTimeout(240_000)
  const journey = JOURNEYS[info.project.name === 'phone' ? 'phone' : 'desktop']
  const { line } = await buyer(journey.mobile, 'Meera Iyer', journey.order, journey.slug)
  await earlierReviews(journey, info.project.name)
  const orderPage = `/account/orders/${journey.order}`

  // From the order: one shirt, not reviewed yet.
  await signIn(page, journey, orderPage)
  const section = main(page).getByRole('region', { name: 'Reviews' })
  await section.getByRole('link', { name: /^Write a review/ }).click()
  await page.waitForURL(`**${orderPage}/review/${line}`)
  await expect(page.getByRole('heading', { level: 1, name: 'Write a review' })).toBeVisible()
  await expect(main(page).getByText('Your review will be published under the name “Meera I., Bengaluru”')).toBeVisible()
  await check(page)

  // Sent empty: each field says what it needs, and the first is where the customer is taken.
  await main(page).getByRole('button', { name: 'Submit review' }).click()
  await expect(main(page).getByRole('alert').filter({ hasText: 'Please choose a rating.' })).toBeVisible()
  await expect(main(page).getByText('Please write at least 20 characters.')).toBeVisible()
  await expect(main(page).getByRole('radio', { name: '1 out of 5, Very poor' })).toBeFocused()
  await check(page)
  await main(page).getByText('4 out of 5, Good').locator('..').click()
  await expect(main(page).getByRole('radio', { name: '4 out of 5, Good' })).toBeChecked()
  await main(page).getByLabel('Title').fill('Light and well made')
  await main(page).getByLabel('Your review').fill('It breathes well, dries quickly and the seams are neat.')
  await main(page).getByText('True to size', { exact: true }).click()
  await expect(main(page).getByRole('radio', { name: 'True to size' })).toBeChecked()
  await main(page).getByRole('button', { name: 'Submit review' }).click()
  await expect(main(page).getByRole('heading', { name: 'Your review has been received' })).toBeFocused()
  // The page around the thanks is no longer headed as a form to fill in.
  await expect(page.getByRole('heading', { level: 1, name: 'Your review', exact: true })).toBeVisible()
  await check(page)
  await main(page).getByRole('link', { name: 'Return to your order' }).click()
  await expect(section.getByText('Your review is being checked.')).toBeVisible()

  // The shop does not show it, and an assistant cannot publish it.
  const shop = await page.context().newPage()
  await shop.goto(`/products/${journey.slug}`)
  await expect(main(shop).getByText('Light and well made')).toHaveCount(0)
  const assistant = await office(browser, page, 'neha@stitchford.com')
  await openReview(assistant, journey)
  await expect(main(assistant).getByText('Only managers and owners can publish it.')).toBeVisible()
  await expect(main(assistant).getByRole('button', { name: /publish/i })).toHaveCount(0)
  await assistant.context().close()

  // A manager finds it, reads it and publishes it.
  const manager = await office(browser, page, 'arjun@stitchford.com')
  await manager.goto('/admin/reviews')
  await expect(manager.getByRole('heading', { level: 1, name: 'Reviews' })).toBeVisible()
  await check(manager)
  await openReview(manager, journey)
  await expect(main(manager).getByText('This review is waiting to be checked. Customers cannot see it yet.')).toBeVisible()
  await expect(main(manager).getByRole('region', { name: 'Review' })).toContainText('It breathes well, dries quickly and the seams are neat.')
  await check(manager)
  await main(manager).getByRole('button', { name: 'Publish review' }).click()
  await expect(main(manager).getByText('This review is on the product’s page and counts towards its rating.')).toBeVisible()

  // The product page: seven reviews, 29 stars between them.
  await shop.reload()
  const rated = main(shop).getByRole('link', { name: 'Rated 4.1 out of 5 from 7 reviews', exact: true })
  await expect(rated).toBeVisible()
  await rated.click()
  const reviews = main(shop).getByRole('region', { name: 'Customer reviews' })
  await expect(reviews).toBeInViewport()
  await expect(reviews.getByText('Most customers say it is true to size.')).toBeVisible()
  await expect(reviews.getByRole('article')).toHaveCount(5)
  await expect(reviews.getByRole('article').first()).toContainText('Light and well made')
  await expect(reviews.getByRole('article').first()).toContainText('Meera I.')
  await expect(reviews.getByRole('article').first()).toContainText('Verified buyer')
  await expect(shop.getByText('Iyer')).toHaveCount(0)
  await check(shop)
  await reviews.getByRole('button', { name: 'Show more reviews' }).click()
  await expect(reviews.getByRole('article')).toHaveCount(7)
  await expect(reviews.getByRole('article').nth(5)).toBeFocused()
  await expect(reviews.getByRole('button', { name: 'Show more reviews' })).toHaveCount(0)
  const data = (await shop.locator('script[type="application/ld+json"]').allTextContents()).map((text) => JSON.parse(text)).find((node) => node['@type'] === 'Product')
  expect(data.aggregateRating).toMatchObject({ ratingValue: '4.1', reviewCount: 7 })
  expect(data.review).toHaveLength(5)
  expect(data.review[0]).toMatchObject({ author: { name: 'Meera I.' }, reviewRating: { ratingValue: '4' } })
  // Its card in the collection.
  await shop.goto(journey.collection)
  await expect(main(shop).getByRole('link', { name: new RegExp(`${journey.shirt} .*Rated 4\\.1 out of 5 from 7 reviews`) })).toBeVisible()
  await check(shop)

  // Changed: it leaves the shop until staff have read it again.
  await section.getByRole('link', { name: /^Edit your review/ }).click()
  await expect(main(page).getByText('Your review is published. If you change it, we will check it again before publishing it.')).toBeVisible()
  await main(page).getByLabel('Your review').fill('Please call me on 98200 41873 to ask how it fits.')
  await main(page).getByRole('button', { name: 'Submit review' }).click()
  await expect(main(page).getByRole('heading', { name: 'Your review has been received' })).toBeVisible()
  await shop.goto(`/products/${journey.slug}`)
  await expect(main(shop).getByRole('link', { name: 'Rated 4.2 out of 5 from 6 reviews', exact: true })).toBeVisible()
  await expect(main(shop).getByText('Light and well made')).toHaveCount(0)

  // Not published, for a reason that is not the rating.
  await openReview(manager, journey)
  await main(manager).getByRole('button', { name: 'Do not publish' }).click()
  const dialog = manager.getByRole('dialog', { name: 'Do not publish this review?' })
  await dialog.getByRole('button', { name: 'Do not publish' }).click()
  await expect(dialog.getByText('Choose a reason.')).toBeVisible()
  await dialog.getByLabel('Reason').selectOption({ label: 'Contains personal information' })
  await check(manager)
  await dialog.getByRole('button', { name: 'Do not publish' }).click()
  await expect(main(manager).getByText('This review is not published. Reason: contains personal information. The customer can see this in their account.')).toBeVisible()
  await manager.context().close()

  // The customer is told why, and removes it.
  await page.goto(`${orderPage}/review/${line}`)
  await expect(main(page).getByText('It contains personal information, such as a telephone number or an address. You can change it and submit it again.')).toBeVisible()
  await check(page)
  // The words cannot be brought back, so the customer is asked first.
  const remove = main(page).getByRole('button', { name: 'Remove review' })
  const question = main(page).getByRole('group', { name: 'Remove this review?' })
  await remove.click()
  await expect(question.getByRole('button', { name: 'Remove' })).toBeFocused()
  await check(page)
  await question.getByRole('button', { name: 'Cancel' }).click()
  await expect(remove).toBeFocused()
  await expect(main(page).getByLabel('Your review')).not.toHaveValue('')
  await remove.click()
  await question.getByRole('button', { name: 'Remove' }).click()
  await expect(main(page).getByRole('heading', { name: 'Your review has been removed' })).toBeFocused()
  await page.goto(orderPage)
  await expect(section.getByRole('link', { name: /^Write a review/ })).toBeVisible()
})
