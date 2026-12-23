import { mkdtemp, rm, rmdir, readdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, test, type Browser, type Page } from './base'
import postgres from 'postgres'
import sharp from 'sharp'

/*
 * The site's content foundation in the browser, at 1440 px (desktop) and 390 px (phone): the
 * announcement changed in the office and seen on the shop at once, a word without a space broken at
 * the edge of a phone's line, the bar turned off and on, and its first version restored; a photograph
 * uploaded to the library, found and chosen in the photograph picker, and removed again; the grouped
 * navigation for each role, and an assistant who can see the site's screens but not change them. Every
 * test puts back what it changed, through the office (so the shop's cache follows), and the files it
 * uploaded.
 */

const db = postgres(process.env.TEST_DATABASE_URL ?? 'postgres://tenter:tenter@127.0.0.1:5432/tenter_test', { max: 1 })
const PASSWORD = 'stitchford-office-2026'
const EMAIL = { owner: 'priya@stitchford.com', manager: 'arjun@stitchford.com', assistant: 'neha@stitchford.com' } as const
/** The announcement's starting words as stored, its promise and days as facts, and as the shop shows them (STITCHFORD.md §5, §8). */
const STARTING = {
  text: '{{freeDeliveryPromise}}, and {{returnsPhrase}}.',
  shortText: '{{freeDeliveryPromise}}',
}
const STARTING_SHOWN = {
  text: 'Free delivery on orders of ₹999 or more, and free returns within 15 days.',
  shortText: 'Free delivery on orders of ₹999 or more',
}
const uploadedFiles: string[] = []

/**
 * The history's row for the starting content. The history lists the latest ten versions first: in a
 * whole run, after every spec's changes to the same screen, the starting version may be among the
 * older ones, shown with "Show all".
 */
async function startingVersion(page: Page) {
  const starting = page.getByRole('listitem').filter({ hasText: 'Starting content' })
  const showAll = page.getByRole('button', { name: /^Show all \d+ versions$/ })
  await expect(starting.or(showAll).first()).toBeVisible()
  if (!(await starting.count())) await showAll.click()
  return starting
}

test.beforeEach(async () => {
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
})

