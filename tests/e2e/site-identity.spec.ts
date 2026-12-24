import { expect, test, type Browser, type Locator, type Page } from './base'
import sharp from 'sharp'
import { db } from './db'

/*
 * The shop's identity in the browser, at 1440 px (desktop) and 390 px (phone): each thing the owner
 * sets, seen on the shop at once and put back. The logo and the icon; the picture for shared
 * links; WhatsApp switched off; the telephone numbers and the CIN; the social media pages; the
 * announcement at checkout, and one for certain days; menu links hidden, a panel on computers and the
 * newsletter; a long wordmark; what Google shows, with the verification codes; and the buttons'
 * colour from its code. Every test restores the starting version through the office, so the
 * shop's cache follows; afterAll does it again for a test that stopped half way.
 */

const PASSWORD = 'stitchford-office-2026'

/** The screens this spec changes, by document key. */
const SCREENS = {
  'settings.store': '/admin/settings/store',
  'settings.contact': '/admin/settings/contact',
  'settings.announcement': '/admin/site/announcement',
  'settings.menus': '/admin/site/menus',
  'settings.appearance': '/admin/settings/appearance',
} as const

test.beforeEach(async () => {
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
})

test.afterAll(async ({ browser }) => {
  for (const [key, path] of Object.entries(SCREENS)) if (await changed(key)) await putBack(browser, path)
})

/** Whether a document is no longer its starting version's words. */
async function changed(key: string): Promise<boolean> {
  const [row] = await db<{ same: boolean }[]>`
    select d.published = r.snapshot as same from site_documents d
    join content_revisions r on r.kind = 'document' and r.ref = d.key and r.version = 1
    where d.key = ${key}`
  return row ? !row.same : false
}

async function openAsOwner(page: Page, path: string) {
  await page.goto(path)
  await expect(page).toHaveURL(/\/admin\/sign-in/)
  await page.getByLabel('Email address').fill('priya@stitchford.com')
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).not.toHaveURL(/\/admin\/sign-in/)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
}

function toast(page: Page, text: string | RegExp) {
  return page.getByRole('region', { name: 'Notifications' }).getByText(text)
}

/** Saves the screen and waits until the saved version has come back (the line about unsaved changes goes only then). */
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

async function putBack(browser: Browser, path: string) {
  const context = await browser.newContext()
  const page = await context.newPage()
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
  await openAsOwner(page, path)
  await restoreStarting(page)
  await context.close()
}

/** The shop beside the office, at the same width. */
const openShop = (page: Page, browser: Browser) => browser.newPage({ viewport: page.viewportSize() ?? undefined })

async function noSidewaysScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
}

/** The shop's navigation: the row from 1080 px, the phone menu below. */
async function shopNav(shop: Page, isPhone: boolean): Promise<Locator> {
  if (!isPhone) return shop.getByRole('banner').getByRole('navigation', { name: 'Shop', exact: true })
  await shop.getByRole('button', { name: 'Menu' }).click()
  return shop.getByRole('dialog', { name: 'Menu' }).getByRole('navigation', { name: 'Shop', exact: true })
}

/** A picture to upload: one dark colour, edge to edge. */
function picture(width: number, height: number) {
  return sharp({ create: { width, height, channels: 4, background: { r: 20, g: 40, b: 60, alpha: 1 } } }).png().toBuffer()
}

test('the logo and the icon: uploaded in Store details, shown in the header, at checkout and in the browser tab, then put back', async ({ page, browser }) => {
  await openAsOwner(page, '/admin/settings/store')
  // A file of the wrong kind is refused beside its field and changes nothing.
  await page.locator('input[type="file"]').first().setInputFiles({ name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') })
  await expect(page.getByRole('alert').filter({ hasText: 'SVG files cannot be used.' })).toBeVisible()
  await expect(page.getByText(/^Unsaved changes\./)).toHaveCount(0)

  await page.locator('input[type="file"]').first().setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: await picture(800, 200) })
  await expect(page.getByText(/^Unsaved changes\./)).toBeVisible()
  await page.getByRole('region', { name: 'Icon', exact: true }).locator('input[type="file"]').setInputFiles({ name: 'icon.png', mimeType: 'image/png', buffer: await picture(512, 512) })
  await expect(page.getByRole('button', { name: 'Use the standard icon' })).toBeVisible()
  await save(page, 'Store details')

  const shop = await openShop(page, browser)
  await shop.goto('/help/delivery')
  await expect(shop.getByRole('link', { name: 'Stitchford, home' }).first().locator('img')).toBeVisible()
  await expect(shop.getByRole('banner').locator('svg[data-wordmark="drawn"]')).toHaveCount(0)
  const icon = await shop.locator('link[rel="icon"]').first().getAttribute('href')
  expect(icon).toContain('/brand/')
  expect((await shop.request.get(icon!)).status()).toBe(200)
  await noSidewaysScroll(shop)

  await restoreStarting(page)
  await shop.goto('/help/delivery')
  await expect(shop.getByRole('link', { name: 'Stitchford, home' }).first().locator('svg[data-wordmark="drawn"]')).toBeVisible()
  await shop.close()
})

