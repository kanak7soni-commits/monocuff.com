import { expect, test, type Browser, type Page } from '@playwright/test'
import postgres from 'postgres'

/*
 * The store's settings in the browser, at 1440 px (desktop) and 390 px (phone): a value changed in
 * the office and followed by the shop at once. The cash-on-delivery limit at checkout; client
 * services' telephone in the footer, the contact page and the WhatsApp links; a link added to the
 * Women menu in the header and the phone menu (and the header's static placeholder); the express
 * fee on the product page and in checkout's order summary; and a manager who can read the settings
 * but not change them. Every test puts back what it changed by restoring the starting version
 * through the office, so the shop's cache follows; afterAll does it again for a test that stopped
 * half way.
 */

const db = postgres(process.env.TEST_DATABASE_URL ?? 'postgres://tenter:tenter@127.0.0.1:5432/tenter_test', { max: 1 })
const PASSWORD = 'monocuff-office-2026'
const EMAIL = { owner: 'priya@monocuff.com', manager: 'arjun@monocuff.com', assistant: 'neha@monocuff.com' } as const

/** The screens this spec changes, by document key. */
const SCREENS = {
  'settings.store': '/admin/settings/store',
  'settings.policies': '/admin/settings/policies',
  'settings.contact': '/admin/settings/contact',
  'settings.menus': '/admin/site/menus',
} as const

test.beforeEach(async () => {
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
})

test.afterAll(async ({ browser }) => {
  for (const [key, path] of Object.entries(SCREENS)) if (await changed(key)) await putBack(browser, path)
  await db.end()
})

/** Whether a document is no longer its starting version's words. */
async function changed(key: string): Promise<boolean> {
  const [row] = await db<{ same: boolean }[]>`
    select d.published = r.snapshot as same from site_documents d
    join content_revisions r on r.kind = 'document' and r.ref = d.key and r.version = 1
    where d.key = ${key}`
  return row ? !row.same : false
}

async function signIn(page: Page, who: keyof typeof EMAIL, path: string) {
  await page.goto(path)
  await expect(page).toHaveURL(/\/admin\/sign-in/)
  await page.getByLabel('Email address').fill(EMAIL[who])
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).not.toHaveURL(/\/admin\/sign-in/)
}

function toast(page: Page, text: string | RegExp) {
  return page.getByRole('region', { name: 'Notifications' }).getByText(text)
}

/** Saves the screen open in `page` and waits for the confirmation. */
async function save(page: Page, label: string) {
  await expect(page.getByText(/Changes not saved yet/)).toBeVisible()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(toast(page, `${label}: saved and on the shop now.`)).toBeVisible()
}

