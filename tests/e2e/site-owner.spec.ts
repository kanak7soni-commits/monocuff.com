import { mkdtemp, readdir, rm, rmdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, test, tick, type Browser, type Locator, type Page } from './base'
import sharp from 'sharp'
import { addToBag, db, fillCheckout, linkTo, openCheckout, openOffice, placeInCash, putBack, toast } from './office'

/*
 * An owner's work on the site, one journey each, at 1440 px (desktop) and 390 px (phone): a
 * campaign page begun as an unfinished draft, finished, previewed, scheduled and published; words
 * without a space that keep to the width of a phone, on a page, in its editor and in the menu; a page
 * given another web address, removed and brought back; the menus as a draft; the journal hidden and
 * shown; a photograph replaced everywhere; unsaved words kept; the standard wording; a legal page's
 * date; and About taken off the shop. Each looks at the shop afterwards and puts back what it changed.
 */

const SCREENS = {
  'settings.words': '/admin/site/wording',
  'settings.menus': '/admin/site/menus',
} as const

const uploadedFiles: string[] = []

test.afterAll(async ({ browser }) => {
  await publishStarting(browser, 'journal.index', '/admin/site/journal/intro')
  await publishStarting(browser, 'settings.menus', SCREENS['settings.menus'])
  await putBack(browser, { 'settings.words': SCREENS['settings.words'] })
  for (const url of uploadedFiles) {
    if (!/^\/uploads\/site\/\d{4}\/[a-z0-9-]+\.jpg$/.test(url)) continue
    const file = join(process.cwd(), 'public', url)
    await rm(file, { force: true })
    if (!(await readdir(dirname(file)).catch(() => ['?'])).length) await rmdir(dirname(file)).catch(() => {})
  }
})

/** Restores and publishes the starting version of a document with drafts, where it has changed. */
async function publishStarting(browser: Browser, key: string, path: string) {
  const [row] = await db<{ same: boolean }[]>`
    select d.published = r.snapshot and d.draft is null as same from site_documents d
    join content_revisions r on r.kind = 'document' and r.ref = d.key and r.version = 1
    where d.key = ${key}`
  if (!row || row.same) return
  const context = await browser.newContext()
  const page = await context.newPage()
  await openOffice(page, path)
  await restoreStarting(page)
  await publish(page)
  await context.close()
}

/** The history's row for the starting content; the history lists the latest ten versions first. */
async function startingVersion(page: Page): Promise<Locator> {
  const starting = page.getByRole('listitem').filter({ hasText: 'Starting content' })
  const showAll = page.getByRole('button', { name: /^Show all \d+ versions$/ })
  await expect(starting.or(showAll).first()).toBeVisible()
  if (!(await starting.count())) await showAll.click()
  return starting
}

/** Restores the starting version of the editor open in `page`. */
async function restoreStarting(page: Page) {
  await (await startingVersion(page)).getByRole('button', { name: 'Restore' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Restore version 1' }).click()
  await expect(toast(page, /version 1 restored/i).last()).toBeVisible()
}

/** Publishes the draft of the editor open in `page`, once the confirmation of an earlier publish is gone, and waits for its own. */
async function publish(page: Page) {
  // A confirmation waits while the pointer rests on it, as it does after a press at the foot of a phone.
  await page.mouse.move(0, 0)
  await expect(toast(page, / published\./)).toHaveCount(0)
  await page.getByRole('button', { name: /^Publish( now)?$/ }).click()
  await expect(toast(page, / published\./).last()).toBeVisible()
}

/** A shopper's own browser at this project's size. */
async function shopper(browser: Browser, page: Page): Promise<Page> {
  return browser.newPage({ viewport: page.viewportSize() ?? undefined })
}

async function expectNoOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
}

/** Nothing scrolls sideways at a phone's widths, whatever this project's size. */
async function expectFitsPhones(page: Page) {
  const size = page.viewportSize()!
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await expectNoOverflow(page)
  }
  await page.setViewportSize(size)
}

/** A word of so many letters with no space in it. */
const longWord = (letters: number) => 'Handwoven'.repeat(20).slice(0, letters)

/** Opens a section of the editor to its fields, where it is closed (one with something to finish opens by itself). */
async function openSection(section: Locator) {
  const heading = section.locator('button[aria-expanded]').first()
  if ((await heading.getAttribute('aria-expanded')) === 'false') await heading.click()
}

