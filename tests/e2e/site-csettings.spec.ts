import { expect, test, type Browser, type Page } from '@playwright/test'
import postgres from 'postgres'
import { fillCheckout, linkTo, openCheckout, placeInCash } from './office'

/*
 * The store's settings in the browser, at 1440 px (desktop) and 390 px (phone): a value changed in
 * the office and followed by the shop at once. The cash-on-delivery limit at checkout; customer
 * care's telephone in the footer, the contact page and the WhatsApp links; a link added to the
 * menu in the header and the phone menu (and the header's static placeholder); the express
 * fee on the product page and in checkout's order summary; and a manager who can read the settings
 * but not change them. Every test puts back what it changed by restoring the starting version
 * through the office, so the shop's cache follows; afterAll does it again for a test that stopped
 * half way.
 */

const db = postgres(process.env.TEST_DATABASE_URL ?? 'postgres://tenter:tenter@127.0.0.1:5432/tenter_test', { max: 1 })
const PASSWORD = 'stitchford-office-2026'
const EMAIL = { owner: 'priya@stitchford.com', manager: 'arjun@stitchford.com', assistant: 'neha@stitchford.com' } as const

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

/**
 * Saves the screen open in `page` and waits until the save is done. The last save's confirmation
 * may still be showing (a toast stays six seconds), so the toast alone cannot tell: the line about
 * unsaved changes goes only once the saved version has come back, and this save's toast is the
 * newest.
 */
async function save(page: Page, label: string) {
  const unsaved = page.getByText(/^Unsaved changes\./)
  await expect(unsaved).toBeVisible()
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(unsaved).toHaveCount(0)
  await expect(toast(page, `${label} saved.`).last()).toBeVisible()
}

