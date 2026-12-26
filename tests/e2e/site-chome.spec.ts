import { expect, test, tick, type Browser, type Locator, type Page } from './base'
import { db } from './db'
import { linkTo } from './office'

/*
 * Site, Home page and Site, Collections in the browser, at 1440 px (desktop) and 390 px (phone), on
 * a production build: the home page's headline and its chalk-marked word changed in a draft,
 * previewed in the shop's own page while the shop stays as it was, then published onto /; its sections
 * hidden, moved, added and removed, and one hidden before it is finished; the first screen with a photograph and a headline only, and New in
 * with chosen products; Shop by category, the featured fabric and the journal as the owner words them;
 * a journal
 * story published in the office leading the home page's journal band at once; a collection's
 * introduction and its shop-the-look row changed and followed by /men/denim-shirts; the unsaved words
 * of one collection restored without undoing what was published for another; no gifting
 * band on the home page and no gifts in its editor (STITCHFORD.md §8); an assistant reads the editors
 * but cannot change them. Every test puts back what it changed through
 * the office (the "Starting content" version restored and published), so the shop's cache follows
 * and the other specs see the starting content.
 */

const PASSWORD = 'stitchford-office-2026'
const EMAIL = { owner: 'priya@stitchford.com', manager: 'arjun@stitchford.com', assistant: 'neha@stitchford.com' } as const
const HOME = '/admin/site/home'
const STORY_PREFIX = 'a-shirt-for-the-monsoon-'

test.beforeEach(async () => {
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
})