/** Takes the page whose editor is open off the shop, and out of the list. */
async function removePage(page: Page) {
  const takeOff = page.getByRole('region', { name: /remove this page$|^Remove this page$/i })
  const unpublish = takeOff.getByRole('button', { name: 'Unpublish' })
  if (await unpublish.count()) {
    await unpublish.click()
    await page.getByRole('dialog').getByRole('button', { name: 'Unpublish page' }).click()
    await expect(unpublish).toHaveCount(0)
  }
  await takeOff.getByRole('button', { name: 'Remove page' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remove page' }).click()
  await expect(page).toHaveURL(/\/admin\/site\/pages$/)
}

test('a campaign page: begun as an unfinished draft, finished with a button and products, scheduled, published, and duplicated', async ({ page, browser }, testInfo) => {
  test.slow()
  const slug = `festive-linen-${testInfo.project.name}`
  await openOffice(page, '/admin/site/pages/new', 'manager')
  await page.getByLabel('Page type').selectOption({ label: 'Campaign (/offers/…)' })
  await page.getByLabel('Title', { exact: true }).fill('Festive linen')
  await page.getByLabel('Web address, after /offers/').fill(slug)
  const sections = page.locator('[data-section]')
  await sections.first().getByLabel('Text', { exact: true }).fill('Linen shirts for the season, in **four** colours.')
  const add = async (kind: RegExp) => {
    await page.getByRole('button', { name: 'Add section', exact: true }).click()
    await page.getByRole('group', { name: 'Choose a section type' }).getByRole('button', { name: kind }).click()
    return sections.last()
  }
  const button = await add(/^Button/)

  // Saved as it is: what is missing is listed, and the shop has nothing of it.
  await page.getByRole('button', { name: 'Save draft' }).click()
  await expect(toast(page, `Page /offers/${slug} added as a draft. Some details are still needed before it can be published.`)).toBeVisible()
  await expect(page).toHaveURL(/\/admin\/site\/pages\/\d+$/)
  const editorUrl = page.url()
  await expect(page.getByRole('link', { name: /details? to finish before publishing$/ })).toBeVisible()
  const shop = await shopper(browser, page)
  expect((await shop.goto(`/offers/${slug}`))?.status()).toBe(404)

  // It waits on the Overview's list, and on Site's.
  for (const screen of ['/admin', '/admin/site']) {
    await openOffice(page, screen, 'manager')
    const waiting = page.getByRole('region', { name: 'Drafts waiting' })
    await expect(waiting.getByRole('link', { name: /Festive linen/ }).first()).toBeVisible()
  }
  await openOffice(page, editorUrl, 'manager')

  // Finished: the description, the button's link by name, and the newest of a collection.
  await page.getByLabel('Description for search engines', { exact: true }).fill('Linen shirts for the festive season in four colours, cut in four fits and delivered across India within the week.')
  await openSection(button)
  await linkTo(page, button.getByRole('group', { name: 'Button' }), 'Linen shirts')
  const products = await add(/^Products/)
  await products.getByLabel('Title').fill('New in linen')
  await products.getByLabel('Products to show').selectOption({ label: 'Newest products in a collection' })
  await products.getByLabel('Collection').selectOption({ label: 'Linen shirts' })
  await expectNoOverflow(page)

  // Scheduled, its time changed, and the schedule cancelled: still a draft.
  await page.getByRole('button', { name: 'Publish on' }).click()
  // Enter in the time schedules, as the button beside it does.
  await page.getByLabel('Publish on').fill('2030-10-29T10:00')
  await page.getByLabel('Publish on').press('Enter')
  await expect(page.getByText(/Tuesday 29 October 2030 at 10\sam/).first()).toBeVisible()
  await page.getByRole('button', { name: 'Change time' }).click()
  await page.getByLabel('Publish on').fill('2030-10-30T18:00')
  await page.getByRole('button', { name: 'Schedule', exact: true }).click()
  await expect(page.getByText(/Wednesday 30 October 2030 at 6\spm/).first()).toBeVisible()
  await page.getByRole('button', { name: 'Cancel schedule' }).click()
  await page.getByRole('dialog', { name: 'Cancel the schedule?' }).getByRole('button', { name: 'Cancel schedule' }).click()
  await expect(toast(page, /^Schedule cancelled\./)).toBeVisible()
  expect((await shop.goto(`/offers/${slug}`))?.status()).toBe(404)

  // Published: the words, the button and the products are in the shop.
  await publish(page)
  expect((await shop.goto(`/offers/${slug}`))?.status()).toBe(200)
  const main = shop.getByRole('main')
  await expect(main.getByRole('heading', { level: 1, name: 'Festive linen' })).toBeVisible()
  await expect(main.locator('strong', { hasText: 'four' })).toBeVisible()
  await expect(main.getByRole('link', { name: 'Linen shirts', exact: true })).toHaveAttribute('href', '/men/linen-shirts')
  await expect(main.getByRole('heading', { name: 'New in linen' })).toBeVisible()
  await expect(main.getByRole('link', { name: /The Linen Shirt/ }).first()).toBeVisible()
  await expectNoOverflow(shop)

  // The next campaign starts from this one.
  await page.getByRole('button', { name: 'Duplicate page' }).click()
  await expect(toast(page, new RegExp(`^Page duplicated as a draft at /offers/`))).toBeVisible()
  await expect(page).not.toHaveURL(editorUrl)
  await expect(page.getByText('New in linen').first()).toBeVisible()
  await removePage(page)
  await openOffice(page, editorUrl, 'manager')
  await removePage(page)
  await shop.close()
})

test('ordinary words stay whole in the office’s tables, and no table runs under the column beside it', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'phone', 'The test sets its own widths.')
  await openOffice(page, '/admin/categories', 'manager')
  /** The names and controls of the tables whose words run over two lines inside a word. */
  const broken = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('main th[scope="row"] a, main td button, main td summary')].flatMap((e) => {
        const texts = document.createTreeWalker(e, NodeFilter.SHOW_TEXT)
        const found: string[] = []
        for (let text = texts.nextNode() as Text | null; text; text = texts.nextNode() as Text | null) {
          if (text.parentElement!.closest('.visually-hidden, dialog')) continue
          for (const word of text.data.matchAll(/[A-Za-z]{2,12}/g)) {
            const range = document.createRange()
            range.setStart(text, word.index)
            range.setEnd(text, word.index + word[0].length)
            if (new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1) found.push(word[0])
          }
        }
        return found
      }),
    )
  for (const path of ['/admin/categories', '/admin/fabrics', '/admin/products', '/admin/products/the-oxford-shirt']) {
    await page.goto(path)
    await expect(page.locator('main table').first()).toBeVisible()
    for (const width of [768, 1080, 1280]) {
      await page.setViewportSize({ width, height: 900 })
      expect(await broken(), `${path} at ${width}`).toEqual([])
      const beyond = await page.evaluate(() =>
        [...document.querySelectorAll('main table')].filter((t) => t.getClientRects().length && t.getBoundingClientRect().right > t.parentElement!.getBoundingClientRect().right + 1).length,
      )
      expect(beyond, `${path} at ${width}`).toBe(0)
    }
  }
})