test('the picture for shared links: a photograph from the library, on the pages without one of their own', async ({ page, browser }) => {
  await openAsOwner(page, '/admin/settings/store')
  const shop = await openShop(page, browser)
  await shop.goto('/help/delivery')
  const image = shop.locator('meta[property="og:image"]').first()
  const starting = await image.getAttribute('content')

  const section = page.getByRole('region', { name: 'Picture for shared links' })
  await section.getByRole('button', { name: /^Choose/ }).click()
  const library = page.getByRole('dialog', { name: 'Choose photograph' })
  await library.getByLabel('Search photographs').fill('dark green shirt')
  await library.getByRole('listitem').getByRole('button', { name: /dark green shirt/i }).first().click()
  await expect(library).toBeHidden()
  await save(page, 'Store details')
  await shop.reload()
  await expect(image).not.toHaveAttribute('content', starting!)
  const answer = await shop.request.get(new URL((await image.getAttribute('content'))!).pathname)
  expect(answer.status()).toBe(200)
  const size = await sharp(await answer.body()).metadata()
  expect([size.width, size.height]).toEqual([1200, 630])

  await restoreStarting(page)
  await shop.reload()
  await expect(image).toHaveAttribute('content', starting!)
  await shop.close()
})

test('WhatsApp switched off, a toll-free telephone number and the CIN: every page follows', async ({ page, browser }) => {
  await openAsOwner(page, '/admin/settings/contact')
  const phone = page.getByLabel('Telephone', { exact: true }).first()
  await phone.fill('12345')
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(phone).toHaveAttribute('aria-invalid', 'true')
  await phone.fill('1800 200 1234')
  // A toll-free number takes no chats: said as it is typed.
  await expect(page.getByText('The telephone number is toll-free. Please enter the number you use for WhatsApp.')).toBeVisible()
  await page.getByRole('combobox', { name: 'WhatsApp', exact: true }).selectOption({ label: 'Not offered' })
  await page.getByLabel('CIN').fill('U17299MH2026PTC123456')
  await save(page, 'Contact and legal details')

  const shop = await openShop(page, browser)
  for (const path of ['/', '/help/contact', '/products/the-oxford-shirt', '/help/returns']) {
    await shop.goto(path)
    await expect(shop.getByRole('contentinfo').locator('a[href="tel:18002001234"]').first()).toBeAttached()
    await expect(shop.locator('a[href*="wa.me"]'), path).toHaveCount(0)
    await expect(shop.getByText(/WhatsApp/), path).toHaveCount(0)
  }
  await expect(shop.getByRole('contentinfo').getByText(/U17299MH2026PTC123456/).first()).toBeAttached()
  // Help with sizes is by telephone meanwhile.
  await shop.goto('/')
  await expect(shop.getByRole('region', { name: 'Shop with confidence' }).getByRole('link', { name: 'Call 1800 200 1234' })).toHaveAttribute('href', 'tel:18002001234')
  // An announcement about WhatsApp would be an empty bar: its editor says that it is not shown.
  const other = await page.context().newPage()
  await other.goto('/admin/site/announcement')
  await other.getByRole('region', { name: 'Usual announcement' }).getByLabel('Full text').fill('Order on WhatsApp')
  await expect(other.getByText('The usual announcement is about a service the shop does not currently offer, so it is not shown.')).toBeVisible()
  await other.close()

  await restoreStarting(page)
  await shop.goto('/help/contact')
  await expect(shop.getByRole('main').getByRole('link', { name: 'Chat with us on WhatsApp' }).first()).toBeVisible()
  await expect(shop.getByText(/U17299MH2026PTC123456/)).toHaveCount(0)
  await shop.close()
})

