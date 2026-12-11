import { expect, test, type Browser, type Locator, type Page } from '@playwright/test'
import postgres from 'postgres'

/*
 * Site, Home pages and Site, Collections in the browser, at 1440 px (desktop) and 390 px (phone), on
 * a production build: the home page's headline and its chalk-marked word changed in a draft,
 * previewed in the shop's own page while the shop stays as it was, then published onto /; a journal
 * story published in the office leading the home page's journal band at once; a collection's
 * introduction and its shop-the-look row changed and followed by /men/denim-shirts; the gifts list
 * left with one gift, and the band drawn as two halves (one above the other on phones); an
 * assistant reads the editors but cannot change them. Every test puts back what it changed through
 * the office (the "Starting content" version restored and published), so the shop's cache follows
 * and the other specs see the starting content.
 */

const db = postgres(process.env.TEST_DATABASE_URL ?? 'postgres://tenter:tenter@127.0.0.1:5432/tenter_test', { max: 1 })
const PASSWORD = 'monocuff-office-2026'
const EMAIL = { owner: 'priya@monocuff.com', manager: 'arjun@monocuff.com', assistant: 'neha@monocuff.com' } as const
const STORY_PREFIX = 'a-shirt-for-the-monsoon-'

test.beforeEach(async () => {
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
})

