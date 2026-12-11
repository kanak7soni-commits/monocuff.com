import { expect, test, type Browser, type Page } from '@playwright/test'
import postgres from 'postgres'

/*
 * Our services, at the foot of the home page, in the browser at 1440 px (desktop) and 390 px
 * (phone), on a production build: every word of it is the bands document's (Site, Home pages,
 * Gifting and atelier bands), so a manager changes the sentence (seen from 768 px), the WhatsApp
 * link's words and the repairs row (seen on phones), publishes, and the home page shows the new
 * words at once, the days still following Settings, Policies; an amount in the sentence, set in the
 * house serif, is refused beside it. The starting content is put back through the office.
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

test('Our services: every word changed in the office and on the home page at once', async ({ page, browser }, testInfo) => {
  const phone = testInfo.project.name === 'phone'
  await keepOfficeOffShop(page)
  try {
    // The shop as it has always read.
    const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
    await shop.goto('/')
    const band = servicesBand(shop)
    if (phone) {
      await expect(band.getByRole('heading', { level: 2, name: 'Our services' })).toBeVisible()
      await expect(band.getByRole('link', { name: /^Repairs/ })).toContainText('For everything we make, for as long as you own it.')
    } else {
      await expect(band).toContainText('Returns are complimentary across India, as are sleeve and hem alterations within 30 days. We repair what we make for as long as you wear it.')
      await expect(band.getByRole('link', { name: 'Chat with a client advisor on WhatsApp' })).toHaveAttribute('href', /^https:\/\/wa\.me\//)
    }

    await signIn(page, 'manager', PATH)
    const part = page.getByRole('region', { name: 'Our services' })
    await expect(part).toBeVisible()
    const sentence = part.getByRole('textbox', { name: 'The sentence' })
    await expect(sentence).toHaveValue(/within \{\{alterationDays\}\}\s+days/)

    // The sentence is set in the house face, where amounts never go.
    await sentence.fill('Alterations from ₹500, and delivery and returns cost nothing across India.')
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(part.getByText(/This is set in the house typeface, and amounts never are/).first()).toBeVisible()

    await sentence.fill('Delivery and returns cost nothing across India, and sleeve and hem alterations are complimentary within {{alterationDays}} days.')
    await part.getByRole('textbox', { name: 'The WhatsApp link’s words' }).fill('Write to a client advisor on WhatsApp')
    const repairs = part.getByRole('group', { name: 'The third row' })
    await repairs.getByRole('textbox', { name: 'Name' }).fill('Repairs for life')
    await repairs.getByRole('textbox', { name: 'Line' }).fill('We mend what we make, for as long as it lasts.')
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(toast(page, /Gifting and atelier bands: saved and on the shop now\./)).toBeVisible()

    // The home page, at once, with the days filled in from the policies.
    for (const path of ['/']) {
      await shop.goto(path)
      const after = servicesBand(shop)
      if (phone) {
        await expect(after.getByRole('link', { name: /^Repairs for life/ })).toContainText('We mend what we make, for as long as it lasts.')
        await expect(after.getByRole('link', { name: /^Repairs for life/ })).toHaveAttribute('href', '/services/fittings#repairs')
        // Free delivery from ₹999 and 15 days to return (MONOCUFF.md §5), filled in from the policies.
        await expect(after.getByRole('link', { name: /^Delivery and returns/ })).toContainText('Free delivery on orders of ₹999 or more. Free returns within 15 days, with doorstep pickup.')
      } else {
        await expect(after).toContainText('Delivery and returns cost nothing across India, and sleeve and hem alterations are complimentary within 30 days.')
        await expect(after.getByRole('link', { name: 'Write to a client advisor on WhatsApp' })).toHaveAttribute('href', /^https:\/\/wa\.me\//)
        await expect(after.getByRole('link', { name: 'Book a fitting' })).toHaveAttribute('href', '/services/fittings')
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
  if (phone) await expect(servicesBand(check).getByRole('link', { name: /^Repairs/ })).toContainText('For everything we make, for as long as you own it.')
  else await expect(servicesBand(check)).toContainText('We repair what we make for as long as you wear it.')
  await check.close()
})
