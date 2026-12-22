import { expect, test, type Browser, type Locator, type Page } from '@playwright/test'
import postgres from 'postgres'

/*
 * Why choose us and Services on the home page, in the browser at 1440 px (desktop) and 390 px
 * (phone), on a production build: every word, row, link and picture of them is the home page's own
 * (Site, Home page, Sections), so a manager changes the services and their order, adds one, writes the
 * size assistance words, moves a point and puts a photograph beside them, publishes, and the home page
 * shows it at once, the amounts and days still following Settings, Policies; an amount in the title is
 * set in the shop's own face for amounts. The starting content is put back through the office.
 * Stitchford offers no fittings, alterations or repairs and has no atelier or gifting season
 * (STITCHFORD.md §8): the sections and the page around them offer none of them.
 */

const db = postgres(process.env.TEST_DATABASE_URL ?? 'postgres://tenter:tenter@127.0.0.1:5432/tenter_test', { max: 1 })
const PASSWORD = 'stitchford-office-2026'
const EMAIL = { owner: 'priya@stitchford.com', manager: 'arjun@stitchford.com' } as const
const PATH = '/admin/site/home'

test.beforeEach(async () => {
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
})

test.afterAll(async ({ browser }) => {
  // A test that stopped half way leaves its words behind: put them back.
  const [row] = await db<{ version: number; draft: unknown }[]>`select version, draft from site_documents where key = 'home.men'`
  if (row && (row.version > 1 || row.draft)) await restoreStarting(browser)
  await db.end()
})

async function signIn(page: Page, who: keyof typeof EMAIL, path: string) {
  await page.goto(path)
  await expect(page).toHaveURL(/\/admin\/sign-in/)
  await page.getByLabel('Email address').fill(EMAIL[who])
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).not.toHaveURL(/\/admin\/sign-in/)
}

function toast(page: Page, text: string | RegExp) {
  return page.getByRole('region', { name: 'Notifications' }).getByText(text).last()
}

/** The office page never prefetches the shop, so the shop's visit after Publish is its first. */
async function keepOfficeOffShop(page: Page) {
  await page.route((url) => url.pathname === '/' || /^\/(men|journal|products|fabrics|search)(\/|$)/.test(url.pathname), (route) => route.abort())
}