test('Menus and footer: a social page added, a link hidden, a panel on a link, a card no longer accepted, and the newsletter switched off', async ({ page, browser }, testInfo) => {
  const isPhone = testInfo.project.name === 'phone'
  await openAsOwner(page, '/admin/site/menus')

  const social = page.getByRole('group', { name: 'Social media pages', exact: true })
  await social.getByRole('button', { name: /^Add/ }).click()
  await social.getByLabel('Service').selectOption({ label: 'Instagram' })
  await social.getByLabel('Address').fill('https://www.instagram.com/stitchford')

  const menu = page.getByRole('group', { name: 'Menu', exact: true })
  const options = (link: string) => menu.getByRole('group', { name: `Options for ${link}`, exact: true })
  await options('Formal shirts').getByLabel('Visibility').selectOption({ label: 'Hidden' })
  await expect(menu.getByRole('group', { name: /^Link \d+ \(hidden\)$/ })).toHaveCount(1)
  await options('Linen shirts').getByLabel('Panel on computers').selectOption({ label: 'With a product chosen automatically' })
  // A footer link for one kind of screen: the list beside a written page follows it too.
  await page.getByRole('group', { name: 'Options for Size guide', exact: true }).last().getByLabel('Visibility').selectOption({ label: 'Computers only' })
  const newsletter = page.getByRole('switch', { name: 'Offer the newsletter' })
  await expect(newsletter).toHaveAttribute('aria-checked', 'true')
  await newsletter.click()
  const marks = page.getByRole('group', { name: 'Payment methods', exact: true })
  await marks.getByRole('button', { name: 'Remove Amex', exact: true }).click()
  await expect(marks.getByRole('textbox')).toHaveCount(6)
  await publishMenus(page)
  await noSidewaysScroll(page)

  const shop = await openShop(page, browser)
  await shop.goto('/help/delivery')
  const footer = shop.getByRole('contentinfo')
  await expect(footer.getByRole('link', { name: /Instagram/ })).toHaveAttribute('href', 'https://www.instagram.com/stitchford')
  await expect(footer.getByRole('button', { name: 'Subscribe' })).toHaveCount(0)
  const pages = shop.getByRole('main').getByRole('navigation', { name: / pages$/ }).filter({ visible: true })
  await expect(pages.getByRole('link', { name: 'Returns & exchanges' })).toBeVisible()
  await expect(pages.getByRole('link', { name: 'Size guide' })).toHaveCount(isPhone ? 0 : 1)
  const nav = await shopNav(shop, isPhone)
  await expect(nav.getByRole('link', { name: /^Linen shirts/ }).first()).toBeVisible()
  await expect(nav.getByRole('link', { name: /^Formal shirts/ })).toHaveCount(0)
  if (!isPhone) {
    // The panel holds the category's first product.
    await nav.getByRole('link', { name: 'Linen shirts', exact: true }).first().hover()
    await expect(shop.getByRole('banner').locator('[id^="mega-men-"] a[href^="/products/"]').filter({ visible: true }).first()).toBeVisible()
  }
  // The cards accepted are named once: in the footer, in the terms and at checkout.
  if (!isPhone) await expect(shop.getByRole('contentinfo').getByText('Amex', { exact: true })).toHaveCount(0)
  await shop.goto('/legal/terms')
  await expect(shop.getByRole('main').getByText('Credit and debit cards: RuPay, Visa and Mastercard', { exact: true })).toBeVisible()
  await shop.goto('/products/the-oxford-shirt')
  await expect(async () => {
    await shop.getByRole('group', { name: /^Size(: \S+)?$/ }).getByRole('button', { name: /^M( |$)/ }).click()
    await expect(shop.getByRole('group', { name: 'Size: M' })).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 30_000 })
  await shop.getByRole('main').getByRole('button', { name: 'Add to bag', exact: true }).first().click()
  await expect(shop.getByRole('dialog', { name: 'Added to your bag' })).toBeVisible()
  await shop.goto('/checkout')
  await expect(shop.getByRole('radio', { name: 'Credit or debit card', exact: true })).toHaveAccessibleDescription('RuPay, Visa and Mastercard')

  await restoreStarting(page)
  await shop.goto('/')
  await expect(shop.getByRole('contentinfo').getByRole('button', { name: 'Subscribe' })).toBeAttached()
  await expect((await shopNav(shop, isPhone)).getByRole('link', { name: /^Formal shirts/ }).first()).toBeVisible()
  await expect(shop.getByRole('contentinfo').getByRole('link', { name: /Instagram/ })).toHaveCount(0)
  await shop.close()
})

