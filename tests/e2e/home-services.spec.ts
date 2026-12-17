import { expect, test, type Browser, type Page } from '@playwright/test'
import postgres from 'postgres'

/*
 * Our services, at the foot of the home page, in the browser at 1440 px (desktop) and 390 px
 * (phone), on a production build: every word of it is the bands document's (Site, Home pages, Our
 * services), so a manager changes the sentence (seen from 768 px), the WhatsApp link's words and
 * its row (seen on phones), publishes, and the home page shows the new words at once, the days
 * still following Settings, Policies; an amount in the sentence, set in the house face, is refused
 * beside it. The starting content is put back through the office. monocuff offers no fittings,
 * alterations or repairs and has no atelier or gifting season (MONOCUFF.md §8): the band and the
 * page around it offer none of them.
 */

const db = postgres(process.env.TEST_DATABASE_URL ?? 'postgres://tenter:tenter@127.0.0.1:5432/tenter_test', { max: 1 })
const PASSWORD = 'monocuff-office-2026'
const EMAIL = { owner: 'priya@monocuff.com', manager: 'arjun@monocuff.com' } as const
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

/** Our services as a visitor reads it at this width: the sentence and links from 768 px, the rows on phones. */
function servicesBand(page: Page) {
  return page.getByRole('region', { name: 'Our services', exact: true })
}

/** Words that offer what monocuff does not (MONOCUFF.md §8). */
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

test('Our services: every word changed in the office and on the home page at once', async ({ page, browser }, testInfo) => {
  const phone = testInfo.project.name === 'phone'
  await keepOfficeOffShop(page)
  try {
    // The shop as it reads to start with: help with size, and the delivery and returns row.
    const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
    await shop.goto('/')
    const band = servicesBand(shop)
    if (phone) {
      await expect(band.getByRole('heading', { level: 2, name: 'Our services' })).toBeVisible()
      await expect(band.getByRole('link', { name: /^Delivery and returns/ })).toContainText('Free delivery on orders of ₹999 or more. Free returns within 15 days, with doorstep pickup.')
      await expect(band.getByRole('link')).toHaveCount(1)
    } else {
      await expect(band).toContainText('If you are between two sizes, ask us before you order and we will help you choose.')
      await expect(band.getByRole('link', { name: 'Chat with us on WhatsApp' })).toHaveAttribute('href', /^https:\/\/wa\.me\//)
      await expect(band.getByRole('link', { name: 'Book a fitting' })).toHaveCount(0)
    }

    await signIn(page, 'manager', PATH)
    const part = page.getByRole('region', { name: 'Our services' })
    await expect(part).toBeVisible()
    const sentence = part.getByRole('textbox', { name: 'The sentence' })
    await expect(sentence).toHaveValue('If you are between two sizes, ask us before you order and we will help you choose.')
    // Only its own words: no gifting or atelier band, no fitting link, no alterations or repairs rows.
    await expect(page.getByRole('region', { name: /gifting|atelier/i })).toHaveCount(0)
    await expect(part.getByRole('textbox', { name: /fitting/i })).toHaveCount(0)
    await expect(part.getByRole('group', { name: /second row|third row/i })).toHaveCount(0)

    // The sentence is set in the house face, where amounts never go.
    await sentence.fill('Delivery from ₹79, and returns cost nothing across India.')
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(part.getByText(/This is set in the house typeface, and amounts never are/).first()).toBeVisible()

    await sentence.fill('Delivery and returns cost nothing across India, and you can return a shirt within {{returnDays}} days.')
    await part.getByRole('textbox', { name: 'The WhatsApp link’s words' }).fill('Write to us on WhatsApp')
    const row = part.getByRole('group', { name: 'The row' })
    await row.getByRole('textbox', { name: 'Name' }).fill('Returns from your door')
    await row.getByRole('textbox', { name: 'Line' }).fill('We collect a return from your door within {{returnDays}} days.')
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(toast(page, /Our services: saved and on the shop now\./)).toBeVisible()

    // The home page, at once, with the days filled in from the policies.
    for (const path of ['/']) {
      await shop.goto(path)
      const after = servicesBand(shop)
      if (phone) {
        await expect(after.getByRole('link', { name: /^Returns from your door/ })).toContainText('We collect a return from your door within 15 days.')
        await expect(after.getByRole('link', { name: /^Returns from your door/ })).toHaveAttribute('href', '/help/delivery')
      } else {
        await expect(after).toContainText('Delivery and returns cost nothing across India, and you can return a shirt within 15 days.')
        await expect(after.getByRole('link', { name: 'Write to us on WhatsApp' })).toHaveAttribute('href', /^https:\/\/wa\.me\//)
      }
      const overflow = await shop.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect(overflow).toBeLessThanOrEqual(0)
    }
    await shop.close()
  } finally {
    // Only when something was saved: the first version has nothing to restore.
    const [row] = await db<{ version: number; draft: unknown }[]>`select version, draft from site_documents where key = 'home.bands'`
    if (row && (row.version > 1 || row.draft)) await restoreStarting(browser)
  }
  const check = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
  await check.goto('/')
  if (phone) await expect(servicesBand(check).getByRole('link', { name: /^Delivery and returns/ })).toContainText('Free delivery on orders of ₹999 or more.')
  else await expect(servicesBand(check)).toContainText('If you are between two sizes, ask us before you order and we will help you choose.')
  await check.close()
})