test('one long word keeps to the width of a phone: in a campaign page, in its editor and in the menu', async ({ page, browser }, testInfo) => {
  test.slow()
  const slug = `long-words-${testInfo.project.name}`
  await openOffice(page, '/admin/site/pages/new', 'manager')
  await page.getByLabel('Page type').selectOption({ label: 'Campaign (/offers/…)' })
  await page.getByLabel('Title', { exact: true }).fill(longWord(80))
  await page.getByLabel('Web address, after /offers/').fill(slug)
  await page.getByLabel('Description for search engines', { exact: true }).fill('Handwoven cotton shirts for the season in four colours, cut in four fits and delivered across India within the week.')
  await page.getByRole('textbox', { name: 'Introduction (optional)', exact: true }).fill(longWord(160))
  const button = page.getByRole('group', { name: /^Button after the introduction/ })
  await linkTo(page, button, 'Linen shirts')
  await button.getByLabel('Link text').fill(longWord(60))
  const sections = page.locator('[data-section]')
  await sections.first().getByLabel('Text', { exact: true }).fill(longWord(160))
  await page.getByRole('button', { name: 'Add section', exact: true }).click()
  await page.getByRole('group', { name: 'Choose a section type' }).getByRole('button', { name: /^Questions and answers/ }).click()
  await sections.last().getByLabel('Question', { exact: true }).fill(longWord(160))
  await sections.last().getByLabel('Answer', { exact: true }).fill(longWord(160))
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(toast(page, `Page /offers/${slug} added and published.`)).toBeVisible()
  await expect(page).toHaveURL(/\/admin\/site\/pages\/\d+$/)
  const editorUrl = page.url()
  await expect(page.getByRole('heading', { level: 1, name: longWord(80) })).toBeVisible()
  await expectFitsPhones(page)

  const shop = await shopper(browser, page)
  expect((await shop.goto(`/offers/${slug}`))?.status()).toBe(200)
  const main = shop.getByRole('main')
  await expect(main.getByRole('heading', { level: 1, name: longWord(80) })).toBeVisible()
  await expect(main.getByRole('link', { name: longWord(60), exact: true })).toBeVisible()
  await main.locator('summary').click()
  await expectFitsPhones(shop)

  // A link of the menu, as long as it may be: every page still fits, and the phone's menu does not scroll sideways.
  await openOffice(page, SCREENS['settings.menus'], 'manager')
  const menu = page.getByRole('group', { name: 'Menu', exact: true })
  await menu.getByRole('button', { name: 'Add link' }).click()
  const added = menu.getByRole('group', { name: /^Link \d+$/ }).last()
  await linkTo(page, added, 'Oxford cotton')
  await added.getByLabel('Link text').fill(longWord(32))
  await publish(page)
  await shop.goto('/')
  await expectNoOverflow(shop)
  await shop.setViewportSize({ width: 320, height: 640 })
  await shop.getByRole('button', { name: 'Menu' }).click()
  const drawer = shop.getByRole('dialog', { name: 'Menu' })
  await expect(drawer.getByRole('link', { name: longWord(32) })).toBeVisible()
  const sideways = await drawer.evaluate((dialog) =>
    [...dialog.querySelectorAll('*')].filter((e) => e.scrollWidth > e.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(e).overflowX)).map((e) => e.className),
  )
  expect(sideways).toEqual([])
  await shop.close()

  await restoreStarting(page)
  await publish(page)
  await openOffice(page, editorUrl, 'manager')
  await removePage(page)
})