test('the announcement: without a link and at checkout, and one for certain days that takes its place and gives it back', async ({ page, browser }) => {
  const words = 'Orders placed today leave our warehouse tomorrow.'
  const sale = 'The end of season sale ends on Sunday.'
  await openAsOwner(page, '/admin/site/announcement')
  const usual = page.getByRole('region', { name: 'Usual announcement' })
  const certain = page.getByRole('region', { name: 'For certain days' })
  const preview = page.getByRole('region', { name: 'Preview' })
  /** A day in India so many days from today, as a date field takes it. */
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  await usual.getByLabel('Full text').fill(words)
  await usual.getByLabel('Short text for phones').fill('')
  await page.getByRole('switch', { name: 'Show at checkout' }).click()
  await save(page, 'Announcement')

  const shop = await openShop(page, browser)
  const shown = (text: string) => shop.getByText(text).filter({ visible: true })
  await shop.goto('/products/the-linen-shirt')
  await expect(shop.locator('header').getByText(words).filter({ visible: true })).toBeVisible()
  const sizes = shop.getByRole('group', { name: /^Size(: \S+)?$/ })
  await expect(async () => {
    await sizes.getByRole('button', { name: /^M( |$)/ }).click()
    await expect(shop.getByRole('group', { name: 'Size: M' })).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 30_000 })
  await shop.getByRole('main').getByRole('button', { name: 'Add to bag', exact: true }).first().click()
  await expect(shop.getByRole('dialog', { name: 'Added to your bag' })).toBeVisible()
  await shop.goto('/checkout')
  await expect(shop.getByRole('heading', { level: 1, name: 'Checkout' })).toBeVisible()
  await expect(shown(words)).toBeVisible()
  await noSidewaysScroll(shop)

  // Planned for tomorrow: the usual one stays meanwhile, and the preview says what comes next.
  await certain.getByRole('switch', { name: 'Show an announcement for certain days' }).click()
  await certain.getByLabel('Full text').fill(sale)
  await certain.getByLabel('First day').fill(day(1))
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(certain.getByText('Enter the last day.')).toBeVisible()
  await certain.getByLabel('Last day').fill(day(2))
  await save(page, 'Announcement')
  await expect(preview.getByText(/^From .+ to .+, this announcement takes the place of the usual one\.$/)).toBeVisible()
  await noSidewaysScroll(page)
  await shop.goto('/help/delivery')
  await expect(shown(words)).toBeVisible()
  await expect(shop.getByText(sale)).toHaveCount(0)

  // Its day has come: in the shop and at checkout, even with the usual one hidden.
  await certain.getByLabel('First day').fill('')
  await usual.getByRole('switch', { name: 'Show the usual announcement' }).click()
  await save(page, 'Announcement')
  for (const path of ['/checkout', '/help/delivery']) {
    await shop.goto(path)
    await expect(shown(sale), path).toBeVisible()
    await expect(shop.getByText(words), path).toHaveCount(0)
  }

  // Its days are over: the usual one is back, with nothing else changed.
  await usual.getByRole('switch', { name: 'Show the usual announcement' }).click()
  await certain.getByLabel('Last day').fill(day(-1))
  await save(page, 'Announcement')
  await expect(preview.getByText(/^The announcement for certain days ended on .+, so the usual one is shown again\.$/)).toBeVisible()
  for (const path of ['/checkout', '/help/delivery']) {
    await shop.goto(path)
    await expect(shown(words), path).toBeVisible()
    await expect(shop.getByText(sale), path).toHaveCount(0)
  }

  await restoreStarting(page)
  await shop.goto('/help/delivery')
  await expect(shop.locator('header').getByText(/Free delivery/).filter({ visible: true }).first()).toBeVisible()
  await shop.close()
})

test('a wordmark of 24 letters: fits every header, down to 320 px, and every paper', async ({ page, browser }) => {
  await openAsOwner(page, '/admin/settings/store')
  await page.getByLabel('Wordmark', { exact: true }).fill('The Bombay Shirt Company')
  await save(page, 'Store details')

  const shop = await openShop(page, browser)
  await shop.goto('/')
  const link = shop.getByRole('banner').getByRole('link', { name: 'Stitchford, home' }).filter({ visible: true }).first()
  for (const width of [320, 390, 768, 1080, 1440]) {
    await shop.setViewportSize({ width, height: 800 })
    await expect(link).toContainText('Bombay')
    await noSidewaysScroll(shop)
    // Clear of the buttons on either side.
    const overlaps = await link.evaluate((el) => {
      const words = document.createRange()
      words.selectNodeContents(el)
      const a = words.getBoundingClientRect()
      return [...document.querySelectorAll('header a, header button, header input')]
        .filter((other) => other !== el && !el.contains(other))
        .map((other) => ({ name: other.textContent, box: other.getBoundingClientRect() }))
        .filter(({ box: b }) => b.width > 0 && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)
        .map(({ name }) => name)
    })
    expect(overlaps, `${width} px`).toEqual([])
  }

  // On an invoice and a packing slip it keeps to its half of the sheet, on the screen and on A4 (the width between the margins).
  for (const paper of ['/admin/orders/SF-0396/invoice', '/admin/orders/packing-slips?orders=SF-0396']) {
    await page.goto(paper)
    for (const [width, media] of [[390, 'screen'], [768, 'screen'], [703, 'print']] as const) {
      await page.setViewportSize({ width, height: 900 })
      await page.emulateMedia({ media })
      await noSidewaysScroll(page)
      const room = await page.locator('[data-wordmark]').first().evaluate((mark) => {
        const words = document.createRange()
        words.selectNodeContents(mark)
        return mark.parentElement!.parentElement!.getBoundingClientRect().right - words.getBoundingClientRect().right
      })
      expect(room, `${paper}, ${width} px, ${media}: the name reaches past its half`).toBeGreaterThanOrEqual(-6)
    }
  }
  await page.emulateMedia({ media: 'screen' })
  await page.setViewportSize(test.info().project.use.viewport!)

  await page.goto('/admin/settings/store')
  await restoreStarting(page)
  await shop.close()
})

