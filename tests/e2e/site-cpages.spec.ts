import { mkdtemp, readdir, rm, rmdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, test, tick, type Browser, type Locator, type Page } from './base'
import postgres from 'postgres'
import { anotherAddress, linkTo } from './office'
import sharp from 'sharp'

/*
 * Site, Pages and Site, Journal in the browser, at 1440 px (desktop) and 390 px (phone), on a
 * production build: a text longer than its field is taken whole, and refused when the page is
 * published; Add link writes any address so that it is read back whole, and words that only look like
 * a link are pointed out; a help page added and published opens on the shop at once (200), is linked from
 * the footer through Menus and footer, cannot be taken off the shop while linked, and once unlinked
 * is taken off (404 at once) and removed; a journal story written with an uploaded photograph and a
 * product, previewed as a draft, published onto the journal and its own page, then removed; the
 * returns page's words given a fact from the facts menu, seen with the live value on the shop and put
 * back from the history; an assistant reads the editors but cannot change them. Every test puts
 * back what it changed, through the office (so the shop's cache follows), and the files it uploaded.
 */

const db = postgres(process.env.TEST_DATABASE_URL ?? 'postgres://tenter:tenter@127.0.0.1:5432/tenter_test', { max: 1 })
const PASSWORD = 'stitchford-office-2026'
const EMAIL = { owner: 'priya@stitchford.com', manager: 'arjun@stitchford.com', assistant: 'neha@stitchford.com' } as const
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
  // A test that stopped half way leaves things behind: put them back.
  const [menus] = await db<{ published: unknown }[]>`select published from site_documents where key = 'settings.menus'`
  if (JSON.stringify(menus?.published ?? '').includes('/help/shirt-care-')) await restoreStarting(browser, '/admin/site/menus', { publish: true })
  const [returns] = await db<{ id: number; version: number }[]>`select id, version from content_pages where href = '/help/returns'`
  if (returns && returns.version > 1) await restoreStarting(browser, `/admin/site/pages/${returns.id}`, { publish: true })
  for (const href of ['/legal/terms']) {
    const [row] = await db<{ id: number; version: number }[]>`select id, version from content_pages where href = ${href}`
    if (row && row.version > 1) await restoreStarting(browser, `/admin/site/pages/${row.id}`, { publish: true })
  }
  const [journal] = await db<{ version: number }[]>`select version from site_documents where key = 'journal.index'`
  if (journal && journal.version > 1) await restoreStarting(browser, '/admin/site/journal/intro', { publish: true })
  const [care] = await db<{ id: number; version: number }[]>`select id, version from journal_stories where slug = 'caring-for-cotton-and-linen'`
  if (care && care.version > 1) await restoreStarting(browser, `/admin/site/journal/${care.id}`, { publish: true })
  await db`delete from content_pages where href like '/help/shirt-care-%'`
  await db`delete from journal_stories where slug like 'mending-a-favourite-shirt-%'`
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

/** A confirmation in the toast region (the words are also in a live region for screen readers); the newest when the same words show twice. */
function toast(page: Page, text: string | RegExp) {
  return page.getByRole('region', { name: 'Notifications' }).getByText(text).last()
}

async function removeUpload(url: string) {
  if (!/^\/uploads\/site\/\d{4}\/[a-z0-9-]+\.jpg$/.test(url)) return
  const file = join(process.cwd(), 'public', url)
  await rm(file, { force: true })
  if (!(await readdir(dirname(file)).catch(() => ['?'])).length) await rmdir(dirname(file)).catch(() => {})
}