test('a page’s web address: changed with the footer’s link following, the old one sent on, then the page removed and brought back', async ({ page, browser }, testInfo) => {
  test.slow()
  const first = `collar-care-${testInfo.project.name}`
  const second = `collars-${testInfo.project.name}`
  await openOffice(page, '/admin/site/pages/new', 'manager')
  await page.getByLabel('Title', { exact: true }).fill('Collar care')
  await page.getByLabel('Web address, after /help/').fill(first)
  await page.getByLabel('Description for search engines', { exact: true }).fill('How to wash, press and store a shirt so that its collar keeps its shape, with the steps for cotton and for linen.')
  await page.locator('[data-section]').first().getByLabel('Text', { exact: true }).fill('Open the collar before washing.')
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(toast(page, `Page /help/${first} added and published.`)).toBeVisible()
  await expect(page).toHaveURL(/\/admin\/site\/pages\/\d+$/)
  const editorUrl = page.url()

  // In the footer with one press.
  const links = page.getByRole('region', { name: 'Links to this page' })
  await expect(links.getByText(/^Not linked from anywhere\./)).toBeVisible()
  await links.getByRole('button', { name: 'Add to the footer' }).click()
  await expect(links.getByRole('link', { name: 'Menus and footer' })).toBeVisible()

  // Another address: the footer follows, and the old one leads to it.
  await page.getByRole('button', { name: 'Change address' }).click()
  const dialog = page.getByRole('dialog', { name: 'Change web address' })
  await dialog.getByLabel('New web address').fill(second)
  await dialog.getByRole('button', { name: 'Change address' }).click()
  await expect(toast(page, new RegExp(`^The web address is now /help/${second}\\.`))).toBeVisible()
  const shop = await shopper(browser, page)
  await shop.goto(`/help/${first}?ref=mail`)
  await expect(shop).toHaveURL(new RegExp(`/help/${second}\\?ref=mail$`))
  await expect(shop.getByRole('heading', { level: 1, name: 'Collar care' })).toBeVisible()
  await expect(shop.locator(`footer a[href="/help/${second}"]`).first()).toBeAttached()
  await openOffice(page, '/admin/site/addresses', 'manager')
  await expect(page.getByRole('row').filter({ hasText: `/help/${first}` }).or(page.getByRole('listitem').filter({ hasText: `/help/${first}` })).first()).toContainText('Collar care')

  // Out of the footer, removed, and brought back as a draft with its versions.
  await openOffice(page, '/admin/site/menus', 'manager')
  await page.getByRole('button', { name: 'Remove Collar care' }).click()
  await publish(page)
  await openOffice(page, editorUrl, 'manager')
  await removePage(page)
  expect((await shop.goto(`/help/${second}`))?.status()).toBe(404)
  const removed = page.getByRole('region', { name: 'Removed' })
  await removed.getByRole('button', { name: 'Restore as a draft (Collar care)' }).first().click()
  await expect(page).toHaveURL(editorUrl)
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Collar care')
  expect((await shop.goto(`/help/${second}`))?.status()).toBe(404)
  const [opened] = await Promise.all([page.waitForEvent('popup'), page.getByRole('link', { name: /^View version 1 / }).click()])
  await expect(opened.getByRole('region', { name: 'Preview' })).toContainText('You are viewing Collar care as it was in version 1')
  await expect(opened.getByText('Open the collar before washing.')).toBeVisible()
  await opened.close()
  await removePage(page)
  await shop.close()
})