/** Restores the starting version of the screen open in `page`. */
async function restoreStarting(page: Page) {
  // The history lists the latest ten versions first: in a long run, after every spec's changes to
  // the same screen, the starting version may be among the older ones.
  const starting = page.getByRole('listitem').filter({ hasText: 'Starting content' })
  const showAll = page.getByRole('button', { name: /^Show all \d+ versions$/ })
  await expect(starting.or(showAll).first()).toBeVisible()
  if (!(await starting.count())) await showAll.click()
  await starting.getByRole('button', { name: 'Restore' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Restore version 1' }).click()
  await expect(toast(page, /version 1 restored/)).toBeVisible()
}

/** Puts a screen back to its starting version from a fresh browser (afterAll). */
async function putBack(browser: Browser, path: string) {
  const context = await browser.newContext()
  const page = await context.newPage()
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
  await signIn(page, 'owner', path)
  await restoreStarting(page)
  await context.close()
}

/** Opens a product page, chooses a size and adds it to the bag. */
async function addToBag(page: Page, slug: string, size: string) {
  await page.goto(`/products/${slug}`)
  const sizes = page.getByRole('group', { name: /^Size(: \S+)?$/ })
  await expect(async () => {
    await sizes.getByRole('button', { name: new RegExp(`^${size}( |$)`) }).click()
    await expect(page.getByRole('group', { name: `Size: ${size}` })).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 30_000 })
  await page.getByRole('main').getByRole('button', { name: 'Add to bag', exact: true }).first().click()
  await expect(page.getByRole('dialog', { name: 'Added to your bag' })).toBeVisible()
}

test('the cash-on-delivery limit: raised in Policies, and checkout offers it on a ₹68,500 coat', async ({ page, browser }) => {
  await signIn(page, 'owner', '/admin/settings/policies')
  await expect(page.getByRole('heading', { level: 1, name: 'Policies' })).toBeVisible()
  const cod = page.getByLabel('Largest order paid in cash on delivery')
  await expect(cod).toHaveValue('50,000')
  await cod.fill('70,000')
  await save(page, 'Policies')

  const shopper = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
  await addToBag(shopper, 'the-ink-coat', 'S')
  await shopper.goto('/checkout')
  await expect(shopper.getByRole('heading', { level: 1, name: 'Checkout' })).toBeVisible()
  await expect(shopper.getByRole('radio', { name: 'Cash on delivery' })).toBeEnabled()
  // The product page states the new limit too.
  await shopper.goto('/products/the-ink-coat')
  await expect(shopper.getByText('Cash on delivery is available on orders up to ₹70,000.')).toBeAttached()

  // Back to ₹50,000: checkout shows cash on delivery unavailable again, with the reason.
  await restoreStarting(page)
  await expect(cod).toHaveValue('50,000')
  await shopper.goto('/checkout')
  await expect(shopper.getByRole('radio', { name: 'Cash on delivery' })).toBeDisabled()
  await expect(shopper.getByRole('main').getByText('Not available on orders above ₹50,000', { exact: true })).toBeVisible()
  await shopper.close()
})

test('client services’ telephone: changed in Contact and legal, followed by the footer, the contact page and the WhatsApp links', async ({ page, browser }, testInfo) => {
  const isPhone = testInfo.project.name === 'phone'
  await signIn(page, 'owner', '/admin/settings/contact')
  const phone = page.getByLabel('Telephone', { exact: true }).first()
  await expect(phone).toHaveValue('+91 22 6900 0418')
  // The contact page states the number: it is listed under the field before saving.
  await page.getByText(/Pages that state this/).first().click()
  await expect(page.getByRole('link', { name: /Contact us/ }).first()).toBeVisible()
  await phone.fill('+91 22 4000 1234')
  await save(page, 'Contact and legal')

  const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
  await shop.goto('/women')
  const footer = shop.getByRole('contentinfo')
  if (isPhone) {
    await expect(footer.getByRole('link', { name: 'Call us' })).toHaveAttribute('href', 'tel:+912240001234')
    await expect(footer.getByText('Client advisors: +91 22 4000 1234,', { exact: false })).toBeVisible()
  } else {
    await expect(footer.getByRole('link', { name: '+91 22 4000 1234' })).toHaveAttribute('href', 'tel:+912240001234')
  }
  await expect(footer.locator('a[href="https://wa.me/912240001234"]').first()).toBeAttached()
  await expect(footer.getByText('+91 22 6900 0418')).toHaveCount(0)

  await shop.goto('/help/contact')
  const main = shop.getByRole('main')
  await expect(main.getByRole('link', { name: 'Call +91 22 4000 1234' })).toHaveAttribute('href', 'tel:+912240001234')
  await expect(main.getByRole('link', { name: 'Chat with a client advisor on WhatsApp' }).first()).toHaveAttribute('href', 'https://wa.me/912240001234')
  await expect(main.getByText('+91 22 6900 0418')).toHaveCount(0)

  await restoreStarting(page)
  await shop.goto('/help/contact')
  await expect(shop.getByRole('main').getByRole('link', { name: 'Call +91 22 6900 0418' })).toBeVisible()
  await shop.close()
})

test('a link added to the Women menu shows in the header and the phone menu at once', async ({ page, browser }, testInfo) => {
  const isPhone = testInfo.project.name === 'phone'
  // Managers change the menus.
  await signIn(page, 'manager', '/admin/site/menus')
  await expect(page.getByRole('heading', { level: 1, name: 'Menus and footer' })).toBeVisible()
  const women = page.getByRole('group', { name: 'Women menu' })
  await women.getByRole('button', { name: 'Add a link' }).click()
  const added = women.getByRole('group', { name: 'Link 11' })
  await added.getByLabel('Words').fill('Gift cards')
  await added.getByLabel('Address').fill('/gift-cards')
  await save(page, 'Menus and footer')

  // The static shell itself has it: the navigation's placeholder, sent before anything streams.
  const html = await (await page.request.get('/women')).text()
  const placeholder = html.slice(html.indexOf('<nav aria-label="Shop"'), html.indexOf('</nav>', html.indexOf('<nav aria-label="Shop"')))
  expect(placeholder).toContain('href="/gift-cards"')

  const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
  await shop.goto('/women')
  if (isPhone) {
    await shop.getByRole('button', { name: 'Menu' }).click()
    const menu = shop.getByRole('dialog', { name: 'Menu' })
    await expect(menu.getByRole('navigation', { name: 'Women’s shop' }).getByRole('link', { name: 'Gift cards' })).toBeVisible()
  } else {
    await expect(shop.getByRole('navigation', { name: 'Women’s shop' }).getByRole('link', { name: 'Gift cards' })).toBeVisible()
  }

  await restoreStarting(page)
  await shop.goto('/women/coats-jackets')
  if (isPhone) {
    await shop.getByRole('button', { name: 'Menu' }).click()
    await expect(shop.getByRole('dialog', { name: 'Menu' }).getByRole('navigation', { name: 'Women’s shop' }).getByRole('link', { name: 'Gift cards' })).toHaveCount(0)
  } else {
    await expect(shop.getByRole('navigation', { name: 'Women’s shop' }).getByRole('link', { name: 'Gift cards' })).toHaveCount(0)
  }
  await shop.close()
})

test('the express fee: changed in Policies, followed by the product page’s delivery check and checkout’s order summary', async ({ page, browser }) => {
  await signIn(page, 'owner', '/admin/settings/policies')
  const fee = page.getByLabel('Express delivery fee')
  await expect(fee).toHaveValue('750')
  await fee.fill('900')
  await save(page, 'Policies')

  const shopper = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
  await shopper.goto('/products/the-moss-crew')
  // The delivery check, with a Mumbai PIN code.
  const check = shopper.getByRole('region', { name: 'Delivery and returns' })
  await check.getByLabel('PIN code').fill('400050')
  await check.getByRole('button', { name: 'Check' }).click()
  await expect(check.getByText('Delivering to 400050, Mumbai', { exact: true })).toBeVisible()
  // Whatever the hour (src/lib/product-display.ts, expressDeliveryLine): next day by the cut-off, a dated day after it, the day alone on a Saturday morning.
  await expect(check.getByText(/^Express (next day for ₹900 if you order by 1 pm|for ₹900 by [A-Z][a-z]+day \d{1,2} [A-Z][a-z]+|for ₹900 by Monday if you order by 1 pm)\.$/)).toBeVisible()
  await expect(shopper.getByText(/for ₹900 when you order by 1 pm\./)).toBeAttached()

  await addToBag(shopper, 'the-moss-crew', 'M')
  await shopper.goto('/checkout')
  const express = shopper.getByRole('radio', { name: /Express/ })
  await expect(async () => {
    await shopper.getByRole('main').getByLabel('PIN code').first().fill('400050')
    await expect(express).toBeVisible({ timeout: 2000 })
  }).toPass({ timeout: 30_000 })
  await expect(shopper.getByRole('main').getByText('₹900').first()).toBeVisible()
  await express.check()
  // ₹14,500 and the new fee.
  await expect(shopper.getByRole('button', { name: /^(Pay ₹|Place order)/ })).toHaveText('Pay ₹15,400')

  // The fee goes back to ₹750 while the shopper is paying: Pay is refused with the new total, and
  // nothing is ordered until they have seen it.
  const m = shopper.getByRole('main')
  await m.getByLabel('Mobile number').fill('99000 12345')
  await m.getByLabel('Email address').fill('meera.iyer@example.in')
  await m.getByLabel('Full name').fill('Meera Iyer')
  await expect(m.getByLabel('City')).toHaveValue('Mumbai')
  await m.getByLabel('Flat, house no., building').fill('Flat 12B, Sea Breeze Apartments')
  await m.getByLabel('Street, area, locality').fill('Carter Road, Bandra West')
  await shopper.getByRole('radio', { name: 'Credit or debit card' }).check()
  const ordersBefore = Number((await db<{ n: number }[]>`select count(*)::int as n from orders`)[0]!.n)
  await restoreStarting(page)
  await expect(fee).toHaveValue('750')
  const pay = shopper.getByRole('button', { name: /^Pay ₹/ })
  await pay.click()
  await expect(shopper.getByRole('alert').filter({ hasText: 'Your total is now ₹15,250. No money has been taken. Please check your order and place it again.' })).toBeVisible()
  await expect(pay).toHaveText('Pay ₹15,250')
  expect(Number((await db<{ n: number }[]>`select count(*)::int as n from orders`)[0]!.n)).toBe(ordersBefore)
  await shopper.goto('/products/the-moss-crew')
  await expect(shopper.getByText(/for ₹750 when you order by 1 pm\./)).toBeAttached()
  await shopper.close()
})

test('the store’s name and wordmark: changed in Store details, followed by the header, the browser tab and the footer', async ({ page, browser }) => {
  await signIn(page, 'owner', '/admin/settings/store')
  await expect(page.getByRole('heading', { level: 1, name: 'Store details' })).toBeVisible()
  await page.getByLabel('Store name').fill('Loom')
  await page.getByLabel('Wordmark').fill('LOOM')
  await save(page, 'Store details')

  const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
  await shop.goto('/help/delivery')
  await expect(shop).toHaveTitle('Delivery | Loom')
  // The header's wordmark is in the static shell: it follows at once too.
  await expect(shop.getByRole('link', { name: 'Loom, home' }).first()).toHaveText('LOOM')
  await expect(shop.getByRole('link', { name: 'monocuff, home' })).toHaveCount(0)
  await expect(shop.getByRole('contentinfo').getByText('monocuff', { exact: true })).toHaveCount(0)
  await expect(shop.getByRole('contentinfo').getByText('LOOM', { exact: true }).first()).toBeAttached()

  await restoreStarting(page)
  await shop.goto('/help/delivery')
  await expect(shop).toHaveTitle('Delivery | monocuff')
  await expect(shop.getByRole('link', { name: 'monocuff, home' }).first()).toHaveText('monocuff')
  await shop.close()
})

test('a manager sees the store’s settings but cannot change them', async ({ page }) => {
  await signIn(page, 'manager', '/admin/settings/policies')
  await expect(page.getByRole('heading', { level: 1, name: 'Policies' })).toBeVisible()
  await expect(page.getByText('You can see these settings but not change them. Only owners can.')).toBeVisible()
  await expect(page.getByLabel('Days to return')).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Restore' })).toHaveCount(0)
  for (const path of ['/admin/settings/store', '/admin/settings/contact', '/admin/settings/delivery']) {
    await page.goto(path)
    await expect(page.getByText('You can see these settings but not change them. Only owners can.')).toBeVisible()
  }
})