test.afterAll(async ({ browser }) => {
  // A test that stopped half way leaves things behind: put them back.
  for (const [key, path] of [
    ['home.men', HOME],
    ['collections', '/admin/site/collections/men/denim-shirts'],
  ] as const) {
    const [row] = await db<{ version: number }[]>`select version from site_documents where key = ${key}`
    if (row && row.version > 1) await restoreStarting(browser, path)
  }
  const [category] = await db<{ id: number }[]>`select id from categories where slug like 'kurta-shirts-%'`
  if (category) await removeCategory(browser, category.id)
  const left = await db<{ id: number; status: string }[]>`select id, status from journal_stories where slug like ${`${STORY_PREFIX}%`}`
  for (const story of left) await removeStory(browser, story.id, story.status === 'published')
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

/** Takes a story off the journal (when it is on it) and removes it, through the office. */
async function removeStory(browser: Browser, id: number, published: boolean) {
  const context = await browser.newContext()
  const page = await context.newPage()
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
  await signIn(page, 'manager', `/admin/site/journal/${id}`)
  const takeOff = page.getByRole('region', { name: /remove this story$/i })
  if (published) {
    await takeOff.getByRole('button', { name: 'Unpublish' }).click()
    await page.getByRole('dialog', { name: /^Unpublish / }).getByRole('button', { name: 'Unpublish story' }).click()
    await expect(toast(page, 'Story unpublished. Its content is kept as a draft.')).toBeVisible()
  }
  await takeOff.getByRole('button', { name: 'Remove story' }).click()
  await page.getByRole('dialog', { name: /^Remove / }).getByRole('button', { name: 'Remove story' }).click()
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

/** A section of the home page in its editor, opened to its fields. */
async function openSection(page: Page, name: string): Promise<Locator> {
  const sections = page.getByRole('list', { name: 'Sections' })
  await sections.getByRole('button', { name: new RegExp(`^${name}`), expanded: false }).click()
  return sections.locator('> li').filter({ has: page.getByRole('button', { name: new RegExp(`^${name}`), expanded: true }) })
}

/** Chooses a library photograph in a section of the editor; focus then goes to its description. */
async function choosePhotograph(page: Page, section: Locator, name: RegExp) {
  await section.getByRole('button', { name: 'Choose photograph' }).click()
  await page.getByRole('dialog', { name: 'Choose photograph' }).getByRole('button', { name }).first().click()
  await expect(section.getByRole('textbox', { name: 'Description' })).toBeFocused()
}

/** Publishes the page, once the confirmation of an earlier publish is gone. */
async function publishHome(page: Page) {
  await expect(toast(page, 'Home page published.')).toBeHidden({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(toast(page, 'Home page published.')).toBeVisible({ timeout: 20_000 })
}

/** Adds a product by its name in a picker of the editor: ticked and added where more than one more fits, else added at once. */
async function pickProduct(page: Page, picker: Locator, name: string) {
  await picker.getByRole('button', { name: /^Add products?$/ }).click()
  const dialog = page.getByRole('dialog', { name: /^Add products?$/ })
  await dialog.getByRole('searchbox', { name: 'Search products' }).fill(name)
  const several = await dialog.getByRole('button', { name: 'Add products' }).count()
  if (several) {
    await tick(dialog.getByRole('checkbox', { name: new RegExp(`^${name}`) }).first())
    await dialog.getByRole('button', { name: 'Add 1 product' }).click()
  } else await dialog.getByRole('listitem').getByRole('button', { name: new RegExp(`^${name}`) }).first().click()
  await expect(dialog).toBeHidden()
}

/** No sideways scrolling at this width. */
async function expectNoOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
}

/** The underlined word in a headline (src/ui/ChalkUnderline). */
function chalkWord(heading: Locator) {
  return heading.locator('[data-underlined]')
}

test('the home page’s headline and chalk word: a draft, previewed, the shop unchanged, then published', async ({ page, browser }) => {
  await keepOfficeOffShop(page)
  try {
    // The address the page's words had to themselves leads to the one screen.
    await signIn(page, 'manager', '/admin/site/home/men')
    await expect(page).toHaveURL(/\/admin\/site\/home$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Home page' })).toBeVisible()
    await expect(page.getByRole('link', { name: /View in shop/ })).toHaveAttribute('href', '/')

    // The chalk word is chosen from the headline's words; a word no longer there is pointed out.
    const chalk = page.getByRole('group', { name: 'Underlined word' })
    await expect(chalk.getByRole('radio', { name: 'every', exact: true })).toBeChecked()
    await page.getByRole('textbox', { name: 'Headline', exact: true }).fill('Cotton for the heat and for work')
    await expect(chalk.getByText('“every” is no longer in the headline. Choose another word to underline.')).toBeVisible()
    // Each word is a radio button drawn as the word itself: press the word.
    await chalk.locator('label').filter({ hasText: /^heat$/ }).click()
    await expect(chalk.getByRole('radio', { name: 'heat', exact: true })).toBeChecked()
    await expect(chalk.getByRole('alert')).toHaveCount(0)
    await expectNoOverflow(page)

    await page.getByRole('button', { name: 'Save draft' }).click()
    await expect(toast(page, 'Home page draft saved. Publish it to update the shop.')).toBeVisible()

    // The shop is as it was.
    const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
    await shop.goto('/')
    const shopTitle = shop.getByRole('heading', { level: 1 })
    await expect(shopTitle).toHaveText('Shirts for every occasion')
    await expect(chalkWord(shopTitle)).toHaveText('every')

    // The preview: the real home page with the draft, for staff only.
    await expect(page.getByRole('link', { name: /Preview/ })).toHaveAttribute('href', '/admin/preview/home/men')
    const preview = await page.context().newPage()
    await preview.setViewportSize(page.viewportSize() ?? { width: 1440, height: 900 })
    await preview.goto('/admin/preview/home/men')
    await expect(preview.getByRole('region', { name: 'Preview' }).getByText('You are viewing the draft of the home page. Customers cannot see it until it is published.', { exact: false })).toBeVisible()
    const previewTitle = preview.getByRole('heading', { level: 1 })
    await expect(previewTitle).toHaveText('Cotton for the heat and for work')
    await expect(chalkWord(previewTitle)).toHaveText('heat')
    await expect(preview.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/)
    await preview.close()

    // Published: on / at once.
    await publishHome(page)
    await shop.goto('/')
    await expect(shopTitle).toHaveText('Cotton for the heat and for work')
    await expect(chalkWord(shopTitle)).toHaveText('heat')
    await expectNoOverflow(shop)
    await shop.close()
  } finally {
    await restoreStarting(browser, HOME)
  }
  const check = await browser.newPage()
  await check.goto('/')
  await expect(check.getByRole('heading', { level: 1 })).toHaveText('Shirts for every occasion')
  await check.close()
})

test('the home page’s sections: hidden, moved, added and removed, and the shop follows', async ({ page, browser }) => {
  test.slow() // Several saves, each followed on the shop.
  await keepOfficeOffShop(page)
  try {
    const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
    await shop.goto('/')
    const headings = shop.getByRole('main').getByRole('heading', { level: 2 })
    await expect(headings).toHaveText(['New in', 'Shop by category', 'Oxford cotton', 'Why choose Stitchford', 'Shop with confidence', 'From the journal'])

    await signIn(page, 'manager', HOME)
    const sections = page.getByRole('list', { name: 'Sections' })
    await sections.getByRole('switch', { name: 'Show Featured fabric' }).click()
    await sections.getByRole('button', { name: 'Move From the journal up' }).click()
    await expect(sections.getByRole('button', { name: 'Move From the journal up' })).toBeFocused()

    // A section of the owner's own: picture and words, linked, on dark green.
    await page.getByRole('button', { name: 'Add section' }).click()
    await page.getByRole('button', { name: /^Photograph and text/ }).click()
    const words = sections.locator('> li').last()
    // Not saved without a heading: the section stays open with the problem at the field.
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(words.getByRole('button', { name: /Needs attention/ })).toBeVisible()
    await words.getByRole('textbox', { name: 'Heading' }).fill('Linen for warm days')
    await words.getByRole('textbox', { name: /^Paragraph/ }).fill('Light, breathable shirts for the season.')
    const link = words.getByRole('group', { name: 'First link (optional)' })
    await link.getByLabel('Link text').fill('Shop linen shirts')
    await linkTo(page, link, 'Linen shirts')
    await choosePhotograph(page, words, /hangers/i)
    await words.getByText('Dark background, across the full page').click()

    // A row of the newest items in a category, moved to the top.
    await page.getByRole('button', { name: 'Add section' }).click()
    await page.getByRole('button', { name: /^Row of products/ }).click()
    const items = sections.locator('> li').last()
    await items.getByRole('textbox', { name: 'Heading' }).fill('New in linen')
    await items.getByText('Newest products in a category').click()
    await items.getByRole('combobox', { name: 'Category' }).selectOption({ label: 'Linen shirts' })
    for (let i = 0; i < 6; i++) await sections.getByRole('button', { name: 'Move Row of products, New in linen up' }).click()
    await expectNoOverflow(page)
    await publishHome(page)

    await shop.goto('/')
    await expect(headings).toHaveText(['New in', 'New in linen', 'Shop by category', 'Why choose Stitchford', 'From the journal', 'Shop with confidence', 'Linen for warm days'])
    await expect(shop.getByRole('region', { name: 'New in linen' }).getByRole('article')).toHaveCount(2)
    const band = shop.getByRole('region', { name: 'Linen for warm days' })
    await expect(band.getByRole('link', { name: 'Shop linen shirts' })).toHaveAttribute('href', '/men/linen-shirts')
    await band.scrollIntoViewIfNeeded()
    await expect(band.getByRole('img', { name: /hangers/i })).toBeVisible()
    await expectNoOverflow(shop)

    // Removed, brought back with Undo, removed for good.
    const removeRow = page.getByRole('button', { name: 'Remove Row of products, New in linen' })
    if (!(await removeRow.count())) await sections.getByRole('button', { name: /^Row of products/ }).click()
    await removeRow.click()
    await expect(sections.getByRole('button', { name: /^Row of products/ })).toHaveCount(0)
    // Another section added meanwhile: Undo still puts the removed one back, in its place, and keeps the new one.
    await page.getByRole('button', { name: 'Add section' }).click()
    await page.getByRole('button', { name: /^Photograph and text A heading/ }).click()
    await page.getByRole('region', { name: 'Notifications' }).getByRole('button', { name: 'Undo' }).last().click()
    await expect(sections.locator('> li').first().getByRole('button', { name: /^Row of products/ })).toBeVisible()
    await expect(sections.locator('> li')).toHaveCount(8)
    await sections.getByRole('button', { name: 'Remove Photograph and text', exact: true }).click()
    await expect(sections.locator('> li')).toHaveCount(7)
    if (!(await removeRow.count())) await sections.getByRole('button', { name: /^Row of products/ }).click()
    await removeRow.click()
    await publishHome(page)
    await shop.goto('/')
    await expect(headings.first()).toHaveText('New in')
    await expect(headings.nth(1)).toHaveText('Shop by category')
    await shop.close()
  } finally {
    await restoreStarting(browser, HOME)
  }
})

test('a hidden section that is not finished: the rest is published, and it is asked for once it is shown', async ({ page, browser }) => {
  await keepOfficeOffShop(page)
  try {
    await signIn(page, 'manager', HOME)
    const sections = page.getByRole('list', { name: 'Sections' })
    await page.getByRole('button', { name: 'Add section' }).click()
    await page.getByRole('button', { name: /^Photograph and text/ }).click()
    const toFinish = page.getByRole('region', { name: 'To finish before publishing' })
    await expect(toFinish).toContainText('Enter the heading.')
    await sections.getByRole('switch', { name: 'Show Photograph and text' }).click()
    await expect(toFinish).toHaveCount(0)
    await publishHome(page)

    const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
    await shop.goto('/')
    await expect(shop.getByRole('main').getByRole('heading', { level: 2 })).toHaveText(['New in', 'Shop by category', 'Oxford cotton', 'Why choose Stitchford', 'Shop with confidence', 'From the journal'])
    await shop.close()
    await sections.getByRole('switch', { name: 'Show Photograph and text' }).click()
    await expect(toFinish).toContainText('Enter the heading.')
  } finally {
    await restoreStarting(browser, HOME)
  }
})

test('the first screen closes up on the photograph and the headline, with the owner’s products and words in New in', async ({ page, browser }) => {
  test.slow() // Several saves, each followed on the shop.
  await keepOfficeOffShop(page)
  try {
    await signIn(page, 'manager', HOME)
    for (const name of [/^Photograph caption/, /^Label above the headline/, /^Paragraph/]) await page.getByRole('textbox', { name }).first().fill('')
    await page.getByRole('group', { name: 'Underlined word' }).locator('label').filter({ hasText: /^None$/ }).click()
    for (const name of ['Button (optional)', 'Second link (optional)']) {
      const link = page.getByRole('group', { name, exact: true })
      await linkTo(page, link, 'No link')
    }
    // One description serves both photographs, and a new main photograph shows on phones too until another is chosen for them.
    const photograph = page.getByRole('region', { name: 'Main photograph' })
    await expect(photograph.getByRole('textbox', { name: 'Description' })).toHaveCount(1)
    const onComputers = photograph.getByRole('group', { name: 'Photograph on tablets and computers' })
    const onPhones = photograph.getByRole('group', { name: 'Photograph on phones' })
    await onComputers.getByRole('button', { name: 'Change photograph' }).click()
    await page.getByRole('dialog', { name: 'Change photograph' }).getByRole('button', { name: /hangers/i }).first().click()
    await expect(onComputers.getByRole('textbox', { name: 'Description' })).toBeFocused()
    const chosen = await onComputers.locator('input[name="hero.src"]').inputValue()
    expect(chosen).toMatch(/hangers/)
    await expect(onPhones.locator('input[name="phoneHero.src"]')).toHaveValue(chosen)
    await expect(photograph).toContainText('Phones show the photograph above until you choose another.')

    const newIn = page.getByRole('region', { name: 'New in', exact: true })
    await expect(newIn.getByRole('textbox', { name: /^Heading/ })).toHaveAttribute('placeholder', 'New in')
    await newIn.getByRole('textbox', { name: /^Heading/ }).fill('Just arrived')
    await newIn.getByRole('textbox', { name: /^Link text/ }).fill('See every arrival')
    await newIn.getByRole('combobox', { name: 'Number of products' }).selectOption('6')
    await newIn.getByText('Choose products').click()
    await pickProduct(page, newIn, 'The Pinstripe Shirt')
    await pickProduct(page, newIn, 'The Oxford Shirt')
    await newIn.getByRole('button', { name: 'Move the Oxford Shirt up' }).click()
    await pickProduct(page, newIn, 'The Denim Shirt')
    await expectNoOverflow(page)
    await publishHome(page)

    const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
    await shop.goto('/')
    const main = shop.getByRole('main')
    const title = main.getByRole('heading', { level: 1 })
    await expect(title).toHaveText('Shirts for every occasion')
    await expect(chalkWord(title)).toHaveCount(0)
    await expect.poll(() => main.locator('picture img').first().evaluate((img: HTMLImageElement) => decodeURIComponent(img.currentSrc)), { message: 'the photograph on this screen' }).toContain(chosen)
    // Only the point of Why choose us says it now: the label above the headline is gone.
    await expect(main.getByText('Made in India', { exact: true })).toHaveCount(1)
    await expect(main.getByText('Crisp poplin for the office', { exact: false })).toHaveCount(0)
    await expect(main.getByRole('link', { name: 'Shop new arrivals' })).toHaveCount(0)
    await expect(main.getByRole('link', { name: 'Size guide' })).toHaveCount(0)
    // The photographer keeps the credit.
    await expect(main.locator('figcaption').first()).toHaveText(/^\s*Photograph by /)
    await expect(main.getByRole('link', { name: 'See every arrival (3)' })).toHaveAttribute('href', '/men/new-in')
    const cards = main.getByRole('list', { name: 'Just arrived' }).getByRole('article')
    await expect(cards.first()).toContainText('The Oxford Shirt')
    await expect(cards.nth(1)).toContainText('The Pinstripe Shirt')
    // The three newest follow, in full rows: of two on phones, of three on tablets and smaller computers, and all six across from 1280 px.
    await expect(cards.filter({ visible: true })).toHaveCount(6)
    const width = shop.viewportSize()!.width
    for (const [at, rows] of width < 768 ? ([[width, 3]] as const) : ([[800, 2], [1080, 2], [1279, 2], [1280, 1], [width, 1]] as const)) {
      await shop.setViewportSize({ width: at, height: 900 })
      const tops = await cards.evaluateAll((all) => new Set(all.map((card) => Math.round(card.getBoundingClientRect().top))).size)
      expect(tops, `${at} px`).toBe(rows)
      // No heart over a card's label: each stands beside the other.
      const covered = await cards.evaluateAll((all) =>
        all.filter((card) => {
          const heart = card.querySelector('button')?.getBoundingClientRect()
          return heart && [...card.querySelectorAll('span')].some((label) => {
            if (!label.textContent?.trim() || label.closest('button, h3, [class*="price" i]') || label.children.length) return false
            const box = label.getBoundingClientRect()
            return box.width > 1 && box.left < heart.right && heart.left < box.right && box.top < heart.bottom && heart.top < box.bottom
          })
        }).map((card) => card.textContent),
      )
      expect(covered, `${at} px`).toEqual([])
      await expectNoOverflow(shop)
    }
    await shop.close()
  } finally {
    await restoreStarting(browser, HOME)
  }
})

test('a draft discarded and a version restored: New in as each has it, its products by name and price', async ({ page, browser }) => {
  try {
    await signIn(page, 'manager', HOME)
    const newIn = page.getByRole('region', { name: 'New in', exact: true })
    await newIn.getByText('Choose products').click()
    await pickProduct(page, newIn, 'The Pinstripe Shirt')
    await page.getByRole('button', { name: 'Save draft' }).click()
    await expect(toast(page, 'Home page draft saved. Publish it to update the shop.')).toBeVisible()

    await page.getByRole('button', { name: 'Discard changes' }).click()
    await page.getByRole('dialog', { name: 'Discard changes?' }).getByRole('button', { name: 'Discard changes' }).click()
    await expect(page.getByRole('button', { name: 'Discard changes' })).toHaveCount(0)
    await expect(newIn.getByRole('radio', { name: /^Newest products/ })).toBeChecked()
    await expect(newIn.getByText('The Pinstripe Shirt')).toHaveCount(0)

    // On a new visit the editor knows only the page's own products: those of the version restored come with it.
    await page.reload()
    // The newest version in the history is the draft just discarded.
    const restore = page.getByRole('button', { name: /^Restore version \d+$/ }).first()
    const version = /\d+/.exec(await restore.innerText())![0]
    await restore.click()
    await page.getByRole('dialog').getByRole('button', { name: `Restore version ${version}` }).click()
    await expect(toast(page, new RegExp(`version ${version} restored as a draft`))).toBeVisible()
    await expect(newIn.getByRole('radio', { name: /^Choose products/ })).toBeChecked()
    await expect(newIn.getByText('The Pinstripe Shirt').first()).toBeVisible()
    await expect(newIn.getByText(/^₹/).filter({ visible: true }).first()).toBeVisible()
    await expect(newIn.getByText(/the-pinstripe-shirt|Not visible in the shop|^Free$/)).toHaveCount(0)
  } finally {
    await restoreStarting(browser, HOME)
  }
})

test('the preview of a draft written before its services could be edited: complete, as its editor shows it', async ({ page, browser }) => {
  try {
    // As migration 0018 leaves a draft of an earlier version: Services in two fixed rows, no sections of their own.
    await db`update site_documents set draft = (published - 'services' - 'making' - 'sections') || jsonb_build_object('heroTitle', 'An earlier caption.', 'services', jsonb_build_object(
      'title', 'At your service', 'sentence', 'Our team will help you find your size.', 'whatsappLink', 'Chat with us on WhatsApp',
      'delivery', published->'services'->'rows'->0, 'returns', published->'services'->'rows'->1)) where key = 'home.men'`
    await signIn(page, 'manager', '/admin/preview/home/men')
    const main = page.getByRole('main')
    await expect(main.getByRole('region', { name: 'At your service' }).getByRole('listitem')).toHaveCount(3)
    await expect(main.getByRole('heading', { level: 2, name: 'Why choose Stitchford' })).toBeVisible()
    await expect(main.getByRole('heading', { level: 1 })).toHaveText('Shirts for every occasion')
  } finally {
    await restoreStarting(browser, HOME)
  }
})

test('Shop by category and the journal: headings, a photograph with its link, a category left out, no counts, two stories', async ({ page, browser }, testInfo) => {
  test.slow() // Several saves, each followed on the shop.
  await keepOfficeOffShop(page)
  try {
    await signIn(page, 'manager', HOME)
    const categories = await openSection(page, 'Shop by category')
    await categories.getByRole('textbox', { name: /^Heading/ }).fill('Our collections')
    await categories.getByText('Formal shirts', { exact: true }).click()
    await expect(categories.getByRole('checkbox', { name: 'Formal shirts' })).not.toBeChecked()
    await categories.getByRole('switch', { name: 'Show the number of items in each category' }).click()
    await categories.getByRole('radio', { name: 'Photograph from the library' }).check()
    await choosePhotograph(page, categories, /hangers/i)
    await categories.getByRole('textbox', { name: /^Caption/ }).fill('Linen for warm days.')
    const link = categories.getByRole('group', { name: 'Link (optional)' })
    await link.getByLabel('Link text').fill('Shop linen shirts')
    await linkTo(page, link, 'Linen shirts')
    const journal = await openSection(page, 'From the journal')
    await journal.getByRole('textbox', { name: /^Heading/ }).fill('Stories')
    await journal.getByRole('textbox', { name: /^Link text/ }).fill('Read every story')
    await journal.getByRole('combobox', { name: 'Number of stories' }).selectOption('2')
    const fabric = await openSection(page, 'Featured fabric')
    await fabric.getByRole('textbox', { name: /^Label above the fabric/ }).fill('Fabric of the month')
    await expect(fabric.getByRole('textbox', { name: /^Link to the fabric’s products/ })).toHaveAttribute('placeholder', 'Shop Oxford cotton')
    await expectNoOverflow(page)
    await publishHome(page)

    const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
    await shop.goto('/')
    const index = shop.getByRole('region', { name: 'Our collections' })
    await expect(index.getByRole('link', { name: /Oxford shirts/ })).toBeVisible()
    await expect(index.getByRole('link', { name: /Formal shirts/ })).toHaveCount(0)
    await expect(index.getByText(/\d items?/)).toHaveCount(0)
    const photograph = index.getByRole('img', { name: /hangers/i })
    if (testInfo.project.name === 'phone') await expect(photograph).toBeHidden()
    else {
      await index.scrollIntoViewIfNeeded()
      await expect(photograph).toBeVisible()
      await expect(index.locator('figcaption')).toContainText('Linen for warm days. Photograph by')
      await expect(index.getByRole('link', { name: 'Shop linen shirts' })).toHaveAttribute('href', '/men/linen-shirts')
    }
    await expect(shop.getByText('Fabric of the month')).toBeVisible()
    const stories = shop.getByRole('region', { name: 'Stories', exact: true })
    await expect(stories.getByRole('heading', { level: 3 })).toHaveCount(2)
    await expect(stories.getByRole('link', { name: 'Read every story' })).toHaveAttribute('href', '/journal')
    await expectNoOverflow(shop)
    // Left out of the section only: the collection and its menu link stay.
    const response = await shop.goto('/men/formal-shirts')
    expect(response?.status()).toBe(200)
    await shop.close()
  } finally {
    await restoreStarting(browser, HOME)
  }
})

test('a journal story published in the office leads the home page’s journal band at once', async ({ page, browser }, testInfo) => {
  const slug = `${STORY_PREFIX}${testInfo.project.name}`
  const title = 'A shirt for the monsoon'
  // A draft written by a colleague (a copy of a story's words with its own title and the newest date).
  const [source] = await db<{ published: Record<string, unknown> }[]>`select published from journal_stories where slug = 'caring-for-cotton-and-linen'`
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
    await expect(band.getByRole('heading', { level: 3 }).first()).toHaveText('How a shirt should fit')
    await expect(band.getByRole('link', { name: title, exact: true })).toHaveCount(0)

    await signIn(page, 'manager', `/admin/site/journal/${row!.id}`)
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(toast(page, 'Story published.')).toBeVisible()
    published = true

    // The newest story leads; the three newest of the rest follow.
    await shop.goto('/')
    await expect(band.getByRole('heading', { level: 3 }).first()).toHaveText(title)
    await expect(band.getByRole('heading', { level: 3 })).toHaveText([title, 'How a shirt should fit', 'Caring for cotton and linen', 'Oxford, poplin or linen'])
    await band.getByRole('link', { name: title, exact: true }).first().click()
    await expect(shop).toHaveURL(new RegExp(`/journal/${slug}$`))
    await shop.close()

    // The home page's editor offers it to the band, and says what the band shows now.
    await page.goto(HOME)
    await openSection(page, 'From the journal')
    await expect(page.getByText(`Shown now: “${title}”, then`)).toBeVisible()
  } finally {
    await removeStory(browser, row!.id, published)
  }
  const check = await browser.newPage()
  await check.goto('/')
  await expect(check.getByRole('region', { name: 'From the journal' }).getByRole('heading', { level: 3 }).first()).toHaveText('How a shirt should fit')
  await check.close()
})

test('a collection’s introduction and shop-the-look row: changed, previewed and followed by the shop', async ({ page, browser }, testInfo) => {
  const intro = 'Indigo denim and lighter chambray shirts, both woven in India. The colour of each softens naturally with wear and washing.'
  // Phones show a collection's heading without its introduction (the editor says so): there it is checked in the page.
  const introShows = (where: Page) =>
    testInfo.project.name === 'phone' ? expect(where.getByText(intro)).toHaveCount(1) : expect(where.getByText(intro)).toBeVisible()
  await keepOfficeOffShop(page)
  try {
    await signIn(page, 'manager', '/admin/site/collections')
    await expect(page.getByRole('heading', { level: 1, name: 'Collections' })).toBeVisible()
    await page.getByRole('link', { name: 'Denim shirts' }).first().click()
    await expect(page).toHaveURL(/\/admin\/site\/collections\/men\/denim-shirts$/)
    await expect(page.getByRole('link', { name: /View in shop/ })).toHaveAttribute('href', '/men/denim-shirts')

    await page.getByRole('textbox', { name: /^Introduction/ }).fill(intro)
    await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Denim for the weekend')
    await page.getByRole('textbox', { name: 'Caption', exact: true }).fill('The Denim Shirt in indigo, beside the Chambray Shirt.')
    await expectNoOverflow(page)
    await page.getByRole('button', { name: 'Save draft' }).click()
    await expect(toast(page, 'Collections draft saved. Publish it to update the shop.')).toBeVisible()

    const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
    await shop.goto('/men/denim-shirts')
    await expect(shop.getByText(intro)).toHaveCount(0)
    await expect(shop.getByRole('heading', { name: 'Denim and chambray', exact: true }).first()).toBeVisible()

    const preview = await page.context().newPage()
    await preview.setViewportSize(page.viewportSize() ?? { width: 1440, height: 900 })
    await preview.goto('/admin/preview/collections/men/denim-shirts')
    await introShows(preview)
    await expect(preview.getByRole('heading', { name: 'Denim for the weekend', exact: true }).first()).toBeVisible()
    await preview.close()

    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(toast(page, 'Collections published.')).toBeVisible()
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
  await expect(check.getByRole('heading', { name: 'Denim and chambray', exact: true }).first()).toBeVisible()
  await check.close()
})

test('unsaved words of one collection restored alone: what was published for another collection since then stays', async ({ page, browser }) => {
  const published = async () => (await db<{ value: { introductions: Record<string, string> } }[]>`select published as value from site_documents where key = 'collections'`)[0]!.value
  const intro = page.getByRole('textbox', { name: /^Introduction/ })
  const offer = page.getByText('You have unsaved changes on this screen.')
  const denim = 'Denim shirts, with words typed and left without saving.'
  const linen = 'Linen shirts, with words published while those of the denim shirts waited.'
  await keepOfficeOffShop(page)
  // The browser's own question before the screen is left.
  page.on('dialog', (dialog) => void dialog.accept())
  try {
    await signIn(page, 'manager', '/admin/site/collections/men/denim-shirts')
    await intro.fill(denim)
    await expect(page.getByText(/^Unsaved changes\./)).toBeVisible()

    await page.goto('/admin/site/collections/men/linen-shirts')
    await intro.fill(linen)
    await expect(offer).toHaveCount(0)
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(toast(page, 'Collections published.')).toBeVisible()

    await page.goto('/admin/site/collections/men/denim-shirts')
    await expect(offer).toBeVisible()
    await expect(page.getByText(/The collections have been saved again since, so check your changes before you save\. Only the parts you had changed are restored\.$/)).toBeVisible()
    await page.getByRole('button', { name: 'Restore changes' }).click()
    await expect(intro).toHaveValue(denim)
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(toast(page, 'Collections published.')).toBeVisible()
    expect((await published()).introductions).toMatchObject({ 'men/denim-shirts': denim, 'men/linen-shirts': linen })

    // Words kept as this screen kept them before, with every collection's in them, are dropped.
    const before = JSON.stringify({ value: { ...(await published()), introductions: {} }, version: 1, at: new Date().toISOString() })
    await page.goto('/admin/site/collections/men/linen-shirts')
    const [manager] = await db<{ id: string }[]>`select id from staff where email = ${EMAIL.manager}`
    const kept = `office-words:${manager!.id}:collection-men-linen-shirts`
    await page.evaluate(([key, entry]) => localStorage.setItem(key!, entry!), [kept, before])
    await page.reload()
    await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), kept)).toBeNull()
    await expect(offer).toHaveCount(0)
    await expect(intro).toHaveValue(linen)
  } finally {
    await restoreStarting(browser, '/admin/site/collections/men/denim-shirts')
  }
})

test('unsaved words are offered to the person who typed them, and to nobody else at the same computer', async ({ page }) => {
  const path = '/admin/site/collections/men/denim-shirts'
  const intro = page.getByRole('textbox', { name: /^Introduction/ })
  const offer = page.getByText('You have unsaved changes on this screen.')
  const type = async (words: string) => {
    await intro.fill(words)
    await expect(page.getByText(/^Unsaved changes\./)).toBeVisible()
  }
  const signOut = async () => {
    await page.getByRole('button', { name: 'Sign out', exact: true }).click()
    await expect(page).toHaveURL(/\/admin\/sign-in/)
  }
  // The browser's own question before the screen is left.
  page.on('dialog', (dialog) => void dialog.accept())
  await signIn(page, 'manager', path)
  const published = await intro.inputValue()
  await type('Denim shirts, in the words of the manager.')
  await signOut()

  await signIn(page, 'owner', path)
  await page.waitForLoadState('networkidle')
  await expect(intro).toHaveValue(published)
  await expect(offer).toHaveCount(0)
  await type('Denim shirts, in the words of the owner.')
  await signOut()

  for (const [who, words] of [['manager', 'Denim shirts, in the words of the manager.'], ['owner', 'Denim shirts, in the words of the owner.']] as const) {
    await signIn(page, who, path)
    await expect(offer).toBeVisible()
    await page.getByRole('button', { name: 'Restore changes' }).click()
    await expect(intro).toHaveValue(words)
    await signOut()
  }
})

test('no gifting band: the home page shows none, and its editors offer no gifts or gifting band (STITCHFORD.md §8)', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('list', { name: /gifts/i })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: /gifts|finished by hand/i })).toHaveCount(0)
  await expect(page.getByRole('link', { name: /gift/i })).toHaveCount(0)
  await expect(page.locator('#home-gifts')).toHaveCount(0)

  // The address Why choose us and Services had to themselves leads to the one screen too.
  await signIn(page, 'manager', '/admin/site/home/bands')
  await expect(page).toHaveURL(/\/admin\/site\/home$/)
  await expect(page.getByRole('textbox', { name: 'Headline', exact: true })).toBeVisible()
  await expect(page.getByRole('group', { name: /gifts/i })).toHaveCount(0)
  await expect(page.getByText(/gifting|atelier band/i)).toHaveCount(0)
  // The shop's own sections, in the page's order, and nothing else.
  await expect(page.getByRole('list', { name: 'Sections' }).locator('[data-act="toggle"] > span > span:first-child')).toHaveText(['Shop by category', 'Featured fabric', 'Why choose us', 'Services', 'From the journal'])
})