test('what Google shows: the home page’s title and description with facts, and the verification codes', async ({ page, browser }) => {
  const google = 'abcDEF123456789012345678901234567890-_xyz12'
  await openAsOwner(page, '/admin/settings/store')
  const search = page.getByRole('region', { name: 'Home page in search results' })
  await search.getByLabel('Title after the store name').fill('shirts, returned free within {{returnDays}} days')
  await expect(search.getByText('Stitchford: shirts, returned free within 15 days', { exact: true })).toBeVisible()
  await search.getByLabel('Description', { exact: true }).fill('Shirts for men, made in India in sizes S to 3XL. Free delivery on orders of {{freeDeliveryFrom}} or more.')
  await page.getByLabel('Google verification code').fill('not a code')
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(page.getByText(/^Enter the code from Google/)).toBeVisible()
  await page.getByLabel('Google verification code').fill(`<meta name="google-site-verification" content="${google}" />`)
  await save(page, 'Store details')

  const shop = await openShop(page, browser)
  await shop.goto('/')
  await expect(shop).toHaveTitle('Stitchford: shirts, returned free within 15 days')
  await expect(shop.locator('meta[name="description"]')).toHaveAttribute('content', 'Shirts for men, made in India in sizes S to 3XL. Free delivery on orders of ₹999 or more.')
  await expect(shop.locator('meta[name="google-site-verification"]')).toHaveAttribute('content', google)
  await page.reload()
  await expect(page.getByLabel('Google verification code')).toHaveValue(google)

  await restoreStarting(page)
  await shop.goto('/')
  await expect(shop).toHaveTitle('Stitchford: men’s shirts')
  await expect(shop.locator('meta[name="google-site-verification"]')).toHaveCount(0)
  await shop.close()
})

test('the buttons’ colour: typed as its code, with words that read on it, and sizes kept in the ink', async ({ page, browser }) => {
  await openAsOwner(page, '/admin/settings/appearance')
  const code = page.getByLabel('Buttons code')
  await expect(code).toHaveValue(await page.getByLabel('Ink code').inputValue())
  await code.fill('f2c1')
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(code).toHaveAttribute('aria-invalid', 'true')
  await code.fill('F2C14E')
  await expect(page.getByLabel('Buttons', { exact: true })).toHaveValue('#f2c14e')
  await code.blur()
  await expect(code).toHaveValue('#f2c14e')
  await expect(page.getByText(/^All \d+ colour pairs are easy to read\.$/)).toBeVisible()
  // A button of the page's own colour would be words with no shape: said at once, before it is saved.
  await code.fill('eef0ee')
  await expect(page.getByRole('status').getByText('Filled buttons on the page background are hard to see, because the two colours are too close.')).toBeVisible()
  await code.fill('f2c14e')
  await expect(page.getByText(/^All \d+ colour pairs are easy to read\.$/)).toBeVisible()
  await save(page, 'Appearance')

  const shop = await openShop(page, browser)
  await shop.goto('/products/the-oxford-shirt')
  const look = (target: Locator) => target.evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color])
  const add = shop.getByRole('main').getByRole('button', { name: 'Add to bag', exact: true }).first()
  await expect.poll(() => look(add)).toEqual(['rgb(242, 193, 78)', 'rgb(18, 24, 22)'])
  expect(await shop.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--ink').trim())).toBe('#121816')

  await restoreStarting(page)
  await shop.reload()
  await expect.poll(() => look(add)).toEqual(['rgb(18, 24, 22)', 'rgb(251, 252, 251)'])
  await shop.close()
})