test.afterAll(async ({ browser }) => {
  // A test that stopped half way leaves things behind: put them back.
  for (const [key, path] of [
    ['home.men', '/admin/site/home/men'],
    ['collections', '/admin/site/collections/men/denim-shirts'],
  ] as const) {
    const [row] = await db<{ version: number }[]>`select version from site_documents where key = ${key}`
    if (row && row.version > 1) await restoreStarting(browser, path)
  }
  const [category] = await db<{ id: number }[]>`select id from categories where slug like 'kurta-shirts-%'`
  if (category) await removeCategory(browser, category.id)
  const left = await db<{ id: number; status: string }[]>`select id, status from journal_stories where slug like ${`${STORY_PREFIX}%`}`
  for (const story of left) await removeStory(browser, story.id, story.status === 'published')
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

/** A confirmation in the toast region; the newest when the same words show twice. */
function toast(page: Page, text: string | RegExp) {
  return page.getByRole('region', { name: 'Notifications' }).getByText(text).last()
}

/** Restores an editor's first version ("Starting content") through the office and publishes it, so the shop shows the starting content again. */
async function restoreStarting(browser: Browser, path: string) {
  const context = await browser.newContext()
  const page = await context.newPage()
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
  await signIn(page, 'owner', path)
  // A long history shows its latest ten versions first.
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

/** Takes a story off the journal (when it is on it) and removes it, through the office. */
async function removeStory(browser: Browser, id: number, published: boolean) {
  const context = await browser.newContext()
  const page = await context.newPage()
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
  await signIn(page, 'manager', `/admin/site/journal/${id}`)
  const takeOff = page.getByRole('region', { name: 'Take the story off the journal' })
  if (published) {
    await takeOff.getByRole('button', { name: 'Take off the journal' }).click()
    await page.getByRole('dialog', { name: /off the journal\?$/ }).getByRole('button', { name: 'Take it off the journal' }).click()
    await expect(toast(page, 'The story is off the journal. Its words are kept as a draft.')).toBeVisible()
  }
  await takeOff.getByRole('button', { name: 'Remove the story' }).click()
  await page.getByRole('dialog', { name: /^Remove / }).getByRole('button', { name: 'Remove the story' }).click()
  await expect(page).toHaveURL(/\/admin\/site\/journal$/)
  await context.close()
}

/** Removes a category through the office (it holds no products). */
async function removeCategory(browser: Browser, id: number) {
  const context = await browser.newContext()
  const page = await context.newPage()
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
  await signIn(page, 'manager', `/admin/categories/${id}`)
  await page.getByRole('button', { name: 'Remove category' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /^Remove / }).click()
  await expect(page).toHaveURL(/\/admin\/categories$/)
  await context.close()
}

/**
 * Keeps the office page from loading shop pages (its links to the shop are prefetched), so the
 * shop's first visit after a publish is the test's own: the change must show on that visit.
 */
async function keepOfficeOffShop(page: Page) {
  await page.route((url) => url.pathname === '/' || /^\/(men|journal|products|fabrics|search)(\/|$)/.test(url.pathname), (route) => route.abort())
}

/** No sideways scrolling at this width. */
async function expectNoOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
}

/** The word under the tailor's chalk mark in a headline (the mark is drawn beside the word). */
function chalkWord(heading: Locator) {
  return heading.locator('span:has(svg)')
}

test('the home page’s headline and chalk word: a draft, previewed, the shop unchanged, then published', async ({ page, browser }) => {
  await keepOfficeOffShop(page)
  try {
    await signIn(page, 'manager', '/admin/site/home')
    await expect(page.getByRole('heading', { level: 1, name: 'Home pages' })).toBeVisible()
    await page.getByRole('link', { name: 'Home page', exact: true }).click()
    await expect(page).toHaveURL(/\/admin\/site\/home\/men$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Home page' })).toBeVisible()
    await expect(page.getByRole('link', { name: /View on the shop/ })).toHaveAttribute('href', '/')

    // The chalk word is chosen from the headline's words; a word no longer there is pointed out.
    const chalk = page.getByRole('group', { name: 'The word with the chalk mark' })
    await expect(chalk.getByRole('radio', { name: 'Shirts', exact: true })).toBeChecked()
    await page.getByRole('textbox', { name: 'Headline', exact: true }).fill('Cotton for the heat and for work')
    await expect(chalk.getByText('“Shirts” is no longer in the headline. Choose the word to mark again.')).toBeVisible()
    // Each word is a radio button drawn as the word itself: press the word.
    await chalk.locator('label').filter({ hasText: /^heat$/ }).click()
    await expect(chalk.getByRole('radio', { name: 'heat', exact: true })).toBeChecked()
    await expect(chalk.getByRole('alert')).toHaveCount(0)
    await expectNoOverflow(page)

    await page.getByRole('button', { name: 'Save draft' }).click()
    await expect(toast(page, 'Home page: draft saved. It is not on the shop until you publish it.')).toBeVisible()

    // The shop is as it was.
    const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
    await shop.goto('/')
    const shopTitle = shop.getByRole('heading', { level: 1 })
    await expect(shopTitle).toHaveText('Shirts for every day')
    await expect(chalkWord(shopTitle)).toHaveText('Shirts')

    // The preview: the real home page with the draft, for staff only.
    await expect(page.getByRole('link', { name: /Preview/ })).toHaveAttribute('href', '/admin/preview/home/men')
    const preview = await page.context().newPage()
    await preview.setViewportSize(page.viewportSize() ?? { width: 1440, height: 900 })
    await preview.goto('/admin/preview/home/men')
    await expect(preview.getByRole('region', { name: 'Preview' }).getByText('This is the draft of the home page, as customers will see it once it is published.', { exact: false })).toBeVisible()
    const previewTitle = preview.getByRole('heading', { level: 1 })
    await expect(previewTitle).toHaveText('Cotton for the heat and for work')
    await expect(chalkWord(previewTitle)).toHaveText('heat')
    await expect(preview.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/)
    await preview.close()

    // Published: on / at once.
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(toast(page, 'Home page: saved and on the shop now.')).toBeVisible()
    await shop.goto('/')
    await expect(shopTitle).toHaveText('Cotton for the heat and for work')
    await expect(chalkWord(shopTitle)).toHaveText('heat')
    await expectNoOverflow(shop)
    await shop.close()
  } finally {
    await restoreStarting(browser, '/admin/site/home/men')
  }
  const check = await browser.newPage()
  await check.goto('/')
  await expect(check.getByRole('heading', { level: 1 })).toHaveText('Shirts for every day')
  await check.close()
})

test('a journal story published in the office leads the home page’s journal band at once', async ({ page, browser }, testInfo) => {
  const slug = `${STORY_PREFIX}${testInfo.project.name}`
  const title = 'A shirt for the monsoon'
  // A draft written by a colleague (a copy of a story's words with its own title and the newest date).
  const [source] = await db<{ published: Record<string, unknown> }[]>`select published from journal_stories where slug = 'wool-that-lasts'`
  const draft = { ...source!.published, title, side: 'men', date: '2026-10-30' }
  const [row] = await db<{ id: number }[]>`
    insert into journal_stories (slug, draft, status, version, story_date)
    values (${slug}, ${db.json(draft as never)}, 'draft', 1, '2026-10-30') returning id`
  let published = false
  await keepOfficeOffShop(page)
  try {
    const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
    await shop.goto('/')
    const band = shop.getByRole('region', { name: 'From the journal' })
    await expect(band.getByRole('heading', { level: 3 }).first()).toHaveText('Notes from the cutting table: making the Reading Coat')
    await expect(band.getByRole('link', { name: title, exact: true })).toHaveCount(0)

    await signIn(page, 'manager', `/admin/site/journal/${row!.id}`)
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(toast(page, 'The story is saved and on the journal now.')).toBeVisible()
    published = true

    // The newest story leads; the three newest of the rest follow.
    await shop.goto('/')
    await expect(band.getByRole('heading', { level: 3 }).first()).toHaveText(title)
    await expect(band.getByRole('heading', { level: 3 })).toHaveText([title, 'Notes from the cutting table: making the Reading Coat', 'Wool that lasts: brushing, airing and storing a coat through the monsoon', 'What happens at a fitting'])
    await band.getByRole('link', { name: title, exact: true }).first().click()
    await expect(shop).toHaveURL(new RegExp(`/journal/${slug}$`))
    await shop.close()

    // The home page's editor offers it to the band, and says what the band shows now.
    await page.goto('/admin/site/home/men')
    await expect(page.getByText(`On the shop now: “${title}” leads, then`)).toBeVisible()
  } finally {
    await removeStory(browser, row!.id, published)
  }
  const check = await browser.newPage()
  await check.goto('/')
  await expect(check.getByRole('region', { name: 'From the journal' }).getByRole('heading', { level: 3 }).first()).toHaveText('Notes from the cutting table: making the Reading Coat')
  await check.close()
})

test('a collection’s introduction and shop-the-look row: changed, previewed and followed by the shop', async ({ page, browser }, testInfo) => {
  const intro = 'Indigo denim and a lighter chambray, both woven in India and washed soft before they are cut. Each shirt fades in its own way with wear.'
  // Phones show a collection's heading without its introduction (the editor says so): there it is checked in the page.
  const introShows = (where: Page) =>
    testInfo.project.name === 'phone' ? expect(where.getByText(intro)).toHaveCount(1) : expect(where.getByText(intro)).toBeVisible()
  await keepOfficeOffShop(page)
  try {
    await signIn(page, 'manager', '/admin/site/collections')
    await expect(page.getByRole('heading', { level: 1, name: 'Collections' })).toBeVisible()
    await page.getByRole('link', { name: 'Denim shirts' }).first().click()
    await expect(page).toHaveURL(/\/admin\/site\/collections\/men\/denim-shirts$/)
    await expect(page.getByRole('link', { name: /View on the shop/ })).toHaveAttribute('href', '/men/denim-shirts')

    await page.getByRole('textbox', { name: /^Words beside the heading/ }).fill(intro)
    await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Denim for the weekend')
    await page.getByRole('textbox', { name: 'Caption', exact: true }).fill('The Denim Shirt in indigo, beside the Chambray Shirt.')
    await expectNoOverflow(page)
    await page.getByRole('button', { name: 'Save draft' }).click()
    await expect(toast(page, 'Collections: draft saved. It is not on the shop until you publish it.')).toBeVisible()

    const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
    await shop.goto('/men/denim-shirts')
    await expect(shop.getByText(intro)).toHaveCount(0)
    await expect(shop.getByRole('heading', { name: 'Denim, dark and light', exact: true }).first()).toBeVisible()

    const preview = await page.context().newPage()
    await preview.setViewportSize(page.viewportSize() ?? { width: 1440, height: 900 })
    await preview.goto('/admin/preview/collections/men/denim-shirts')
    await introShows(preview)
    await expect(preview.getByRole('heading', { name: 'Denim for the weekend', exact: true }).first()).toBeVisible()
    await preview.close()

    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(toast(page, 'Collections: saved and on the shop now.')).toBeVisible()
    await shop.goto('/men/denim-shirts')
    await introShows(shop)
    await expect(shop.getByRole('heading', { name: 'Denim for the weekend', exact: true }).first()).toBeVisible()
    // The row is placed once for phones and once for wider screens: the one this width shows.
    await expect(shop.getByText('The Denim Shirt in indigo, beside the Chambray Shirt.').filter({ visible: true })).toHaveCount(1)
    await expectNoOverflow(shop)
    await shop.close()
  } finally {
    await restoreStarting(browser, '/admin/site/collections/men/denim-shirts')
  }
  const check = await browser.newPage()
  await check.goto('/men/denim-shirts')
  await expect(check.getByRole('heading', { name: 'Denim, dark and light', exact: true }).first()).toBeVisible()
  await check.close()
})

test('the gifts band: two gifts in two halves, one gift beside its words, and never a gift card', async ({ page, browser }, testInfo) => {
  const isPhone = testInfo.project.name === 'phone'
  await keepOfficeOffShop(page)
  try {
    // As the shop starts: two gifts on sale, in two halves of the row (one above the other on
    // phones), and no gift card beside them (MONOCUFF.md §5).
    const start = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
    await start.goto('/')
    const startBand = start.getByRole('list', { name: 'Diwali gifts' })
    await startBand.scrollIntoViewIfNeeded()
    await expect(startBand.locator(':scope > li')).toHaveCount(2)
    await expect(start.getByRole('link', { name: /Gift cards?/ })).toHaveCount(0)
    const [first, second] = await Promise.all([startBand.locator(':scope > li').nth(0).boundingBox(), startBand.locator(':scope > li').nth(1).boundingBox()])
    const list = (await startBand.boundingBox())!
    if (isPhone) {
      // Each full width, the second under the first.
      expect(Math.abs(first!.width - list.width)).toBeLessThanOrEqual(1)
      expect(Math.abs(second!.width - list.width)).toBeLessThanOrEqual(1)
      expect(second!.y).toBeGreaterThan(first!.y + first!.height - 1)
    } else {
      // Two equal halves of the row, side by side.
      expect(Math.abs(first!.width - second!.width)).toBeLessThanOrEqual(1)
      expect(Math.abs(first!.y - second!.y)).toBeLessThanOrEqual(1)
      expect(first!.width).toBeGreaterThan(list.width * 0.45)
      expect(second!.x).toBeGreaterThan(first!.x + first!.width)
    }
    await start.close()

    // One gift left: beside the band's words from 768 px, under them on phones.
    await signIn(page, 'manager', '/admin/site/home/men')
    const gifts = page.getByRole('group', { name: 'Gifts, in order' })
    await expect(page.getByText('The band shows the first two on sale.')).toBeVisible()
    await gifts.getByRole('button', { name: 'Remove The Cuban Collar Shirt' }).click()
    await expect(page.getByText(/^On the shop now: the Chambray Shirt\.$/i)).toBeVisible()
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(toast(page, 'Home page: saved and on the shop now.')).toBeVisible()

    const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
    await shop.goto('/')
    const band = shop.getByRole('list', { name: 'Diwali gifts' })
    await band.scrollIntoViewIfNeeded()
    await expect(band.locator(':scope > li')).toHaveCount(1)
    await expect(band.getByRole('link', { name: /The Chambray Shirt/ }).first()).toBeVisible()
    const title = (await shop.getByRole('heading', { level: 2, name: 'Diwali gifts' }).boundingBox())!
    const gift = (await band.locator(':scope > li').first().boundingBox())!
    if (isPhone) expect(gift.y).toBeGreaterThan(title.y + title.height - 1)
    else expect(gift.x).toBeGreaterThan(title.x + title.width)
    // The row under Shop by category still leads to the band, from the gift's price.
    await expect(shop.getByRole('link', { name: /^Diwali gifts\s+From ₹/ }).first()).toBeVisible()
    await expect(shop.getByRole('link', { name: /Gift cards?/ })).toHaveCount(0)
    await expectNoOverflow(shop)
    await shop.close()
  } finally {
    await restoreStarting(browser, '/admin/site/home/men')
  }
})

test('an assistant reads the home pages and collection words but cannot change them', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'phone', 'Once is enough: the permission is checked on the server, whatever the width.')
  await signIn(page, 'assistant', '/admin/site/home/men')
  await expect(page.getByText('You can see the home pages but not change them. Managers and owners can.')).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Headline', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Publish', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Save draft' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Restore' })).toHaveCount(0)

  await page.goto('/admin/site/home/bands')
  await expect(page.getByText('You can see the home pages but not change them. Managers and owners can.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Publish', exact: true })).toHaveCount(0)

  await page.goto('/admin/site/collections/men/denim-shirts')
  await expect(page.getByText('You can see the collection words but not change them. Managers and owners can.')).toBeVisible()
  await expect(page.getByRole('textbox', { name: /^Words beside the heading/ })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Publish', exact: true })).toHaveCount(0)
})