test('an assistant reads the home pages and collection words but cannot change them', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'phone', 'Once is enough: the permission is checked on the server, whatever the width.')
  await signIn(page, 'assistant', HOME)
  await expect(page.getByText('You can view the home page. Only managers and owners can edit it.')).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Headline', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Publish', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Save draft' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Restore' })).toHaveCount(0)

  // Every section is open to read, with nothing to add or move.
  await expect(page.getByRole('textbox', { name: 'WhatsApp link text' })).toBeDisabled()
  await expect(page.getByRole('button', { name: /^(Add section|Move (Shop by category|Featured fabric|Why choose us|Services|From the journal) (up|down))$/ })).toHaveCount(0)
  const listButtons = await page.getByRole('main').getByRole('button', { name: /^(Add|Move|Remove) / }).all()
  for (const button of listButtons) await expect(button).toBeDisabled()

  await page.goto('/admin/site/collections/men/denim-shirts')
  await expect(page.getByText('You can view this collection. Only managers and owners can edit it.')).toBeVisible()
  await expect(page.getByRole('textbox', { name: /^Introduction/ })).toBeDisabled()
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
    await page.getByRole('textbox', { name: 'Web address' }).fill(slug)
    // The box is drawn over the field by its label, so the label is what a person presses.
    await page.getByText('Add to the menu', { exact: true }).click()
    await expect(page.getByRole('checkbox', { name: /Add to the menu/ })).not.toBeChecked()
    await page.getByRole('button', { name: 'Add category' }).click()
    await expect(page).toHaveURL(/\/admin\/categories\/\d+$/)

    const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
    await shop.goto(`/men/${slug}`)
    await expect(shop.getByText('No products available')).toBeVisible()
    await expect(shop.getByText('There are currently no kurta shirts available. Please check back soon, or explore our other collections.')).toBeVisible()

    await page.goto('/admin/site/collections/shared')
    await page.getByRole('textbox', { name: 'Heading', exact: true }).fill(heading)
    await page.getByRole('group', { name: 'Category message' }).getByRole('textbox', { name: 'Text after the category name' }).fill('available. They arrive later this month.')
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(toast(page, /published\./)).toBeVisible()

    await shop.goto(`/men/${slug}`)
    await expect(shop.getByText(heading)).toBeVisible()
    await expect(shop.getByText('There are currently no kurta shirts available. They arrive later this month.')).toBeVisible()
    await shop.close()
  } finally {
    await restoreStarting(browser, '/admin/site/collections/shared')
    const [category] = await db<{ id: number }[]>`select id from categories where slug = ${slug}`
    if (category) await removeCategory(browser, category.id)
  }
})