/** Restores an editor's first version ("Starting content") through the office, and publishes it where it becomes a draft. */
async function restoreStarting(browser: Browser, path: string, options: { publish?: boolean } = {}) {
  const context = await browser.newContext()
  const page = await context.newPage()
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
  await signIn(page, 'owner', path)
  // The history lists the latest ten versions first: in a long run, after every spec's changes to
  // the same screen, the starting version may be among the older ones.
  const starting = page.getByRole('listitem').filter({ hasText: 'Starting content' })
  const showAll = page.getByRole('button', { name: /^Show all \d+ versions$/ })
  await expect(starting.or(showAll).first()).toBeVisible()
  if (!(await starting.count())) await showAll.click()
  await starting.getByRole('button', { name: 'Restore' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Restore version 1' }).click()
  await expect(toast(page, /Version 1 restored|version 1 restored/)).toBeVisible()
  if (options.publish) {
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(toast(page, / published\./)).toBeVisible()
  }
  await context.close()
}

/** No sideways scrolling at this width. */
async function expectNoOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
}

/** A section of the BlockEditor, by its place in the list (1 is the first). */
function section(page: Page, place: number | 'last'): Locator {
  const rows = page.locator('[data-section]')
  return place === 'last' ? rows.last() : rows.nth(place - 1)
}

test('a text longer than its field is taken whole and counted, and the page is not published with it', async ({ page }) => {
  await signIn(page, 'manager', '/admin/site/pages/new')
  await page.getByLabel('Title', { exact: true }).fill('Shirt care')
  await page.getByLabel('Description for search engines', { exact: true }).fill('How to wash, dry and iron a cotton or linen shirt so that it keeps its size and colour, and what the symbols on its label mean.')
  const text = section(page, 1).getByLabel('Text', { exact: true })
  const pasted = 'We make shirts in linen and cotton, cut and finished with care. '.repeat(40).trim()
  await text.fill(pasted)
  await expect(text).toHaveValue(pasted)
  await expect(section(page, 1).getByText('2,559 of 1,500 characters: 1,059 too many.')).toBeVisible()
  await expectNoOverflow(page)
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(section(page, 1).getByRole('alert')).toHaveText('Keep the paragraph to 1,500 characters.')
  await expect(text).toBeFocused()
  await expect(page).toHaveURL(/\/admin\/site\/pages\/new$/)
})

test('a link is added to an address with round brackets, and words that only look like a link are pointed out', async ({ page }) => {
  await signIn(page, 'manager', '/admin/site/pages/new')
  const text = section(page, 1).getByLabel('Text', { exact: true })
  const add = async (words: string, address: string) => {
    await section(page, 1).getByRole('button', { name: 'Add link' }).click()
    const panel = section(page, 1).getByRole('group', { name: 'Add link' })
    await panel.getByLabel('Link text').fill(words)
    await (await anotherAddress(page, panel)).fill(address)
    await panel.getByRole('button', { name: 'Insert link' }).click()
    await expect(panel).toHaveCount(0)
  }
  await text.fill('Read about')
  await add('Madras cotton', 'https://en.wikipedia.org/wiki/Madras_(cloth)')
  await expect(text).toHaveValue('Read about [Madras cotton](https://en.wikipedia.org/wiki/Madras_(cloth))')
  // Brackets that are not in pairs would end the address early.
  await add('and linen', 'https://example.com/linen_(1')
  await expect(text).toHaveValue('Read about [Madras cotton](https://en.wikipedia.org/wiki/Madras_(cloth)) [and linen](https://example.com/linen_%281)')
  await expect(section(page, 1).getByText('Shown as: Read about Madras cotton and linen', { exact: true })).toBeVisible()
  await expect(section(page, 1).getByText('Correct before publishing:')).toHaveCount(0)

  await text.fill('Read about [our fabrics](our fabrics).')
  await expect(section(page, 1).getByText('Text: “[our fabrics](our fabrics)” is not recognised as a link. Please remove it and use Add link.')).toBeVisible()
  await expectNoOverflow(page)
})

test('a help page: added and published, opened on the shop, linked from the footer, taken off the shop, and removed once unlinked', async ({ page, browser }, testInfo) => {
  const isPhone = testInfo.project.name === 'phone'
  const slug = `shirt-care-${testInfo.project.name}`
  const href = `/help/${slug}`
  const [policies] = await db<{ published: { returnDays: number } }[]>`select published from site_documents where key = 'settings.policies'`
  const days = policies!.published.returnDays

  await signIn(page, 'manager', '/admin/site/pages')
  await expect(page.getByRole('heading', { level: 1, name: 'Pages' })).toBeVisible()
  await expect(page.getByRole('table', { name: 'Help pages' }).getByRole('link', { name: 'Returns & exchanges' })).toBeVisible()
  await page.getByRole('link', { name: 'Add page' }).click()
  await expect(page).toHaveURL(/\/admin\/site\/pages\/new$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Add page' })).toBeVisible()
  await expect(page.getByLabel('Page type')).toHaveValue('help')

  // The address follows the title until staff type their own.
  await page.getByLabel('Title', { exact: true }).fill('Shirt care')
  await expect(page.getByLabel('Web address, after /help/')).toHaveValue('shirt-care')
  await page.getByLabel('Web address, after /help/').fill(slug)
  await page.getByLabel('Description for search engines', { exact: true }).fill('How to wash, dry and iron a cotton or linen shirt so that it keeps its size and colour, and what the symbols on its label mean.')
  await expect(page.getByText(/^127 of 160 characters, including details inserted from Settings\.$/)).toBeVisible()
  await page.getByRole('textbox', { name: 'Introduction (optional)', exact: true }).fill('Return any shirt unworn within {{returnDays}} days of delivery.')

  // The blank page's first section: an empty paragraph, open and ready for its words.
  await expect(section(page, 1).getByRole('button', { name: /^Paragraph Empty/ })).toHaveAttribute('aria-expanded', 'true')
  await section(page, 1).getByLabel('Text', { exact: true }).fill('At 30 °C with similar colours.\n[Read the size guide](/help/size-guide) to see how each shirt is measured.')
  await expectNoOverflow(page)
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(toast(page, `Page ${href} added and published.`)).toBeVisible()
  await expect(page).toHaveURL(/\/admin\/site\/pages\/\d+$/)
  const editorUrl = page.url()
  await expect(page.getByRole('heading', { level: 1, name: 'Shirt care' })).toBeVisible()

  // On the shop at once, with the fact filled in from the live settings.
  const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
  const opened = await shop.goto(href)
  expect(opened?.status()).toBe(200)
  await expect(shop.getByRole('heading', { level: 1, name: 'Shirt care' })).toBeVisible()
  await expect(shop.getByText(`Return any shirt unworn within ${days} days of delivery.`)).toBeVisible()
  await expect(shop.locator('#main').getByRole('link', { name: 'Read the size guide' })).toHaveAttribute('href', '/help/size-guide')
  // In the lines it was typed in.
  await expect(shop.locator('#main p').filter({ hasText: 'Read the size guide' })).toHaveText(/similar colours\.\nRead the size guide/, { useInnerText: true })

  // Linked from the footer's first column, chosen by its name in Menus and footer.
  await page.goto('/admin/site/menus')
  const column = page.getByRole('group', { name: 'Links under Customer care' })
  await column.getByRole('button', { name: 'Add link' }).click()
  // The column's six starting links (no Gift cards since STITCHFORD.md §5), then this one, which takes the page's name for its words.
  const link = column.getByRole('group', { name: 'Link 7' })
  await linkTo(page, link, 'Shirt care')
  await expect(link.getByLabel('Link text')).toHaveValue('Shirt care')
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(toast(page, 'Menus and footer published.')).toBeVisible()

  await shop.goto('/help/delivery')
  // The footer is in the page (twice on phones: its columns open from their headings there).
  await expect(shop.locator(`footer a[href="${href}"]`).first()).toBeAttached()
  if (!isPhone) {
    await shop.locator('footer').getByRole('link', { name: 'Shirt care' }).click()
    await expect(shop).toHaveURL(new RegExp(`${href}$`))
    await expect(shop.getByRole('heading', { level: 1, name: 'Shirt care' })).toBeVisible()
  }

  // The editor says where the page is linked from; it can be taken off the shop, but not removed, while it is.
  await page.goto(editorUrl)
  const links = page.getByRole('region', { name: 'Links to this page' })
  const takeOff = page.getByRole('region', { name: /remove this page$/i })
  await expect(links.getByRole('link', { name: 'Menus and footer' })).toHaveAttribute('href', '/admin/site/menus')
  await expect(takeOff.getByRole('button', { name: 'Remove page' })).toHaveCount(0)

  // Taken off the shop: 404 at once, its words kept as a draft, and the footer leaves its link out.
  await takeOff.getByRole('button', { name: 'Unpublish' }).click()
  const offDialog = page.getByRole('dialog', { name: `Unpublish ${href}?` })
  await expect(offDialog.getByRole('link', { name: 'Menus and footer' })).toBeVisible()
  await offDialog.getByRole('button', { name: 'Unpublish page' }).click()
  await expect(toast(page, `Page ${href} unpublished. Its content is kept as a draft.`)).toBeVisible()
  const gone = await shop.goto(href)
  expect(gone?.status()).toBe(404)
  await shop.goto('/help/delivery')
  await expect(shop.locator(`footer a[href="${href}"]`)).toHaveCount(0)

  // Unlinked: the footer is as it was, and the page can be removed.
  await links.getByRole('link', { name: 'Menus and footer' }).click()
  await expect(page).toHaveURL(/\/admin\/site\/menus$/)
  await page.getByRole('group', { name: 'Links under Customer care' }).getByRole('button', { name: 'Remove Shirt care' }).click()
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(toast(page, 'Menus and footer published.')).toBeVisible()
  await page.goto(editorUrl)

  // Removed: back to the list, kept under Removed, and still 404.
  await expect(takeOff.getByRole('button', { name: 'Unpublish' })).toHaveCount(0)
  await takeOff.getByRole('button', { name: 'Remove page' }).click()
  await page.getByRole('dialog', { name: `Remove ${href}?` }).getByRole('button', { name: 'Remove page' }).click()
  await expect(page).toHaveURL(/\/admin\/site\/pages$/)
  await expect(toast(page, `Page ${href} removed.`)).toBeVisible()
  await expect(page.getByRole('link', { name: 'Shirt care', exact: true })).toHaveCount(0)
  await expect(page.getByRole('region', { name: /^Removed/ }).getByText('Shirt care').first()).toBeVisible()
  expect((await shop.goto(href))?.status()).toBe(404)
  await shop.close()
})

test('a journal story: written with an uploaded photograph and a product, previewed as a draft, published, then removed', async ({ page, browser }, testInfo) => {
  const isPhone = testInfo.project.name === 'phone'
  const slug = `mending-a-favourite-shirt-${testInfo.project.name}`
  const title = 'Mending a favourite shirt'
  const photoName = `E2E mending table ${testInfo.project.name}`
  const alt = 'A tailor turns the collar of a white shirt at a wooden table.'
  const folder = await mkdtemp(join(tmpdir(), 'stitchford-e2e-story-'))
  const file = join(folder, 'mending-table.jpg')
  await writeFile(file, await sharp({ create: { width: 2400, height: 1600, channels: 3, background: { r: 96, g: 104, b: 110 } } }).jpeg().toBuffer())

  try {
    await signIn(page, 'manager', '/admin/site/journal')
    await expect(page.getByRole('heading', { level: 1, name: 'Journal' })).toBeVisible()
    await page.getByRole('link', { name: 'Add story' }).click()
    await expect(page).toHaveURL(/\/admin\/site\/journal\/new$/)

    await page.getByLabel('Title', { exact: true }).fill(title)
    await page.getByLabel('Web address, after /journal/').fill(slug)
    await page.getByLabel('Summary', { exact: true }).fill('A shirt worn for ten summers comes back to us for its collar.')
    await page.getByLabel('Description for search engines', { exact: true }).fill('How we mend a cotton shirt worn for ten summers: the collar turned, the cuffs mended and the buttons sewn on again.')
    await page.getByLabel('Category', { exact: true }).selectOption('Care')
    await page.getByLabel('Written by').fill('Meera Iyer')

    // The photograph at the top, uploaded in place.
    const hero = page.getByRole('group', { name: 'Main photograph', exact: true })
    await hero.getByRole('button', { name: 'Choose photograph' }).click()
    const drawer = page.getByRole('dialog', { name: 'Choose photograph' })
    await drawer.getByRole('button', { name: 'Upload photograph' }).click()
    await drawer.getByLabel('Photograph', { exact: true }).setInputFiles(file)
    await drawer.getByLabel('Name').fill(photoName)
    await drawer.getByLabel('Description').fill(alt)
    await drawer.getByRole('button', { name: 'Upload and use' }).click()
    // The panel closes (it is called Change photograph now a photograph is chosen), and the description waits beside it.
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(hero.getByRole('textbox', { name: 'Description', exact: true })).toBeFocused()
    await expect(hero.getByRole('textbox', { name: 'Description', exact: true })).toHaveValue(alt)
    const [media] = await db<{ url: string }[]>`select url from media where name = ${photoName}`
    uploadedFiles.push(media!.url)

    // The words, and a piece to shop.
    await expect(section(page, 1).getByRole('button', { name: /^Paragraph Empty/ })).toHaveAttribute('aria-expanded', 'true')
    await section(page, 1).getByLabel('Text', { exact: true }).fill('The collar goes first. We unpick it, turn it so the worn edge sits inside, and sew it on again with the same thread.')
    await expect(page.getByText(/^Reading time: 2-minute read, calculated automatically/)).toBeVisible()
    await page.getByRole('group', { name: 'Shop the story' }).getByRole('button', { name: 'Add products' }).click()
    const products = page.getByRole('dialog', { name: 'Add products' })
    await products.getByLabel('Search products').fill('Oxford Shirt')
    await tick(products.getByRole('checkbox', { name: /^The Oxford Shirt/ }))
    await products.getByRole('button', { name: 'Add 1 product' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByRole('group', { name: 'Shop the story' }).getByRole('listitem').filter({ hasText: 'The Oxford Shirt' })).toHaveCount(1)
    await expectNoOverflow(page)

    await page.getByRole('button', { name: 'Save draft' }).click()
    await expect(toast(page, 'Story added as a draft. Publish it to show it in the journal.')).toBeVisible()
    await expect(page).toHaveURL(/\/admin\/site\/journal\/\d+$/)
    const editorUrl = page.url()
    const id = editorUrl.split('/').at(-1)

    // The draft is not on the journal; staff see it in the shop's own frame.
    const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
    expect((await shop.goto(`/journal/${slug}`))?.status()).toBe(404)
    await expect(page.getByRole('link', { name: /Preview/ })).toHaveAttribute('href', `/admin/preview/stories/${id}`)
    const preview = await page.context().newPage()
    await preview.setViewportSize(page.viewportSize() ?? { width: 1440, height: 900 })
    await preview.goto(`/admin/preview/stories/${id}`)
    await expect(preview.getByRole('region', { name: 'Preview' }).getByText(`You are viewing the draft of ${title}`)).toBeVisible()
    await expect(preview.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await expect(preview.getByRole('img', { name: alt })).toBeVisible()
    await expect(preview.getByRole('heading', { name: 'Shop the story' })).toBeVisible()
    await expect(preview.getByRole('list', { name: 'Shop the story' }).getByRole('link', { name: /The Oxford Shirt/ }).first()).toBeVisible()
    await expect(preview.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/)
    await preview.close()

    // Published: first on the journal (it is the newest) and on its own page.
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(toast(page, 'Story published.')).toBeVisible()
    expect((await shop.goto('/journal'))?.status()).toBe(200)
    await shop.getByRole('link', { name: new RegExp(title) }).first().click()
    await expect(shop).toHaveURL(new RegExp(`/journal/${slug}$`))
    await expect(shop.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await expect(shop.getByText('Written by Meera Iyer.')).toBeVisible()
    await expect(shop.getByRole('img', { name: alt })).toBeVisible()
    const shopTheStory = shop.getByRole('list', { name: 'Shop the story' })
    await expect(shopTheStory.getByRole('link', { name: /The Oxford Shirt/ }).first()).toBeVisible()
    if (isPhone) await expectNoOverflow(shop)

    // Taken off the journal (404 at once) and removed.
    await page.goto(editorUrl)
    const takeOff = page.getByRole('region', { name: /remove this story$/i })
    await takeOff.getByRole('button', { name: 'Unpublish' }).click()
    await page.getByRole('dialog', { name: `Unpublish /journal/${slug}?` }).getByRole('button', { name: 'Unpublish story' }).click()
    await expect(toast(page, 'Story unpublished. Its content is kept as a draft.')).toBeVisible()
    expect((await shop.goto(`/journal/${slug}`))?.status()).toBe(404)
    await shop.goto('/journal')
    await expect(shop.getByRole('link', { name: new RegExp(title) })).toHaveCount(0)
    await takeOff.getByRole('button', { name: 'Remove story' }).click()
    await page.getByRole('dialog', { name: `Remove /journal/${slug}?` }).getByRole('button', { name: 'Remove story' }).click()
    await expect(page).toHaveURL(/\/admin\/site\/journal$/)
    await shop.close()
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
})

test('the returns page’s words take a fact from the facts menu, and the shop shows its value now', async ({ page, browser }, testInfo) => {
  test.skip(testInfo.project.name === 'phone', 'Once is enough: the facts menu is the same at every width, and the phone runs the other editors.')
  const [policies] = await db<{ published: { promises: { pickupHours: string } } }[]>`select published from site_documents where key = 'settings.policies'`
  const pickup = policies!.published.promises.pickupHours

  await signIn(page, 'manager', '/admin/site/pages')
  await page.getByRole('link', { name: 'Returns & exchanges' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Returns & exchanges' })).toBeVisible()
  await expect(page.getByRole('link', { name: /View in shop/ })).toHaveAttribute('href', '/help/returns')

  // A paragraph added at the end, its fact chosen from the menu (never typed).
  await page.getByRole('button', { name: 'Add section', exact: true }).click()
  await page.getByRole('group', { name: 'Choose a section type' }).getByRole('button', { name: /^Paragraph/ }).click()
  const added = section(page, 'last')
  const words = added.getByLabel('Text', { exact: true })
  await expect(words).toBeFocused()
  await words.fill('Couriers collect returns ')
  await added.getByRole('button', { name: 'Insert from Settings' }).click()
  const facts = page.getByRole('dialog', { name: 'Insert from Settings' })
  await facts.getByRole('button', { name: /^Pickup hours/ }).click()
  await expect(facts).toBeHidden()
  await expect(words).toHaveValue('Couriers collect returns {{pickupHours}}')
  await words.press('End')
  await words.pressSequentially('.')
  await expect(added.getByRole('button', { name: new RegExp(`^Paragraph Couriers collect returns ${pickup}\\.`) })).toBeVisible()

  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(toast(page, 'Page /help/returns published.')).toBeVisible()
  const shop = await browser.newPage()
  await shop.goto('/help/returns')
  await expect(shop.getByText(`Couriers collect returns ${pickup}.`, { exact: true })).toBeVisible()
  await expect(shop.getByText(/\{\{/)).toHaveCount(0)

  // Put back: the starting words restored as the draft, then published.
  await (await startingVersion(page)).getByRole('button', { name: 'Restore' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Restore version 1' }).click()
  await expect(toast(page, 'Version 1 restored as a draft. Publish it to update the shop.')).toBeVisible()
  await expect(page.getByText(/Couriers collect returns/)).toHaveCount(0)
  await expect(page.getByText('Unpublished changes', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  // The first Publish's toast can still be showing, with the same words: the shop is visited once no
  // draft is left waiting, so after this Publish, not while it is still being saved.
  await expect(page.getByText('Unpublished changes', { exact: true })).toHaveCount(0)
  await expect(toast(page, 'Page /help/returns published.')).toBeVisible()
  await shop.goto('/help/returns')
  await expect(shop.getByText(/Couriers collect returns/)).toHaveCount(0)
  await shop.close()
})

test('a page and a story changed in the office show their new words on the shop’s very first visit', async ({ page, browser }, testInfo) => {
  test.skip(testInfo.project.name === 'phone', 'Once is enough: the shop’s cache is the same at every width.')
  // The office page must not load shop pages itself (its links to the shop are prefetched), so the
  // shop's visit after Publish is the first: Next.js keeps one shell for every page of /legal and of
  // /journal, and it must not answer that visit with the words of before.
  await page.route((url) => /^\/(help|legal|about|journal)(\/|$)/.test(url.pathname), (route) => route.abort())
  const [terms] = await db<{ id: number }[]>`select id from content_pages where href = '/legal/terms'`
  const [story] = await db<{ id: number }[]>`select id from journal_stories where slug = 'caring-for-cotton-and-linen'`
  const intro = 'These terms were brought up to date in the office this morning.'
  const title = 'Caring for cotton and linen, wash by wash'
  try {
    await signIn(page, 'manager', `/admin/site/pages/${terms!.id}`)
    await page.getByRole('textbox', { name: /^Introduction/ }).fill(intro)
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(toast(page, 'Page /legal/terms published.')).toBeVisible()
    const shop = await browser.newPage()
    await shop.goto('/legal/terms')
    await expect(shop.getByText(intro)).toBeVisible()

    await page.goto(`/admin/site/journal/${story!.id}`)
    await page.getByRole('textbox', { name: 'Title', exact: true }).fill(title)
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(toast(page, 'Story published.')).toBeVisible()
    await shop.goto('/journal/caring-for-cotton-and-linen')
    await expect(shop.getByRole('heading', { level: 1 })).toHaveText(title)
    await shop.close()
  } finally {
    await restoreStarting(browser, `/admin/site/pages/${terms!.id}`, { publish: true })
    await restoreStarting(browser, `/admin/site/journal/${story!.id}`, { publish: true })
  }
  const check = await browser.newPage()
  await check.goto('/legal/terms')
  await expect(check.getByText(intro)).toHaveCount(0)
  await check.goto('/journal/caring-for-cotton-and-linen')
  await expect(check.getByRole('heading', { level: 1 })).toHaveText('Caring for cotton and linen')
  await check.close()
})

test('a story naming a product that is no longer in the catalogue: said beside it, with no price, and found by its name once it is there', async ({ page }) => {
  // A draft from before the product was removed. The shop keeps what is published.
  await db`update journal_stories set draft = jsonb_set(published, '{productSlugs}', '["the-khadi-kurta", "the-linen-shirt"]') where slug = 'caring-for-cotton-and-linen'`
  try {
    const [story] = await db<{ id: number }[]>`select id from journal_stories where slug = 'caring-for-cotton-and-linen'`
    await signIn(page, 'manager', `/admin/site/journal/${story!.id}`)
    const products = page.getByRole('group', { name: 'Shop the story' })
    const gone = products.getByRole('listitem').filter({ hasText: 'The khadi kurta' })
    await expect(gone).toContainText('This product is not in the catalogue, so customers do not see it here. Remove it, or choose another product.')
    await expect(gone).not.toContainText(/Free|₹/)
    const linen = products.getByRole('listitem').filter({ hasText: 'The Linen Shirt' })
    await expect(linen).toContainText('₹')
    await expect(linen).not.toContainText('catalogue')
    // Refused, the row says so once.
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(gone.getByRole('alert')).toHaveText('This product is not in the catalogue. Choose another product.')
    await expect(gone).not.toContainText('customers do not see it here')
  } finally {
    await db`update journal_stories set draft = null where slug = 'caring-for-cotton-and-linen'`
  }
})

test('the journal’s introduction: changed on its own screen, published, and shown on the journal', async ({ page, browser }) => {
  // The office page must not load the journal itself, so the shop's visit after Publish is the first.
  await page.route((url) => /^\/journal(\/|$)/.test(url.pathname), (route) => route.abort())
  const intro = 'Notes from the cutting table and the shop, written as the season turns.'
  try {
    await signIn(page, 'manager', '/admin/site/journal/intro')
    const field = page.getByRole('textbox', { name: /^Introduction/ })
    await expect(field).not.toHaveValue(intro)
    await field.fill(intro)
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(toast(page, / published\./)).toBeVisible()
    const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
    await shop.goto('/journal')
    await expect(shop.getByText(intro)).toBeVisible()
    await shop.close()
  } finally {
    await restoreStarting(browser, '/admin/site/journal/intro', { publish: true })
  }
  const check = await browser.newPage()
  await check.goto('/journal')
  await expect(check.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(check.getByText(intro)).toHaveCount(0)
  await check.close()
})

test('an assistant reads the pages and stories but cannot change them', async ({ page }) => {
  await signIn(page, 'assistant', '/admin/site/pages')
  await expect(page.getByRole('heading', { level: 1, name: 'Pages' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Add page' })).toHaveCount(0)
  await page.getByRole('link', { name: 'Returns & exchanges' }).click()
  await expect(page.getByText('You can view this page. Only managers and owners can edit it.')).toBeVisible()
  await expect(page.getByLabel('Title', { exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Publish', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Save draft' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Add section', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Move .* up$/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Restore' })).toHaveCount(0)
  await expect(page.getByRole('region', { name: /remove this page$/i })).toHaveCount(0)
  // A section still opens, to read.
  await section(page, 1).getByRole('button', { name: /^Heading/ }).click()
  await expect(section(page, 1).getByLabel('Heading', { exact: true })).toBeDisabled()
  await expectNoOverflow(page)

  await page.goto('/admin/site/pages/new')
  await expect(page).toHaveURL(/\/admin\/no-access/)

  await page.goto('/admin/site/journal')
  await expect(page.getByRole('link', { name: 'Add story' })).toHaveCount(0)
  const [story] = await db<{ id: number }[]>`select id from journal_stories order by story_date desc limit 1`
  await page.goto(`/admin/site/journal/${story!.id}`)
  await expect(page.getByText('You can view this story. Only managers and owners can edit it.')).toBeVisible()
  await expect(page.getByLabel('Title', { exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Publish', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Add products' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Change photograph' }).first()).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Add section', exact: true })).toHaveCount(0)
})

test('moving between page editors leaves each field its own label and the bar on its own page', async ({ page }) => {
  // The office keeps an editor it has left mounted but hidden (Cache Components), so two editors can be in the page at once.
  await signIn(page, 'manager', '/admin/site/pages')
  await page.getByRole('link', { name: 'Contact us', exact: true }).click()
  await expect(page).toHaveURL(/\/admin\/site\/pages\/\d+$/)
  await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue('Contact us')
  await page.goBack()
  await expect(page).toHaveURL(/\/admin\/site\/pages$/)
  await page.getByRole('link', { name: 'Credits', exact: true }).click()
  await expect(page).toHaveURL(/\/admin\/site\/pages\/\d+$/)
  await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue('Credits')

  // Save draft and Publish send this page's form, and no field shares its id with the hidden editor's.
  const sent = await page.getByRole('button', { name: 'Save draft', exact: true }).evaluate((button) => (button as HTMLButtonElement).form?.querySelector<HTMLInputElement>('input[name="value"]')?.value ?? '{}')
  expect((JSON.parse(sent) as { title?: string }).title).toBe('Credits')
  const shared = await page.evaluate(() => {
    const ids = [...document.querySelectorAll('form [id], section[aria-labelledby] > h2[id]')].map((element) => element.id)
    return ids.filter((id, index) => ids.indexOf(id) !== index)
  })
  expect(shared).toEqual([])
})

test('a section added from the menu takes the keyboard to its first field or chooser', async ({ page }) => {
  // Nothing is saved: the new story is left as it is.
  await signIn(page, 'manager', '/admin/site/journal/new')
  const expected: [RegExp, (focused: Locator) => Promise<void>][] = [
    [/^Photograph\b(?! side)/, (focused) => expect(focused).toHaveAccessibleName('Choose photograph')],
    // A gallery's first photograph cannot move up: its chooser takes the focus, not that button.
    [/^Photographs side by side/, (focused) => expect(focused).toHaveAccessibleName('Choose photograph')],
    [/^Product/, (focused) => expect(focused).toHaveAccessibleName('Add product')],
    [/^Table/, (focused) => expect(focused).toHaveAccessibleName('Caption')],
  ]
  for (const [kind, check] of expected) {
    const add = page.getByRole('button', { name: 'Add section', exact: true })
    await add.focus()
    await page.keyboard.press('Enter')
    // The list opens on its first kind, and Tab leads on to the others.
    const option = page.getByRole('button', { name: kind }).first()
    for (let i = 0; i < 20 && !(await option.evaluate((button) => button === document.activeElement)); i++) await page.keyboard.press('Tab')
    await expect(option).toBeFocused()
    await page.keyboard.press('Enter')
    const focused = page.locator(':focus')
    await expect(focused).toHaveCount(1)
    expect(await focused.evaluate((element) => element.closest('[data-section]') === [...document.querySelectorAll('[data-section]')].at(-1))).toBe(true)
    await check(focused)
    // On with Tab: Enter on another control straight after this one would be one press too many (src/ui/steady-press.ts).
    await page.keyboard.press('Tab')
  }
})