test('the words of an empty collection: changed with the collections’ shared words, and shown by a new category with nothing in it', async ({ page, browser }, testInfo) => {
  await keepOfficeOffShop(page)
  const slug = `kurta-shirts-${testInfo.project.name}`
  const heading = 'Arriving this season'
  try {
    // A category with nothing in it yet, off the menu.
    await signIn(page, 'manager', '/admin/categories/new')
    await page.getByRole('textbox', { name: 'Name' }).fill('Kurta shirts')
    await page.getByRole('textbox', { name: 'Address' }).fill(slug)
    // The box is drawn over the field by its label, so the label is what a person presses.
    await page.getByText('Add to the menu', { exact: true }).click()
    await expect(page.getByRole('checkbox', { name: /Add to the menu/ })).not.toBeChecked()
    await page.getByRole('button', { name: 'Add category' }).click()
    await expect(page).toHaveURL(/\/admin\/categories\/\d+$/)

    const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
    await shop.goto(`/men/${slug}`)
    await expect(shop.getByText('Nothing here at the moment')).toBeVisible()
    await expect(shop.getByText('We have no kurta shirts in the shop yet.')).toBeVisible()

    await page.goto('/admin/site/collections/shared')
    await page.getByRole('textbox', { name: 'Heading', exact: true }).fill(heading)
    await page.getByRole('group', { name: 'An empty category' }).getByRole('textbox', { name: 'Words after the name' }).fill('yet. They arrive later this month.')
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(toast(page, /saved and on the shop now\./)).toBeVisible()

    await shop.goto(`/men/${slug}`)
    await expect(shop.getByText(heading)).toBeVisible()
    await expect(shop.getByText('We have no kurta shirts yet. They arrive later this month.')).toBeVisible()
    await shop.close()
  } finally {
    await restoreStarting(browser, '/admin/site/collections/shared')
    const [category] = await db<{ id: number }[]>`select id from categories where slug = ${slug}`
    if (category) await removeCategory(browser, category.id)
  }
})