/** Restores the home page's first version ("Starting content") through the office and publishes it. */
async function restoreStarting(browser: Browser) {
  const context = await browser.newContext()
  const page = await context.newPage()
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
  await signIn(page, 'owner', PATH)
  await expect(page.getByRole('heading', { level: 2, name: /^Version history/ })).toBeVisible()
  const showAll = page.getByRole('button', { name: /^Show all \d+ versions$/ })
  if (await showAll.count()) await showAll.click()
  await page.getByRole('listitem').filter({ hasText: 'Starting content' }).getByRole('button', { name: 'Restore' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Restore version 1' }).click()
  await expect(toast(page, /version 1 restored as a draft/)).toBeVisible()
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(toast(page, /published\./)).toBeVisible()
  await context.close()
}

/** The services band as a visitor reads it: delivery, returns and size assistance, at every width. */
function servicesBand(page: Page) {
  return page.getByRole('region', { name: 'Shop with confidence', exact: true })
}

/** A section of the home page in its editor, opened to its fields. */
async function openSection(page: Page, name: string): Promise<Locator> {
  const toggle = page.getByRole('list', { name: 'Sections' }).getByRole('button', { name: new RegExp(`^${name}`), expanded: false })
  await toggle.click()
  return page.getByRole('list', { name: 'Sections' }).locator('> li').filter({ has: page.getByRole('button', { name: new RegExp(`^${name}`), expanded: true }) })
}

/** Words that offer what Stitchford does not (STITCHFORD.md §8). */
const NOT_OFFERED = /\b(fittings?|alterations?|repairs?|atelier|careers|diwali|gifts?|gifting|client advisors?|client services|complimentary)\b/i

test('the home page offers no fitting, alteration, repair, atelier, gifting band or client advisor', async ({ page }) => {
  await page.goto('/')
  await expect(servicesBand(page)).toBeAttached()
  const words = await page.evaluate(() => document.body.innerText)
  expect(words.match(NOT_OFFERED)?.[0] ?? null).toBeNull()
  await expect(page.locator('#home-gifts')).toHaveCount(0)
  await expect(page.getByRole('link', { name: /fitting|repair|atelier/i })).toHaveCount(0)
  await expect(page.locator('a[href^="/services"], a[href^="/about/atelier"], a[href^="/about/careers"]')).toHaveCount(0)
})

test('Services and Why choose us: words, rows, order and picture changed in the office and on the home page at once', async ({ page, browser }) => {
  test.slow() // Several saves, each followed on the shop.
  await keepOfficeOffShop(page)
  try {
    // The shop as it reads to start with: delivery and returns as the settings have them, and size assistance.
    const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
    await shop.goto('/')
    const band = servicesBand(shop)
    await expect(band.getByRole('heading', { level: 2, name: 'Shop with confidence' })).toBeVisible()
    await expect(band.getByRole('link', { name: /^Delivery / })).toContainText('Standard delivery is free on orders of ₹999 or more, and ₹79 below that.')
    await expect(band.getByRole('link', { name: /^Delivery / })).toHaveAttribute('href', '/help/delivery')
    await expect(band.getByRole('link', { name: /^Returns and exchanges/ })).toContainText('Free returns and size exchanges within 15\u00a0days of delivery, with doorstep pickup.')
    await expect(band.getByRole('link', { name: /^Returns and exchanges/ })).toHaveAttribute('href', '/help/returns')
    await expect(band).toContainText('Unsure of your size? Our customer care team will help you choose.')
    await expect(band.getByRole('link', { name: 'Chat with us on WhatsApp' })).toHaveAttribute('href', /^https:\/\/wa\.me\//)
    await expect(band.getByRole('link', { name: 'Book a fitting' })).toHaveCount(0)
    const making = shop.getByRole('region', { name: 'Why choose Stitchford' })
    await expect(making.getByRole('heading', { level: 3 }).first()).toHaveText('Comfortable fabrics')

    await signIn(page, 'manager', PATH)
    const part = await openSection(page, 'Services')
    // Only what Stitchford offers: no fitting link, no alterations or repairs rows.
    await expect(part.getByText(/fitting|alteration|repair/i)).toHaveCount(0)
    await part.getByRole('textbox', { name: 'Title', exact: true }).fill('Delivery from ₹79')

    const rows = part.getByRole('group', { name: 'Services', exact: true }).locator('ol > li')
    await expect(rows).toHaveCount(2)
    await rows.nth(0).getByRole('textbox', { name: 'Heading' }).fill('Delivery to your door')
    await rows.nth(0).getByRole('textbox', { name: 'Text', exact: true }).fill('Standard delivery is {{deliveryCharges}}.')
    await rows.nth(1).getByRole('textbox', { name: 'Heading' }).fill('Returns from your door')
    await rows.nth(1).getByRole('textbox', { name: 'Text', exact: true }).fill('We collect a return from your door within {{returnDays}} days.')
    await part.getByRole('button', { name: 'Move Returns from your door up' }).click()
    await expect(rows.nth(0).getByRole('textbox', { name: 'Heading' })).toHaveValue('Returns from your door')
    // A third, without a link.
    await part.getByRole('button', { name: 'Add service' }).click()
    await rows.nth(2).getByRole('textbox', { name: 'Heading' }).fill('Cash on delivery')
    await rows.nth(2).getByRole('textbox', { name: 'Text', exact: true }).fill('Pay when your order arrives.')
    await part.getByRole('textbox', { name: /^Size assistance heading/ }).fill('Help with your size')
    await part.getByRole('textbox', { name: /^Size assistance text/ }).fill('Ask us about your size before you order.')
    await part.getByRole('textbox', { name: /^WhatsApp link text/ }).fill('Write to us on WhatsApp')

    const why = await openSection(page, 'Why choose us')
    const points = why.getByRole('group', { name: 'Points', exact: true }).locator('ol > li')
    await why.getByRole('button', { name: 'Move Made in India up' }).click()
    await why.getByRole('button', { name: 'Move Made in India up' }).click()
    await expect(points.nth(0).getByRole('textbox', { name: 'Heading' })).toHaveValue('Made in India')
    await points.nth(0).getByRole('textbox', { name: 'Heading' }).fill('Woven cotton and linen')
    await why.getByRole('radio', { name: 'Photograph from the library' }).check()
    // Without a photograph the page is refused, with the problem at the field.
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(why.getByRole('alert').filter({ hasText: 'Choose a photograph.' })).toBeVisible()
    await why.getByRole('button', { name: 'Choose photograph' }).click()
    await page.getByRole('dialog', { name: 'Choose photograph' }).getByRole('button', { name: /folded shirts/i }).first().click()
    await expect(why.getByRole('textbox', { name: 'Description' })).toHaveValue(/shelves/i)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(toast(page, 'Home page published.')).toBeVisible()

    // The home page, at once, with the amounts and days filled in from the policies.
    await shop.goto('/')
    // An amount in the title is in the shop's own face for amounts, beside the house face around it.
    const after = shop.getByRole('region', { name: 'Delivery from ₹79', exact: true })
    const faces = await after.getByRole('heading', { level: 2 }).evaluate((title) => [title, title.querySelector('.price')!].map((words) => getComputedStyle(words).fontFamily))
    expect(faces[1]).not.toBe(faces[0])
    await expect(after.getByRole('link', { name: /^Delivery to your door/ })).toContainText('Standard delivery is free on orders of ₹999 or more, and ₹79 below that.')
    await expect(after.getByRole('link', { name: /^Delivery to your door/ })).toHaveAttribute('href', '/help/delivery')
    await expect(after.getByRole('link', { name: /^Returns from your door/ })).toContainText('We collect a return from your door within 15 days.')
    await expect(after.getByRole('link', { name: /^Returns from your door/ })).toHaveAttribute('href', '/help/returns')
    await expect(after.getByRole('listitem').locator('span:first-child > span:first-child')).toHaveText(['Returns from your door', 'Delivery to your door', 'Cash on delivery', 'Help with your size'])
    await expect(after.getByRole('link', { name: /Cash on delivery/ })).toHaveCount(0)
    await expect(after).toContainText('Ask us about your size before you order.')
    await expect(after.getByRole('link', { name: 'Write to us on WhatsApp' })).toHaveAttribute('href', /^https:\/\/wa\.me\//)
    await expect(making.getByRole('heading', { level: 3 })).toHaveText(['Woven cotton and linen', 'Comfortable fabrics', 'Consistent sizing'])
    await making.scrollIntoViewIfNeeded()
    await expect(making.getByRole('img', { name: /shelves/i })).toBeVisible()
    await expect(making).toContainText('Photograph by')
    const overflow = await shop.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(0)
    await shop.close()
  } finally {
    // Only when something was saved: the first version has nothing to restore.
    const [row] = await db<{ version: number; draft: unknown }[]>`select version, draft from site_documents where key = 'home.men'`
    if (row && (row.version > 1 || row.draft)) await restoreStarting(browser)
  }
  const check = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
  await check.goto('/')
  await expect(servicesBand(check).getByRole('link', { name: /^Delivery / })).toContainText('Standard delivery is free on orders of ₹999 or more')
  await expect(check.getByRole('region', { name: 'Why choose Stitchford' }).getByRole('heading', { level: 3 }).first()).toHaveText('Comfortable fabrics')
  await check.close()
})
