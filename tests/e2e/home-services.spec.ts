import { expect, test, type Browser, type Page } from '@playwright/test'
import postgres from 'postgres'

/*
 * The bands both home pages share, in the browser at 1440 px (desktop) and 390 px (phone), on a
 * production build: every word of them is the bands document's (Site, Home pages, Our services), so a
 * manager changes Our services' rows, help with size, the WhatsApp link's words and a fact of the
 * making band, publishes, and the home page shows the new words at once, the amounts and days still
 * following Settings, Policies; an amount in the title, set in the house face, is refused beside it.
 * The starting content is put back through the office. Stitchford offers no fittings, alterations or
 * repairs and has no atelier or gifting season (STITCHFORD.md §8): the bands and the page around them
 * offer none of them.
 */

const db = postgres(process.env.TEST_DATABASE_URL ?? 'postgres://tenter:tenter@127.0.0.1:5432/tenter_test', { max: 1 })
const PASSWORD = 'stitchford-office-2026'
const EMAIL = { owner: 'priya@stitchford.com', manager: 'arjun@stitchford.com' } as const
const PATH = '/admin/site/home/bands'

test.beforeEach(async () => {
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
})

test.afterAll(async ({ browser }) => {
  // A test that stopped half way leaves its words behind: put them back.
  const [row] = await db<{ version: number; draft: unknown }[]>`select version, draft from site_documents where key = 'home.bands'`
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

/** Restores the bands' first version ("Starting content") through the office and publishes it. */
async function restoreStarting(browser: Browser) {
  const context = await browser.newContext()
  const page = await context.newPage()
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
  await signIn(page, 'owner', PATH)
  await expect(page.getByRole('heading', { level: 2, name: /^Versions/ })).toBeVisible()
  const showAll = page.getByRole('button', { name: /^Show all \d+ versions$/ })
  if (await showAll.count()) await showAll.click()
  await page.getByRole('listitem').filter({ hasText: 'Starting content' }).getByRole('button', { name: 'Restore' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Restore version 1' }).click()
  await expect(toast(page, /version 1 restored as the draft/)).toBeVisible()
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(toast(page, /saved and on the shop now\./)).toBeVisible()
  await context.close()
}

/** Our services as a visitor reads it: delivery, returns and help with size, at every width. */
function servicesBand(page: Page) {
  return page.getByRole('region', { name: 'Delivery and returns', exact: true })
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

test('Our services and the making band: every word changed in the office and on the home page at once', async ({ page, browser }) => {
  await keepOfficeOffShop(page)
  try {
    // The shop as it reads to start with: delivery and returns as the settings have them, and help with size.
    const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
    await shop.goto('/')
    const band = servicesBand(shop)
    await expect(band.getByRole('heading', { level: 2, name: 'Delivery and returns' })).toBeVisible()
    await expect(band.getByRole('link', { name: /^Delivery / })).toContainText('Standard delivery is free on orders of ₹999 or more, and ₹79 below that.')
    await expect(band.getByRole('link', { name: /^Delivery / })).toHaveAttribute('href', '/help/delivery')
    await expect(band.getByRole('link', { name: /^Returns and exchanges/ })).toContainText('Free returns within 15\u00a0days of delivery, collected from your door.')
    await expect(band.getByRole('link', { name: /^Returns and exchanges/ })).toHaveAttribute('href', '/help/returns')
    await expect(band).toContainText('If you are between two sizes, ask us before you order and we will help you choose.')
    await expect(band.getByRole('link', { name: 'Chat with us on WhatsApp' })).toHaveAttribute('href', /^https:\/\/wa\.me\//)
    await expect(band.getByRole('link', { name: 'Book a fitting' })).toHaveCount(0)
    const making = shop.getByRole('region', { name: 'How our shirts are made' })
    await expect(making.getByRole('heading', { level: 3 }).first()).toHaveText('Cotton and linen only')

    await signIn(page, 'manager', PATH)
    const part = page.getByRole('region', { name: 'Our services' })
    await expect(part).toBeVisible()
    // Only its own words: no gifting or atelier band, no fitting link, no alterations or repairs rows.
    await expect(page.getByRole('region', { name: /gifting|atelier/i })).toHaveCount(0)
    await expect(part.getByRole('textbox', { name: /fitting/i })).toHaveCount(0)
    await expect(part.getByRole('group', { name: /alteration|repair/i })).toHaveCount(0)

    // The title is set in the house face, where amounts never go.
    const title = part.getByRole('textbox', { name: 'Title', exact: true })
    await title.fill('Delivery from ₹79')
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(part.getByText(/This is set in the house typeface, and amounts never are/).first()).toBeVisible()
    await title.fill('Delivery and returns')

    const delivery = part.getByRole('group', { name: 'The delivery row' })
    await delivery.getByRole('textbox', { name: 'Name' }).fill('Delivery to your door')
    await delivery.getByRole('textbox', { name: 'Line' }).fill('Standard delivery is {{deliveryCharges}}.')
    const returns = part.getByRole('group', { name: 'The returns row' })
    await returns.getByRole('textbox', { name: 'Name' }).fill('Returns from your door')
    await returns.getByRole('textbox', { name: 'Line' }).fill('We collect a return from your door within {{returnDays}} days.')
    await part.getByRole('textbox', { name: 'Help with size' }).fill('Ask us about your size before you order.')
    await part.getByRole('textbox', { name: 'The WhatsApp link’s words' }).fill('Write to us on WhatsApp')
    await page.getByRole('region', { name: 'The making band' }).getByRole('group', { name: 'The first fact' }).getByRole('textbox', { name: 'Heading' }).fill('Woven cotton and linen')
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(toast(page, /Our services: saved and on the shop now\./)).toBeVisible()

    // The home page, at once, with the amounts and days filled in from the policies.
    await shop.goto('/')
    const after = servicesBand(shop)
    await expect(after.getByRole('link', { name: /^Delivery to your door/ })).toContainText('Standard delivery is free on orders of ₹999 or more, and ₹79 below that.')
    await expect(after.getByRole('link', { name: /^Delivery to your door/ })).toHaveAttribute('href', '/help/delivery')
    await expect(after.getByRole('link', { name: /^Returns from your door/ })).toContainText('We collect a return from your door within 15 days.')
    await expect(after.getByRole('link', { name: /^Returns from your door/ })).toHaveAttribute('href', '/help/returns')
    await expect(after).toContainText('Ask us about your size before you order.')
    await expect(after.getByRole('link', { name: 'Write to us on WhatsApp' })).toHaveAttribute('href', /^https:\/\/wa\.me\//)
    await expect(shop.getByRole('region', { name: 'How our shirts are made' }).getByRole('heading', { level: 3 }).first()).toHaveText('Woven cotton and linen')
    const overflow = await shop.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(0)
    await shop.close()
  } finally {
    // Only when something was saved: the first version has nothing to restore.
    const [row] = await db<{ version: number; draft: unknown }[]>`select version, draft from site_documents where key = 'home.bands'`
    if (row && (row.version > 1 || row.draft)) await restoreStarting(browser)
  }
  const check = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
  await check.goto('/')
  await expect(servicesBand(check).getByRole('link', { name: /^Delivery / })).toContainText('Standard delivery is free on orders of ₹999 or more')
  await expect(check.getByRole('region', { name: 'How our shirts are made' }).getByRole('heading', { level: 3 }).first()).toHaveText('Cotton and linen only')
  await check.close()
})