test('the menus as a draft: previewed in the shop’s own header, published, and restored after reading what will change', async ({ page, browser }, testInfo) => {
  test.slow()
  const isPhone = testInfo.project.name === 'phone'
  const nav = async (shop: Page, frame = shop.getByRole('banner')) => {
    if (!isPhone) return frame.getByRole('navigation', { name: 'Shop', exact: true })
    await shop.getByRole('button', { name: 'Menu' }).click()
    return shop.getByRole('dialog', { name: 'Menu' }).getByRole('navigation', { name: 'Shop', exact: true })
  }
  await openOffice(page, '/admin/site/menus', 'manager')
  const menu = page.getByRole('group', { name: 'Menu', exact: true })
  await menu.getByRole('button', { name: 'Add link' }).click()
  const added = menu.getByRole('group', { name: /^Link \d+$/ }).last()
  await linkTo(page, added, 'Oxford cotton')
  await added.getByLabel('Link text').fill('Our Oxford')

  // Save and preview: the draft in the shop's own header, for staff only.
  const [preview] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button', { name: 'Save and preview' }).click()])
  await expect(preview.getByRole('region', { name: 'Preview' })).toBeVisible({ timeout: 30_000 })
  await expect((await nav(preview)).getByRole('link', { name: 'Our Oxford' })).toBeVisible()
  await preview.close()
  const shop = await shopper(browser, page)
  await shop.goto('/')
  await expect((await nav(shop)).getByRole('link', { name: 'Our Oxford' })).toHaveCount(0)

  await publish(page)
  await shop.goto('/')
  await expect((await nav(shop)).getByRole('link', { name: 'Our Oxford' })).toBeVisible()

  // Restoring says what will change before it is done.
  await (await startingVersion(page)).getByRole('button', { name: 'Restore' }).click()
  const dialog = page.getByRole('dialog', { name: 'Restore version 1?' })
  await expect(dialog.getByText('What will change')).toBeVisible()
  await expect(dialog.getByText('Our Oxford').first()).toBeVisible()
  await dialog.getByRole('button', { name: 'Restore version 1' }).click()
  await expect(toast(page, /version 1 restored as a draft/)).toBeVisible()
  await publish(page)
  await shop.goto('/')
  await expect((await nav(shop)).getByRole('link', { name: 'Our Oxford' })).toHaveCount(0)
  await shop.close()
})

test('the journal: hidden from the shop with every link to it, then shown again', async ({ page, browser }) => {
  test.slow()
  await openOffice(page, '/admin/site/journal/intro', 'manager')
  await tick(page.getByRole('checkbox', { name: 'Show the journal' }), false)
  await publish(page)
  const shop = await shopper(browser, page)
  expect((await shop.goto('/journal'))?.status()).toBe(404)
  expect((await shop.goto('/journal/caring-for-cotton-and-linen'))?.status()).toBe(404)
  await shop.goto('/')
  await expect(shop.getByRole('contentinfo')).toBeVisible()
  await expect(shop.locator('a[href^="/journal"]')).toHaveCount(0)
  await openOffice(page, '/admin/site/journal', 'manager')
  await expect(page.getByText('The journal is hidden from the shop.')).toBeVisible()

  await openOffice(page, '/admin/site/journal/intro', 'manager')
  await tick(page.getByRole('checkbox', { name: 'Show the journal' }))
  await publish(page)
  expect((await shop.goto('/journal'))?.status()).toBe(200)
  await shop.goto('/')
  await expect(shop.locator('a[href^="/journal"]').first()).toBeAttached()
  await shop.close()
})