test.afterAll(async ({ browser }) => {
  // A test that stopped half way leaves the announcement changed: put it back through the office.
  const [row] = await db<{ published: { on: boolean; text: string } }[]>`select published from site_documents where key = 'settings.announcement'`
  if (row && (row.published.text !== STARTING.text || !row.published.on)) await restoreAnnouncement(browser)
  const leftover = await db<{ url: string }[]>`select url from media where name like 'E2E %'`
  await db`delete from media where name like 'E2E %'`
  for (const url of [...uploadedFiles, ...leftover.map((r) => r.url)]) await removeUpload(url)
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

/** A confirmation in the toast region (the words are also in a live region for screen readers). */
function toast(page: Page, text: string | RegExp) {
  return page.getByRole('region', { name: 'Notifications' }).getByText(text)
}

async function removeUpload(url: string) {
  if (!/^\/uploads\/site\/\d{4}\/[a-z0-9-]+\.jpg$/.test(url)) return
  const file = join(process.cwd(), 'public', url)
  await rm(file, { force: true })
  if (!(await readdir(dirname(file)).catch(() => ['?'])).length) await rmdir(dirname(file)).catch(() => {})
}

async function restoreAnnouncement(browser: Browser) {
  const context = await browser.newContext()
  const page = await context.newPage()
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
  await signIn(page, 'owner', '/admin/site/announcement')
  await (await startingVersion(page)).getByRole('button', { name: 'Restore' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Restore version 1' }).click()
  await expect(toast(page, /version 1 restored/)).toBeVisible()
  await context.close()
}

/** The usual announcement's part of its screen; the one for certain days has the same fields. */
const usual = (page: Page) => page.getByRole('region', { name: 'Usual announcement' })

/** The announcement as a customer sees it: the long line from 768 px, the short one on phones. */
function shopLine(page: Page, isPhone: boolean, words: { text: string; shortText: string }) {
  return page.locator('header').getByText(isPhone ? words.shortText : words.text, { exact: true })
}

test('the announcement: changed in the office, seen on the shop at once, never wider than a phone, turned off and on, and restored', async ({ page, browser }, testInfo) => {
  const isPhone = testInfo.project.name === 'phone'
  const changed = { text: 'Free delivery on every shirt this week, anywhere in India.', shortText: 'Free delivery this week' }

  await signIn(page, 'manager', '/admin/site/announcement')
  await expect(page.getByRole('heading', { level: 1, name: 'Announcement' })).toBeVisible()
  await expect(page.getByText('The announcement bar at the top of the shop’s pages, every day or for certain days.')).toBeVisible()
  await expect(page.getByRole('link', { name: /View in shop/ })).toHaveAttribute('href', '/')

  await usual(page).getByLabel('Full text').fill(changed.text)
  await usual(page).getByLabel('Short text for phones').fill(changed.shortText)
  await expect(page.getByText('Unsaved changes.', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(toast(page, 'Announcement saved.')).toBeVisible()
  await expect(page.getByText(/Last changed today at .* by Arjun Shah\./)).toBeVisible()

  const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
  await shop.goto('/')
  await expect(shopLine(shop, isPhone, changed)).toBeVisible()

  // One long word breaks at the edge of a phone's line, in the bar and in the office's preview of it.
  const long = { ...changed, shortText: 'Handwoven'.repeat(6) }
  await usual(page).getByLabel('Short text for phones').fill(long.shortText)
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(page.getByText('Unsaved changes.', { exact: false })).toHaveCount(0)
  const size = page.viewportSize()!
  for (const screen of [page, shop]) await screen.setViewportSize({ width: 320, height: 640 })
  await shop.goto('/')
  await expect(shopLine(shop, true, long)).toBeVisible()
  for (const screen of [page, shop]) {
    expect(await screen.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    await screen.setViewportSize(size)
  }

  // Off: no line above the header at all.
  const openNow = page.getByRole('listitem').filter({ hasText: 'In the shop' })
  const before = (await openNow.textContent()) ?? ''
  await page.getByRole('switch', { name: 'Show the usual announcement' }).click()
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(openNow).not.toHaveText(before)
  await expect(page.getByText('Unsaved changes.', { exact: false })).toHaveCount(0)
  await expect(page.getByText('The usual announcement is hidden, so no announcement is shown.')).toBeVisible()
  await shop.goto('/help/delivery')
  await expect(shop.locator('header').getByText(long.shortText)).toHaveCount(0)
  await expect(shop.locator('header').getByText(long.text)).toHaveCount(0)

  // A fact that does not exist is refused beside its field, and nothing is saved.
  await page.getByRole('switch', { name: 'Show the usual announcement' }).click()
  await usual(page).getByLabel('Full text').fill('Returns within {{returnDay}} days of delivery.')
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(page.getByRole('alert').filter({ hasText: '“returnDay” is not recognised' })).toBeVisible()
  await expect(usual(page).getByLabel('Full text')).toBeFocused()

  // Back to the starting words from the history.
  await (await startingVersion(page)).getByRole('button', { name: 'Restore' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Restore version 1' }).click()
  await expect(toast(page, /version 1 restored\./)).toBeVisible()
  await expect(usual(page).getByLabel('Full text')).toHaveValue(STARTING.text)
  await shop.goto('/')
  await expect(shopLine(shop, isPhone, STARTING_SHOWN)).toBeVisible()

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
  await shop.close()
})

test('two editors: the second save over a newer version is refused, saying who saved first', async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name === 'phone', 'Once is enough: the refusal is the same at every width.')
  const priya = await browser.newPage()
  const arjun = await browser.newPage()
  await signIn(priya, 'owner', '/admin/site/announcement')
  await signIn(arjun, 'manager', '/admin/site/announcement')

  await usual(priya).getByLabel('Short text for phones').fill('Free size exchanges on every order')
  await priya.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(toast(priya, 'Announcement saved.')).toBeVisible()

  await usual(arjun).getByLabel('Short text for phones').fill('Find your size in a minute')
  await arjun.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(arjun.getByText(/Priya Nair saved this at .*\. Open the latest version to see their changes\./)).toBeVisible()
  await expect(usual(arjun).getByLabel('Short text for phones')).toHaveValue('Find your size in a minute')
  await arjun.getByRole('button', { name: 'Open latest version' }).click()
  await expect(usual(arjun).getByLabel('Short text for phones')).toHaveValue('Free size exchanges on every order')

  await (await startingVersion(priya)).getByRole('button', { name: 'Restore' }).click()
  await priya.getByRole('dialog').getByRole('button', { name: 'Restore version 1' }).click()
  await expect(toast(priya, /version 1 restored/)).toBeVisible()
  await priya.close()
  await arjun.close()
})

test('photographs: uploaded to the library, chosen in the photograph picker, and removed once unused', async ({ page }, testInfo) => {
  const name = `E2E cuff close-up ${testInfo.project.name}`
  const folder = await mkdtemp(join(tmpdir(), 'stitchford-e2e-photo-'))
  const file = join(folder, 'cuff-close-up.jpg')
  const second = join(folder, 'cuff-open.jpg')
  await writeFile(file, await sharp({ create: { width: 2400, height: 1600, channels: 3, background: { r: 120, g: 110, b: 96 } } }).jpeg().toBuffer())
  await writeFile(second, await sharp({ create: { width: 1800, height: 1800, channels: 3, background: { r: 200, g: 205, b: 210 } } }).jpeg().toBuffer())

  try {
    await signIn(page, 'manager', '/admin/site/photographs')
    await expect(page.getByRole('heading', { level: 1, name: 'Photographs' })).toBeVisible()
    // Two at once, each with its name and description after it is uploaded.
    await page.getByLabel('Photographs to upload').setInputFiles([file, second])
    await expect(page.getByLabel('Name', { exact: true })).toHaveCount(2)
    await page.getByLabel('Name', { exact: true }).first().fill(name)
    await page.getByLabel('Description', { exact: true }).first().fill('The cuff of a sky blue Oxford shirt, its button done up, on a table by the window.')
    await page.getByLabel('Name', { exact: true }).last().fill(`${name}, open`)
    await page.getByLabel('Description', { exact: true }).last().fill('The same cuff, its button undone.')
    await page.getByRole('button', { name: 'Save details' }).click()
    await expect(page.getByRole('link', { name })).toHaveCount(2)
    const added = await db<{ name: string; url: string; width: number }[]>`select name, url, width from media where name like ${`${name}%`} order by name`
    expect(added.map((photo) => [photo.name, photo.width])).toEqual([[name, 2000], [`${name}, open`, 1800]])
    uploadedFiles.push(...added.map((photo) => photo.url))

    // Found by the library's search.
    await page.getByLabel('Search').fill('cuff close-up')
    await page.getByRole('button', { name: 'Apply filters' }).click()
    await expect(page.getByText(/^2 photographs match\.$/)).toBeVisible()

    // Chosen in an editor's photograph picker (the style guide's, on this local test build).
    await page.goto('/styleguide/admin')
    const picker = page.getByRole('group', { name: 'Hero photograph' })
    await picker.getByRole('button', { name: 'Change photograph' }).click()
    const panel = page.getByRole('dialog', { name: 'Change photograph' })
    await panel.getByLabel('Search photographs').fill('cuff close-up')
    await panel.getByRole('button', { name: new RegExp(`${name}(?!, open)`) }).click()
    await expect(panel).toBeHidden()
    await expect(picker.getByLabel('Description')).toBeFocused()
    await expect(picker.getByLabel('Description')).toHaveValue('The cuff of a sky blue Oxford shirt, its button done up, on a table by the window.')

    // Not used anywhere, so it can be removed.
    for (const each of [`${name}, open`, name]) {
      await page.goto('/admin/site/photographs')
      await page.getByRole('link', { name: each }).click()
      await expect(page).toHaveURL(/\/admin\/site\/photographs\/\d+$/)
      await expect(page.getByRole('heading', { level: 1, name: each, exact: true })).toBeVisible()
      await expect(page.getByText('Not in use.').filter({ visible: true })).toHaveCount(1)
      await page.getByRole('button', { name: 'Remove photograph' }).click()
      await page.getByRole('dialog').getByRole('button', { name: 'Remove photograph' }).click()
      await expect(page).toHaveURL(/\/admin\/site\/photographs$/)
      await expect(page.getByRole('link', { name: each })).toHaveCount(0)
    }
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
})

test('the navigation is grouped, and each role sees what it may open', async ({ page }) => {
  await signIn(page, 'assistant', '/admin/site')
  await expect(page.getByRole('heading', { level: 1, name: 'Site' })).toBeVisible()
  const nav = page.getByRole('navigation', { name: 'Stitchford office' })
  // The names of the four groups, and the sections of the one in use.
  for (const label of ['Shop', 'Catalogue', 'Site', 'Settings', 'Home page', 'Announcement', 'Photographs']) await expect(nav.getByRole('link', { name: label, exact: true })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Site', exact: true })).toHaveAttribute('aria-current', 'page')
  await expect(nav.getByRole('link', { name: 'Orders' })).toHaveCount(0)
  await nav.getByRole('link', { name: 'Settings', exact: true }).click()
  await expect(nav.getByRole('link', { name: 'Store details', exact: true })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Announcement' })).toHaveCount(0)
  await expect(nav.getByRole('link', { name: 'Staff' })).toHaveCount(0)
  await nav.getByRole('link', { name: 'Shop', exact: true }).click()
  await expect(nav.getByRole('link', { name: 'Overview', exact: true })).toHaveAttribute('aria-current', 'page')
  await expect(nav.getByRole('link', { name: 'Newsletter' })).toHaveCount(0)

  // An assistant reads the announcement but cannot change it.
  await page.goto('/admin/site/announcement')
  await expect(page.getByText('You can view the announcement. Only managers and owners can edit it.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save changes', exact: true })).toHaveCount(0)
  await expect(usual(page).getByLabel('Full text')).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Restore' })).toHaveCount(0)

  // Settings are open to every role to read; the newsletter is not.
  await page.goto('/admin/settings/policies')
  await expect(page.getByRole('heading', { level: 1, name: 'Policies' })).toBeVisible()
  await page.goto('/admin/newsletter')
  await expect(page).toHaveURL(/\/admin\/no-access/)

  // The shop's existing sections keep their addresses.
  for (const path of ['/admin/orders', '/admin/returns', '/admin/products', '/admin/stock', '/admin/customers', '/admin/messages']) {
    const response = await page.goto(path)
    expect(response?.status(), path).toBe(200)
  }
})

test('a manager sees the newsletter but not staff; an owner sees both', async ({ page }) => {
  await signIn(page, 'manager', '/admin')
  const nav = page.getByRole('navigation', { name: 'Stitchford office' })
  await expect(nav.getByRole('link', { name: 'Newsletter' })).toBeVisible()
  await page.goto('/admin/settings/store')
  await expect(page.getByRole('heading', { level: 1, name: 'Store details' })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Appearance' })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Staff' })).toHaveCount(0)

  await page.context().clearCookies()
  await signIn(page, 'owner', '/admin/settings')
  await expect(nav.getByRole('link', { name: 'Staff' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Contact and legal' }).first()).toBeVisible()
})

test('a staff-only preview shows a page’s draft in the shop’s frame, marked Preview and kept out of search engines', async ({ page }) => {
  const [delivery] = await db<{ id: number; published: { title: string; intro: string } }[]>`select id, published from content_pages where href = '/help/delivery'`
  const draft = { ...delivery!.published, title: 'Delivery and collection', intro: 'Delivery is free on every order. A draft line staff are still writing.' }
  await db`update content_pages set draft = ${db.json(draft)} where id = ${delivery!.id}`
  try {
    // Customers never see it: a visitor is asked to sign in as staff.
    await page.goto(`/admin/preview/pages/${delivery!.id}`)
    await expect(page).toHaveURL(/\/admin\/sign-in/)

    await signIn(page, 'assistant', `/admin/preview/pages/${delivery!.id}`)
    const band = page.getByRole('region', { name: 'Preview' })
    await expect(band.getByText('You are viewing the draft of Delivery and collection. Customers cannot see it until it is published.')).toBeVisible()
    await expect(page.getByRole('heading', { level: 1, name: 'Delivery and collection' })).toBeVisible()
    await expect(page.getByText('A draft line staff are still writing.')).toBeVisible()
    // Facts are filled in from the settings now.
    await expect(page.getByText(/\{\{/)).toHaveCount(0)
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/)

    // The shop still shows what is published.
    await page.goto('/help/delivery')
    await expect(page.getByRole('heading', { level: 1, name: 'Delivery', exact: true })).toBeVisible()
    await expect(page.getByText('A draft line staff are still writing.')).toHaveCount(0)
  } finally {
    await db`update content_pages set draft = null where id = ${delivery!.id}`
  }
})