/** Publishes the menus open in `page` (they have a draft, unlike the settings' own screens), once the confirmation of an earlier publish is gone. */
async function publishMenus(page: Page) {
  // A confirmation waits while the pointer rests on it, as it does after a press at the foot of a phone.
  await page.mouse.move(0, 0)
  await expect(toast(page, 'Menus and footer published.')).toHaveCount(0)
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(toast(page, 'Menus and footer published.')).toBeVisible()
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
  // The menus come back as a draft.
  if (await toast(page, /version 1 restored as a draft/).count()) await publishMenus(page)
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

test('the cash-on-delivery limit: lowered in Policies, and checkout refuses it on a ₹1,199 shirt', async ({ page, browser }) => {
  await signIn(page, 'owner', '/admin/settings/policies')
  await expect(page.getByRole('heading', { level: 1, name: 'Policies' })).toBeVisible()
  const cod = page.getByLabel('Maximum cash on delivery order')
  await expect(cod).toHaveValue('3,000')
  await cod.fill('1,000')
  await save(page, 'Policies')

  const shopper = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
  await addToBag(shopper, 'the-linen-shirt', 'M')
  await shopper.goto('/checkout')
  await expect(shopper.getByRole('heading', { level: 1, name: 'Checkout' })).toBeVisible()
  await expect(shopper.getByRole('radio', { name: 'Cash on delivery' })).toBeDisabled()
  await expect(shopper.getByRole('main').getByText('Not available on orders above ₹1,000', { exact: true })).toBeVisible()
  // The product page states the new limit too: this shirt is above it.
  await shopper.goto('/products/the-linen-shirt')
  await expect(shopper.getByText('Cash on delivery is not available on orders above ₹1,000.')).toBeAttached()

  // Back to ₹3,000: checkout offers cash on delivery again.
  await restoreStarting(page)
  await expect(cod).toHaveValue('3,000')
  await shopper.goto('/checkout')
  await expect(shopper.getByRole('radio', { name: 'Cash on delivery' })).toBeEnabled()
  await shopper.close()
})

test('cash on delivery orders confirmed before packing: checkout says so, and the order waits on hold until it is released', async ({ page, browser }) => {
  await signIn(page, 'owner', '/admin/settings/policies')
  await page.getByLabel('Confirm before packing').selectOption({ label: 'All orders' })
  await save(page, 'Policies')

  const note = 'We may call you to confirm the order before it is dispatched.'
  const shopper = await (await browser.newContext({ viewport: page.viewportSize() ?? undefined })).newPage()
  await addToBag(shopper, 'the-oxford-shirt', 'M')
  await openCheckout(shopper)
  await fillCheckout(shopper, '400050', /Mumbai/)
  await shopper.getByRole('radio', { name: 'Cash on delivery' }).check()
  await expect(shopper.getByRole('main').getByText(note)).toBeVisible()
  const number = await placeInCash(shopper)
  await expect(shopper.getByRole('main').getByText(note)).toBeVisible()

  await restoreStarting(page)
  await page.goto('/admin')
  await expect(page.getByRole('region', { name: 'Orders on hold' }).getByText(number)).toBeVisible()
  await page.goto(`/admin/orders/${number}`)
  await expect(page.getByRole('main').getByText('Confirm the order with the customer').first()).toBeVisible()
  await page.getByRole('button', { name: 'Release from hold' }).click()
  await expect(page.getByRole('button', { name: 'Mark as packed' })).toBeEnabled()
  await shopper.reload()
  await expect(shopper.getByRole('main').getByText(note)).toHaveCount(0)
  await shopper.context().close()
})

test('customer care’s telephone: changed in Contact and legal, followed by the footer, the contact page and the WhatsApp links', async ({ page, browser }, testInfo) => {
  const isPhone = testInfo.project.name === 'phone'
  await signIn(page, 'owner', '/admin/settings/contact')
  const phone = page.getByLabel('Telephone', { exact: true }).first()
  await expect(phone).toHaveValue('+91 22 6900 0418')
  // The contact page states the number: it is listed under the field before saving.
  await page.getByText(/Pages that use this value/).first().click()
  await expect(page.getByRole('link', { name: /Contact us/ }).first()).toBeVisible()
  await phone.fill('+91 22 4000 1234')
  await save(page, 'Contact and legal details')

  const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
  await shop.goto('/')
  const footer = shop.getByRole('contentinfo')
  if (isPhone) {
    await expect(footer.getByRole('link', { name: 'Call us' })).toHaveAttribute('href', 'tel:+912240001234')
    await expect(footer.getByText('Customer care: +91 22 4000 1234,', { exact: false })).toBeVisible()
  } else {
    await expect(footer.getByRole('link', { name: '+91 22 4000 1234' })).toHaveAttribute('href', 'tel:+912240001234')
  }
  await expect(footer.locator('a[href="https://wa.me/912240001234"]').first()).toBeAttached()
  await expect(footer.getByText('+91 22 6900 0418')).toHaveCount(0)

  await shop.goto('/help/contact')
  const main = shop.getByRole('main')
  await expect(main.getByRole('link', { name: 'Call +91 22 4000 1234' })).toHaveAttribute('href', 'tel:+912240001234')
  await expect(main.getByRole('link', { name: 'Chat with us on WhatsApp' }).first()).toHaveAttribute('href', 'https://wa.me/912240001234')
  await expect(main.getByText('+91 22 6900 0418')).toHaveCount(0)

  await restoreStarting(page)
  await shop.goto('/help/contact')
  await expect(shop.getByRole('main').getByRole('link', { name: 'Call +91 22 6900 0418' })).toBeVisible()
  await shop.close()
})

test('a link added to the menu shows in the header and the phone menu at once', async ({ page, browser }, testInfo) => {
  const isPhone = testInfo.project.name === 'phone'
  // Managers change the menus.
  await signIn(page, 'manager', '/admin/site/menus')
  await expect(page.getByRole('heading', { level: 1, name: 'Menus and footer' })).toBeVisible()
  const menu = page.getByRole('group', { name: 'Menu', exact: true })
  await menu.getByRole('button', { name: 'Add link' }).click()
  // The new link is the last one.
  const added = menu.getByRole('group', { name: /^Link \d+$/ }).last()
  await expect(added.getByLabel('Link text')).toHaveValue('')
  await added.getByLabel('Link text').fill('Credits')
  await linkTo(page, added, 'Credits')
  await publishMenus(page)

  // The static shell itself has it: the navigation's placeholder, sent before anything streams.
  const html = await (await page.request.get('/')).text()
  const placeholder = html.slice(html.indexOf('<nav aria-label="Shop"'), html.indexOf('</nav>', html.indexOf('<nav aria-label="Shop"')))
  expect(placeholder).toContain('href="/credits"')

  const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
  const shopNav = async () => {
    if (!isPhone) return shop.getByRole('banner').getByRole('navigation', { name: 'Shop', exact: true })
    await shop.getByRole('button', { name: 'Menu' }).click()
    return shop.getByRole('dialog', { name: 'Menu' }).getByRole('navigation', { name: 'Shop', exact: true })
  }
  await shop.goto('/')
  await expect((await shopNav()).getByRole('link', { name: 'Credits' })).toBeVisible()

  await restoreStarting(page)
  await shop.goto('/men/oxford-shirts')
  await expect((await shopNav()).getByRole('link', { name: 'Credits' })).toHaveCount(0)
  await shop.close()
})

test('express: switched on in Policies with its fee changed, followed by the product page’s delivery check and checkout’s order summary', async ({ page, browser }) => {
  await signIn(page, 'owner', '/admin/settings/policies')
  // Express starts switched off (STITCHFORD.md §5).
  const offered = page.getByLabel('Express delivery', { exact: true })
  await expect(offered).toHaveValue('off')
  await offered.selectOption({ label: 'Offered' })
  const fee = page.getByLabel('Express delivery fee')
  await expect(fee).toHaveValue('149')
  await fee.fill('900')
  await save(page, 'Policies')

  const shopper = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
  await shopper.goto('/products/the-linen-shirt')
  // The delivery check, with a Mumbai PIN code.
  const check = shopper.getByRole('region', { name: 'Delivery and returns' })
  await check.getByLabel('PIN code').fill('400050')
  await check.getByRole('button', { name: 'Check' }).click()
  await expect(check.getByText('Delivering to 400050, Mumbai', { exact: true })).toBeVisible()
  // Whatever the hour (src/lib/product-display.ts, expressDeliveryLine): next day by the cut-off, a dated day after it, the day alone on a Saturday morning.
  await expect(check.getByText(/^(Next-day delivery for ₹900 if you order by 1 pm|Delivery by [A-Z][a-z]+day \d{1,2} [A-Z][a-z]+ for ₹900|Monday delivery for ₹900 if you order by 1 pm)\.$/)).toBeVisible()
  // The hour is set with a no-break space ("1 pm" stays on one line), which a pattern does not read as a plain one.
  await expect(shopper.getByText(/for ₹900 when you order by 1\spm\./)).toBeAttached()

  await addToBag(shopper, 'the-linen-shirt', 'M')
  await shopper.goto('/checkout')
  const express = shopper.getByRole('radio', { name: /Express/ })
  await expect(async () => {
    await shopper.getByRole('main').getByLabel('PIN code').first().fill('400050')
    await expect(express).toBeVisible({ timeout: 2000 })
  }).toPass({ timeout: 30_000 })
  await expect(shopper.getByRole('main').getByText('₹900').first()).toBeVisible()
  await express.check()
  // ₹1,199 and the new fee.
  await expect(shopper.getByRole('button', { name: /^(Pay ₹|Place order)/ })).toHaveText('Pay ₹2,099')

  // The fee goes back to ₹149 while the shopper is paying: Pay is refused with the new total, and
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
  await fee.fill('149')
  await save(page, 'Policies')
  const pay = shopper.getByRole('button', { name: /^Pay ₹/ })
  await pay.click()
  await expect(shopper.getByRole('alert').filter({ hasText: 'Your total is now ₹1,348. You have not been charged. Please review your order and place it again.' })).toBeVisible()
  await expect(pay).toHaveText('Pay ₹1,348')
  expect(Number((await db<{ n: number }[]>`select count(*)::int as n from orders`)[0]!.n)).toBe(ordersBefore)
  await shopper.goto('/products/the-linen-shirt')
  await expect(shopper.getByText(/for ₹149 when you order by 1\spm\./)).toBeAttached()

  // Switched off again: nothing offers or promises it.
  await restoreStarting(page)
  await expect(offered).toHaveValue('off')
  await shopper.goto('/products/the-linen-shirt')
  await expect(shopper.getByText('Standard delivery is free on orders of ₹999 or more, and ₹79 below that.', { exact: false })).toBeAttached()
  await expect(shopper.getByText(/next[- ]day/i)).toHaveCount(0)
  await shopper.close()
})

test('the store’s name and wordmark: changed in Store details, followed by the header, the browser tab and the footer', async ({ page, browser }) => {
  await signIn(page, 'owner', '/admin/settings/store')
  await expect(page.getByRole('heading', { level: 1, name: 'Store details' })).toBeVisible()
  await page.getByLabel('Store name', { exact: true }).fill('Loom')
  await page.getByLabel('Wordmark').fill('LOOM')
  await save(page, 'Store details')

  const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
  await shop.goto('/help/delivery')
  await expect(shop).toHaveTitle('Delivery | Loom')
  // The header's wordmark is in the static shell: it follows at once too, set as text, since the drawing spells the old name.
  await expect(shop.getByRole('link', { name: 'Loom, home' }).first()).toHaveText('LOOM')
  await expect(shop.getByRole('banner').locator('svg[data-wordmark="drawn"]')).toHaveCount(0)
  await expect(shop.getByRole('link', { name: 'Stitchford, home' })).toHaveCount(0)
  await expect(shop.getByRole('contentinfo').getByText('Stitchford', { exact: true })).toHaveCount(0)
  await expect(shop.getByRole('contentinfo').getByText('LOOM', { exact: true }).first()).toBeAttached()

  await restoreStarting(page)
  await shop.goto('/help/delivery')
  await expect(shop).toHaveTitle('Delivery | Stitchford')
  // The starting wordmark is drawn again (STITCHFORD.md §2.2).
  await expect(shop.getByRole('link', { name: 'Stitchford, home' }).first().locator('svg[data-wordmark="drawn"]')).toBeVisible()
  await shop.close()
})

test('an assistant sees the money rules without changing them', async ({ page }) => {
  // Owners and managers change the money rules; assistants see them (STITCHFORD.md §5).
  await signIn(page, 'assistant', '/admin/settings/policies')
  await expect(page.getByRole('heading', { level: 1, name: 'Policies' })).toBeVisible()
  await expect(page.getByText('You can view these settings. Only managers and owners can change them.')).toBeVisible()
  await expect(page.getByLabel('Standard delivery fee')).toBeDisabled()
  await expect(page.getByLabel('Cash on delivery fee')).toBeDisabled()
  await expect(page.getByLabel('Free standard delivery from')).toHaveValue('999')
  await expect(page.getByRole('button', { name: 'Save changes', exact: true })).toHaveCount(0)
})

test('a manager changes the policies and delivery, and sees the store’s other settings without changing them', async ({ page }) => {
  // The money rules, and how orders are delivered, are owners' and managers' (STITCHFORD.md §5).
  await signIn(page, 'manager', '/admin/settings/policies')
  await expect(page.getByRole('heading', { level: 1, name: 'Policies' })).toBeVisible()
  await expect(page.getByText('You can view these settings.', { exact: false })).toHaveCount(0)
  await expect(page.getByLabel('Days to return')).toBeEnabled()
  await expect(page.getByLabel('Standard delivery fee')).toBeEnabled()
  await expect(page.getByLabel('Cash on delivery fee')).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Save changes', exact: true })).toBeVisible()
  await page.goto('/admin/settings/delivery')
  await expect(page.getByText('You can view these settings.', { exact: false })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Save changes', exact: true })).toBeVisible()
  for (const path of ['/admin/settings/store', '/admin/settings/contact']) {
    await page.goto(path)
    await expect(page.getByText('You can view these settings. Only owners can change them.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Save changes', exact: true })).toHaveCount(0)
  }
})