test('a photograph: two uploaded at once, one used on a page, then replaced everywhere it is used', async ({ page, browser }, testInfo) => {
  test.slow()
  const folder = await mkdtemp(join(tmpdir(), 'stitchford-e2e-replace-'))
  const names = [`E2E loom ${testInfo.project.name}`, `E2E bobbins ${testInfo.project.name}`]
  const files = names.map((_, i) => join(folder, `photo-${i}.jpg`))
  for (const [i, file] of files.entries()) await writeFile(file, await sharp({ create: { width: 2400, height: 1600, channels: 3, background: { r: 90 + i * 80, g: 110, b: 120 } } }).jpeg().toBuffer())
  try {
    await openOffice(page, '/admin/site/photographs', 'manager')
    await page.getByLabel('Photographs to upload').setInputFiles(files)
    await expect(page.getByLabel('Name', { exact: true })).toHaveCount(2)
    // Whose the fields are is said with them: two photographs, each a group by its name.
    for (const [i, name] of names.entries()) {
      const photograph = page.getByRole('group', { name: `photo ${i}` })
      await photograph.getByLabel('Description', { exact: true }).fill(i ? 'Bobbins of blue thread on a shelf.' : 'A loom threaded with white cotton.')
      await photograph.getByLabel('Name', { exact: true }).fill(name)
    }
    await page.getByRole('button', { name: 'Save details' }).click()
    await expect(page.getByRole('link', { name: names[0]! })).toBeVisible()
    const photos = await db<{ id: number; url: string }[]>`select id, url from media where name in ${db(names)} order by name desc`
    uploadedFiles.push(...photos.map((photo) => photo.url))
    const [loom, bobbins] = photos

    // A help page with the first photograph.
    await openOffice(page, '/admin/site/pages/new', 'manager')
    await page.getByLabel('Title', { exact: true }).fill('How our fabric is woven')
    await page.getByLabel('Web address, after /help/').fill(`weaving-${testInfo.project.name}`)
    await page.getByLabel('Description for search engines', { exact: true }).fill('How the cotton for our shirts is spun, dyed and woven, from the yarn on the loom to the finished length of fabric.')
    await page.getByRole('button', { name: /^Remove Paragraph/ }).click()
    await page.getByRole('button', { name: 'Add section', exact: true }).click()
    await page.getByRole('group', { name: 'Choose a section type' }).getByRole('button', { name: /^Photograph\b(?!s)/ }).click()
    const figure = page.locator('[data-section]').last()
    await figure.getByRole('button', { name: 'Choose photograph' }).click()
    const picker = page.getByRole('dialog', { name: 'Choose photograph' })
    await picker.getByLabel('Search photographs').fill(names[0]!)
    await picker.getByRole('button', { name: new RegExp(names[0]!) }).click()
    await expect(picker).toBeHidden()
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(toast(page, / added and published\.$/)).toBeVisible()
    await expect(page).toHaveURL(/\/admin\/site\/pages\/\d+$/)
    const editorUrl = page.url()
    const shop = await shopper(browser, page)
    await shop.goto(`/help/weaving-${testInfo.project.name}`)
    await expect(shop.getByRole('img', { name: 'A loom threaded with white cotton.' })).toBeVisible()

    await openOffice(page, `/admin/site/photographs/${loom!.id}`, 'manager')
    await page.getByRole('button', { name: 'Replace this photograph everywhere' }).click()
    const form = page.getByRole('form', { name: `Replace ${names[0]}` })
    await form.getByRole('button', { name: 'Choose photograph' }).click()
    const again = page.getByRole('dialog', { name: 'Choose photograph' })
    await again.getByLabel('Search photographs').fill(names[1]!)
    await again.getByRole('button', { name: new RegExp(names[1]!) }).click()
    await expect(again).toBeHidden()
    await form.getByRole('button', { name: 'Replace everywhere' }).click()
    await expect(toast(page, /^Photograph replaced in /)).toBeVisible()
    await expect(page.getByText('Not in use.').filter({ visible: true })).toHaveCount(1)
    await shop.goto(`/help/weaving-${testInfo.project.name}`)
    await expect(shop.getByRole('img', { name: 'Bobbins of blue thread on a shelf.' })).toBeVisible()
    await expect(shop.getByRole('img', { name: 'A loom threaded with white cotton.' })).toHaveCount(0)
    await shop.close()

    await openOffice(page, editorUrl, 'manager')
    await removePage(page)
    for (const photo of [loom!, bobbins!]) {
      await openOffice(page, `/admin/site/photographs/${photo.id}`, 'manager')
      await page.getByRole('button', { name: 'Remove photograph' }).click()
      await page.getByRole('dialog').getByRole('button', { name: 'Remove photograph' }).click()
      await expect(page).toHaveURL(/\/admin\/site\/photographs$/)
    }
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
})

test('writing a page: a section moved to a place, unsaved words offered again, and the draft seen at a phone’s width', async ({ page }, testInfo) => {
  const isPhone = testInfo.project.name === 'phone'
  const [faqs] = await db<{ id: number }[]>`select id from content_pages where href = '/help/faqs'`
  const path = `/admin/site/pages/${faqs!.id}`
  await openOffice(page, path, 'manager')
  await expect(page).toHaveTitle(/^Frequently asked questions/)
  const intro = page.getByRole('textbox', { name: /^Introduction/ })
  const was = await intro.inputValue()
  await intro.fill('Answers to the questions customers ask us most often.')

  // The first section, moved to the end in one step and named as moved.
  const sections = page.locator('[data-section]')
  const first = sections.first().getByRole('button', { expanded: false }).first()
  const name = (await first.textContent())!.replace(/^Heading/, '').replace(/, closed$/, '').trim()
  await first.click()
  await sections.first().getByLabel('Move to position').selectOption({ index: (await sections.count()) - 1 })
  await sections.first().getByRole('button', { name: /^Move (?!.*(up|down)$)/ }).click()
  await expect(sections.last()).toContainText(name)

  // The tab is closed by mistake: the words are offered again.
  await page.waitForTimeout(600)
  page.once('dialog', (dialog) => dialog.accept())
  await page.reload()
  await expect(page.getByText('You have unsaved changes on this screen.')).toBeVisible()
  await expect(intro).toHaveValue(was)
  await page.getByRole('button', { name: 'Restore changes' }).click()
  await expect(intro).toHaveValue('Answers to the questions customers ask us most often.')
  await expect(sections.last()).toContainText(name)

  const [preview] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button', { name: 'Save and preview' }).click()])
  await expect(preview.getByRole('region', { name: 'Preview' })).toBeVisible({ timeout: 30_000 })
  await expect(preview.getByText('Answers to the questions customers ask us most often.')).toBeVisible()
  if (!isPhone) {
    await preview.getByRole('button', { name: 'Phone width' }).click()
    const phone = preview.frameLocator('iframe[title="Preview at phone width"]')
    await expect(phone.getByRole('button', { name: 'Menu' })).toBeVisible()
    await expect(phone.getByText('Answers to the questions customers ask us most often.')).toBeVisible()
  }
  await preview.close()

  // Put back: the draft is discarded, and the shop never changed.
  await page.getByRole('button', { name: 'Discard changes' }).click()
  await page.getByRole('dialog', { name: 'Discard changes?' }).getByRole('button', { name: 'Discard changes' }).click()
  await expect(toast(page, /^Page changes discarded\./)).toBeVisible()
  await expect(intro).toHaveValue(was)
})

test('standard wording: the empty bag’s words and Page not found’s heading changed, seen in the shop, and put back', async ({ page, browser }) => {
  await openOffice(page, '/admin/site/wording', 'manager')
  const bag = page.getByRole('region', { name: 'Empty bag' })
  await bag.getByRole('textbox', { name: /Text/ }).fill('Your next shirt will wait for you here.')
  const missing = page.getByRole('region', { name: 'Page not found' })
  await missing.getByRole('textbox', { name: /Heading/ }).fill('This page has moved')
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(toast(page, 'Standard wording saved.')).toBeVisible()

  const shop = await shopper(browser, page)
  await shop.goto('/bag')
  await expect(shop.getByText('Your next shirt will wait for you here.').first()).toBeVisible()
  expect((await shop.goto('/help/nowhere'))?.status()).toBe(404)
  await expect(shop.getByRole('heading', { level: 1, name: 'This page has moved' })).toBeVisible()

  await restoreStarting(page)
  await shop.goto('/bag')
  await expect(shop.getByText('Your next shirt will wait for you here.')).toHaveCount(0)
  await expect(shop.getByText('Your bag is empty').first()).toBeVisible()
  await shop.close()
})

test('standard wording: the headings of the order confirmation and the notes of Track an order changed, seen in the shop, and put back', async ({ page, browser }) => {
  test.slow()
  const shop = await shopper(browser, page)
  await addToBag(shop, 'the-poplin-shirt', 'L')
  await openCheckout(shop)
  await fillCheckout(shop, '400050', /Mumbai/)
  const number = await placeInCash(shop)
  await expect(shop.getByRole('heading', { name: 'What happens next' })).toBeVisible()
  await expect(shop.getByRole('heading', { name: 'Save your details for next time' })).toBeVisible()

  await openOffice(page, '/admin/site/wording', 'manager')
  const order = page.getByRole('region', { name: 'Order confirmation' })
  await order.getByRole('textbox', { name: 'Order confirmation: Heading', exact: true }).fill('Thank you for your order')
  await order.getByRole('textbox', { name: /^Order confirmation: Text/ }).fill('Every shirt is checked by hand before it is packed.')
  await order.getByRole('textbox', { name: /Heading above the steps/ }).fill('Your order from here')
  const track = page.getByRole('region', { name: 'Track an order' })
  await track.getByRole('textbox', { name: /Introduction/ }).fill('')
  await track.getByRole('textbox', { name: /Heading of the note about help/ }).fill('Need help with your order?')
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(toast(page, 'Standard wording saved.')).toBeVisible()

  await shop.goto(`/order/${number}`)
  await expect(shop.getByRole('heading', { level: 1, name: 'Thank you for your order, Meera' })).toBeVisible()
  await expect(shop.getByText('Every shirt is checked by hand before it is packed.')).toBeVisible()
  await expect(shop.getByRole('heading', { name: 'Your order from here' })).toBeVisible()
  await shop.goto('/track')
  await expect(shop.getByRole('heading', { name: 'Need help with your order?' })).toBeVisible()
  await expect(shop.getByText(/^Enter the order number from your confirmation email and/)).toHaveCount(0)
  await expectNoOverflow(shop)

  await restoreStarting(page)
  await shop.goto('/track')
  await expect(shop.getByRole('heading', { name: 'Cannot find your order number?' })).toBeVisible()
  await expect(shop.getByText(/^Enter the order number from your confirmation email and/)).toBeVisible()
  await shop.goto(`/order/${number}`)
  await expect(shop.getByRole('heading', { level: 1, name: 'Thank you, Meera' })).toBeVisible()
  await shop.close()
})

test('the terms: published with Last updated set to today, and put back', async ({ page, browser }) => {
  const [terms] = await db<{ id: number; date: string }[]>`select id, published->>'updated' as date from content_pages where href = '/legal/terms'`
  await openOffice(page, `/admin/site/pages/${terms!.id}`, 'manager')
  const date = page.getByRole('textbox', { name: /^Last updated/ })
  const setToday = page.getByRole('checkbox', { name: 'Set Last updated to today' })
  await expect(setToday).toHaveCount(0)
  await date.fill('2026-10-01')
  await page.getByRole('textbox', { name: /^Introduction/ }).fill('The terms of every order placed with us.')
  await expect(setToday).toBeChecked()
  await publish(page)
  await expect(date).not.toHaveValue('2026-10-01')
  const now = new Date()
  const today = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(now)
  const shop = await shopper(browser, page)
  await shop.goto('/legal/terms')
  await expect(shop.getByText('The terms of every order placed with us.')).toBeVisible()
  await expect(shop.getByRole('main').getByText(new RegExp(`Last updated.*${today}`)).first()).toBeVisible()

  // The original terms come back with their own date, unless the tick, offered for any date before today, sets it to today.
  await restoreStarting(page)
  if (terms!.date < new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now)) await tick(setToday, false)
  await publish(page)
  await expect(page.getByText('Unpublished changes', { exact: true })).toHaveCount(0)
  const [after] = await db<{ date: string }[]>`select published->>'updated' as date from content_pages where id = ${terms!.id}`
  expect(after!.date).toBe(terms!.date)
  await shop.close()
})

test('Credits: taken off the shop once nothing links to it, after a warning, and published again', async ({ page, browser }) => {
  test.slow()
  const [credits] = await db<{ id: number }[]>`select id from content_pages where href = '/credits'`
  const editor = `/admin/site/pages/${credits!.id}`
  // The terms link to it, so it stays until they do not.
  const [terms] = await db<{ id: number }[]>`select id from content_pages where href = '/legal/terms'`
  await openOffice(page, editor, 'manager')
  const takeOff = page.getByRole('region', { name: 'Unpublish this page' })
  await expect(page.getByRole('region', { name: 'Links to this page' }).getByRole('link', { name: /Terms/ })).toHaveAttribute('href', `/admin/site/pages/${terms!.id}`)
  await expect(takeOff.getByText(/It can be unpublished once the links above are gone\./)).toBeVisible()
  await expect(takeOff.getByRole('button', { name: 'Unpublish' })).toHaveCount(0)
  await openOffice(page, `/admin/site/pages/${terms!.id}`, 'manager')
  const licences = page.locator('[data-section]').filter({ hasText: 'The text, images and designs on this website' })
  await openSection(licences)
  await licences.getByLabel('Text', { exact: true }).fill('The text, images and designs on this website are owned by us or by our licensors.')
  await publish(page)
  await openOffice(page, editor, 'manager')
  await expect(takeOff.getByText(/This is a fixed page, so it cannot be removed\.$/)).toBeVisible()
  await takeOff.getByRole('button', { name: 'Unpublish' }).click()
  const dialog = page.getByRole('dialog', { name: 'Unpublish /credits?' })
  await expect(dialog.getByText(/PIN code data used for delivery estimates must be credited/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Unpublish page' }).click()
  await expect(toast(page, 'Page /credits unpublished. Its content is kept as a draft.')).toBeVisible()
  const shop = await shopper(browser, page)
  expect((await shop.goto('/credits'))?.status()).toBe(404)
  await publish(page)
  expect((await shop.goto('/credits'))?.status()).toBe(200)
  await openOffice(page, `/admin/site/pages/${terms!.id}`, 'manager')
  await restoreStarting(page)
  await publish(page)
  await shop.close()
})
