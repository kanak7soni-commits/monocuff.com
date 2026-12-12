import { mkdtemp, readdir, rm, rmdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test'
import postgres from 'postgres'
import sharp from 'sharp'

/*
 * Site, Pages and Site, Journal in the browser, at 1440 px (desktop) and 390 px (phone), on a
 * production build: a help page added and published opens on the shop at once (200), is linked from
 * the footer through Menus and footer, cannot be taken off the shop while linked, and once unlinked
 * is taken off (404 at once) and removed; a journal story written with an uploaded photograph and a
 * product, previewed as a draft, published onto the journal and its own page, then removed; the
 * returns page's words given a fact from the facts menu, seen with the live value on the shop and put
 * back from the history; an assistant reads the editors but cannot change them. Every test puts
 * back what it changed, through the office (so the shop's cache follows), and the files it uploaded.
 */

const db = postgres(process.env.TEST_DATABASE_URL ?? 'postgres://tenter:tenter@127.0.0.1:5432/tenter_test', { max: 1 })
const PASSWORD = 'monocuff-office-2026'
const EMAIL = { owner: 'priya@monocuff.com', manager: 'arjun@monocuff.com', assistant: 'neha@monocuff.com' } as const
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
  if (JSON.stringify(menus?.published ?? '').includes('/help/alterations-')) await restoreStarting(browser, '/admin/site/menus')
  const [returns] = await db<{ id: number; version: number }[]>`select id, version from content_pages where href = '/help/returns'`
  if (returns && returns.version > 1) await restoreStarting(browser, `/admin/site/pages/${returns.id}`, { publish: true })
  for (const href of ['/legal/terms']) {
    const [row] = await db<{ id: number; version: number }[]>`select id, version from content_pages where href = ${href}`
    if (row && row.version > 1) await restoreStarting(browser, `/admin/site/pages/${row.id}`, { publish: true })
  }
  const [journal] = await db<{ version: number }[]>`select version from site_documents where key = 'journal.index'`
  if (journal && journal.version > 1) await restoreStarting(browser, '/admin/site/journal/intro', { publish: true })
  const [fitting] = await db<{ id: number; version: number }[]>`select id, version from journal_stories where slug = 'what-happens-at-a-fitting'`
  if (fitting && fitting.version > 1) await restoreStarting(browser, `/admin/site/journal/${fitting.id}`, { publish: true })
  await db`delete from content_pages where href like '/help/alterations-%'`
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
    await expect(toast(page, /on the (shop|journal) now/)).toBeVisible()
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

test('a help page: added and published, opened on the shop, linked from the footer, taken off once unlinked and removed', async ({ page, browser }, testInfo) => {
  const isPhone = testInfo.project.name === 'phone'
  const slug = `alterations-${testInfo.project.name}`
  const href = `/help/${slug}`
  const [policies] = await db<{ published: { alterationDays: number } }[]>`select published from site_documents where key = 'settings.policies'`
  const days = policies!.published.alterationDays

  await signIn(page, 'manager', '/admin/site/pages')
  await expect(page.getByRole('heading', { level: 1, name: 'Pages' })).toBeVisible()
  await expect(page.getByRole('table', { name: 'Help pages' }).getByRole('link', { name: 'Returns & exchanges' })).toBeVisible()
  await page.getByRole('link', { name: 'Add a page' }).click()
  await expect(page).toHaveURL(/\/admin\/site\/pages\/new$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Add a page' })).toBeVisible()
  await expect(page.getByLabel('Part of the site')).toHaveValue('help')

  // The address follows the title until staff type their own.
  await page.getByLabel('Title', { exact: true }).fill('Alterations')
  await expect(page.getByLabel('Address, after /help/')).toHaveValue('alterations')
  await page.getByLabel('Address, after /help/').fill(slug)
  await page.getByLabel('Description for search engines', { exact: true }).fill('How we alter a piece you bought from us: what can change, how long it takes and what it costs, at the atelier or by post.')
  await expect(page.getByText(/^121 of 160 characters with the facts filled in\.$/)).toBeVisible()
  await page.getByRole('textbox', { name: 'Introduction (optional)', exact: true }).fill('Bring or send a piece within {{alterationDays}} days of delivery.')

  // The blank page's first section: an empty paragraph, open and ready for its words.
  await expect(section(page, 1).getByRole('button', { name: /^Paragraph Not filled in yet/ })).toHaveAttribute('aria-expanded', 'true')
  await section(page, 1).getByLabel('Words', { exact: true }).fill('Sleeves, hems and waists. [Book a fitting](/services/fittings) to have a tailor pin the piece.')
  await expectNoOverflow(page)
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(toast(page, `${href} is added and on the shop now.`)).toBeVisible()
  await expect(page).toHaveURL(/\/admin\/site\/pages\/\d+$/)
  const editorUrl = page.url()
  await expect(page.getByRole('heading', { level: 1, name: 'Alterations' })).toBeVisible()

  // On the shop at once, with the fact filled in from the live settings.
  const shop = await browser.newPage({ viewport: page.viewportSize() ?? undefined })
  const opened = await shop.goto(href)
  expect(opened?.status()).toBe(200)
  await expect(shop.getByRole('heading', { level: 1, name: 'Alterations' })).toBeVisible()
  await expect(shop.getByText(`Bring or send a piece within ${days} days of delivery.`)).toBeVisible()
  await expect(shop.locator('#main').getByRole('link', { name: 'Book a fitting' })).toHaveAttribute('href', '/services/fittings')

  // Linked from the footer's first column, through Menus and footer.
  await page.goto('/admin/site/menus')
  const column = page.getByRole('group', { name: 'Links under Client services' })
  await column.getByRole('button', { name: 'Add a link' }).click()
  // The column's six starting links (no Gift cards since MONOCUFF.md §5), then this one.
  const link = column.getByRole('group', { name: 'Link 7' })
  await link.getByLabel('Words').fill('Alterations')
  await link.getByLabel('Address').fill(href)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(toast(page, /saved and on the shop now/)).toBeVisible()

  await shop.goto('/help/delivery')
  // The footer is in the page (twice on phones: its columns open from their headings there).
  await expect(shop.locator(`footer a[href="${href}"]`).first()).toBeAttached()
  if (!isPhone) {
    await shop.locator('footer').getByRole('link', { name: 'Alterations' }).click()
    await expect(shop).toHaveURL(new RegExp(`${href}$`))
    await expect(shop.getByRole('heading', { level: 1, name: 'Alterations' })).toBeVisible()
  }

  // While the footer links to it, the page cannot be taken off the shop: the editor says where it is linked from.
  await page.goto(editorUrl)
  const takeOff = page.getByRole('region', { name: 'Take the page off the shop' })
  await expect(takeOff.getByText('Linked from elsewhere.')).toBeVisible()
  await expect(takeOff.getByRole('link', { name: 'Menus and footer' })).toHaveAttribute('href', '/admin/site/menus')
  await expect(takeOff.getByRole('button', { name: 'Take off the shop' })).toHaveCount(0)

  // Unlinked again: the footer is as it was.
  await takeOff.getByRole('link', { name: 'Menus and footer' }).click()
  await expect(page).toHaveURL(/\/admin\/site\/menus$/)
  await page.getByRole('group', { name: 'Links under Client services' }).getByRole('button', { name: 'Remove Alterations' }).click()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(toast(page, /saved and on the shop now/)).toBeVisible()
  await shop.goto('/help/delivery')
  await expect(shop.locator(`footer a[href="${href}"]`)).toHaveCount(0)

  // Taken off the shop: 404 at once, its words kept as a draft.
  await page.goto(editorUrl)
  await takeOff.getByRole('button', { name: 'Take off the shop' }).click()
  const offDialog = page.getByRole('dialog', { name: `Take ${href} off the shop?` })
  await offDialog.getByRole('button', { name: 'Take it off the shop' }).click()
  await expect(toast(page, `${href} is off the shop. Its words are kept as a draft.`)).toBeVisible()
  const gone = await shop.goto(href)
  expect(gone?.status()).toBe(404)

  // Removed for good: back to the list, and still 404.
  await expect(takeOff.getByRole('button', { name: 'Take off the shop' })).toHaveCount(0)
  await takeOff.getByRole('button', { name: 'Remove the page' }).click()
  await page.getByRole('dialog', { name: `Remove ${href}?` }).getByRole('button', { name: 'Remove the page' }).click()
  await expect(page).toHaveURL(/\/admin\/site\/pages$/)
  await expect(toast(page, `${href} is removed.`)).toBeVisible()
  await expect(page.getByRole('link', { name: 'Alterations', exact: true })).toHaveCount(0)
  expect((await shop.goto(href))?.status()).toBe(404)
  await shop.close()
})

test('a journal story: written with an uploaded photograph and a product, previewed as a draft, published, then removed', async ({ page, browser }, testInfo) => {
  const isPhone = testInfo.project.name === 'phone'
  const slug = `mending-a-favourite-shirt-${testInfo.project.name}`
  const title = 'Mending a favourite shirt'
  const photoName = `E2E mending table ${testInfo.project.name}`
  const alt = 'A tailor turns the collar of a white shirt at a wooden table.'
  const folder = await mkdtemp(join(tmpdir(), 'monocuff-e2e-story-'))
  const file = join(folder, 'mending-table.jpg')
  await writeFile(file, await sharp({ create: { width: 2400, height: 1600, channels: 3, background: { r: 96, g: 104, b: 110 } } }).jpeg().toBuffer())

  try {
    await signIn(page, 'manager', '/admin/site/journal')
    await expect(page.getByRole('heading', { level: 1, name: 'Journal' })).toBeVisible()
    await page.getByRole('link', { name: 'Add a story' }).click()
    await expect(page).toHaveURL(/\/admin\/site\/journal\/new$/)

    await page.getByLabel('Title', { exact: true }).fill(title)
    await page.getByLabel('Address, after /journal/').fill(slug)
    await page.getByLabel('Standfirst').fill('A shirt worn for ten summers comes back to us for its collar.')
    await page.getByLabel('Description for search engines', { exact: true }).fill('How we mend a cotton shirt worn for ten summers: the collar turned, the cuffs mended and the buttons sewn on again.')
    await page.getByLabel('Kind of story').selectOption('Care')
    await page.getByLabel('Written by').fill('Meera Iyer')

    // The photograph at the top, uploaded in place.
    const hero = page.getByRole('group', { name: 'Photograph at the top' })
    await hero.getByRole('button', { name: 'Choose a photograph' }).click()
    const drawer = page.getByRole('dialog', { name: 'Choose a photograph' })
    await drawer.getByRole('button', { name: 'Upload a photograph' }).click()
    await drawer.getByLabel('Photograph', { exact: true }).setInputFiles(file)
    await drawer.getByLabel('Name').fill(photoName)
    await drawer.getByLabel('Description').fill(alt)
    await drawer.getByRole('button', { name: 'Upload and choose' }).click()
    // The panel closes (it is called Change photograph now a photograph is chosen), and the description waits beside it.
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(hero.getByRole('textbox', { name: 'Description', exact: true })).toBeFocused()
    await expect(hero.getByRole('textbox', { name: 'Description', exact: true })).toHaveValue(alt)
    const [media] = await db<{ url: string }[]>`select url from media where name = ${photoName}`
    uploadedFiles.push(media!.url)

    // The words, and a piece to shop.
    await expect(section(page, 1).getByRole('button', { name: /^Paragraph Not filled in yet/ })).toHaveAttribute('aria-expanded', 'true')
    await section(page, 1).getByLabel('Words', { exact: true }).fill('The collar goes first. We unpick it, turn it so the worn edge sits inside, and sew it on again with the same thread.')
    await expect(page.getByText(/^On the journal: 2-minute read, worked out from the words and photographs/)).toBeVisible()
    await page.getByRole('group', { name: 'Shop the story' }).getByRole('button', { name: 'Add a product' }).click()
    const products = page.getByRole('dialog', { name: 'Add a product' })
    await products.getByLabel('Find a product').fill('Oxford Shirt')
    await products.getByRole('button', { name: /The Oxford Shirt/ }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByRole('group', { name: 'Shop the story' }).getByRole('listitem').filter({ hasText: 'The Oxford Shirt' })).toHaveCount(1)
    await expectNoOverflow(page)

    await page.getByRole('button', { name: 'Save draft' }).click()
    await expect(toast(page, 'The story is added as a draft. Publish it to put it on the journal.')).toBeVisible()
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
    await expect(preview.getByRole('region', { name: 'Preview' }).getByText(`This is the draft of ${title}`)).toBeVisible()
    await expect(preview.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await expect(preview.getByRole('img', { name: alt })).toBeVisible()
    await expect(preview.getByRole('heading', { name: 'Shop the story' })).toBeVisible()
    await expect(preview.getByRole('list', { name: 'Shop the story' }).getByRole('link', { name: /The Oxford Shirt/ }).first()).toBeVisible()
    await expect(preview.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/)
    await preview.close()

    // Published: first on the journal (it is the newest) and on its own page.
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(toast(page, 'The story is saved and on the journal now.')).toBeVisible()
    expect((await shop.goto('/journal'))?.status()).toBe(200)
    await shop.getByRole('link', { name: new RegExp(title) }).first().click()
    await expect(shop).toHaveURL(new RegExp(`/journal/${slug}$`))
    await expect(shop.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await expect(shop.getByText('Words by Meera Iyer.')).toBeVisible()
    await expect(shop.getByRole('img', { name: alt })).toBeVisible()
    const shopTheStory = shop.getByRole('list', { name: 'Shop the story' })
    await expect(shopTheStory.getByRole('link', { name: /The Oxford Shirt/ }).first()).toBeVisible()
    if (isPhone) await expectNoOverflow(shop)

    // Taken off the journal (404 at once) and removed.
    await page.goto(editorUrl)
    const takeOff = page.getByRole('region', { name: 'Take the story off the journal' })
    await takeOff.getByRole('button', { name: 'Take off the journal' }).click()
    await page.getByRole('dialog', { name: `Take /journal/${slug} off the journal?` }).getByRole('button', { name: 'Take it off the journal' }).click()
    await expect(toast(page, 'The story is off the journal. Its words are kept as a draft.')).toBeVisible()
    expect((await shop.goto(`/journal/${slug}`))?.status()).toBe(404)
    await shop.goto('/journal')
    await expect(shop.getByRole('link', { name: new RegExp(title) })).toHaveCount(0)
    await takeOff.getByRole('button', { name: 'Remove the story' }).click()
    await page.getByRole('dialog', { name: `Remove /journal/${slug}?` }).getByRole('button', { name: 'Remove the story' }).click()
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
  await expect(page.getByRole('link', { name: /View on the shop/ })).toHaveAttribute('href', '/help/returns')

  // A paragraph added at the end, its fact chosen from the menu (never typed).
  await page.getByRole('button', { name: 'Add a section', exact: true }).click()
  await page.getByRole('group', { name: 'Choose the kind of section' }).getByRole('button', { name: /^Paragraph/ }).click()
  const added = section(page, 'last')
  const words = added.getByLabel('Words', { exact: true })
  await expect(words).toBeFocused()
  await words.fill('Couriers collect returns ')
  await added.getByRole('button', { name: 'Insert a fact' }).click()
  const facts = page.getByRole('dialog', { name: 'Insert a fact' })
  await facts.getByRole('button', { name: /^Pickup hours/ }).click()
  await expect(facts).toBeHidden()
  await expect(words).toHaveValue('Couriers collect returns {{pickupHours}}')
  await words.press('End')
  await words.pressSequentially('.')
  await expect(added.getByRole('button', { name: new RegExp(`^Paragraph Couriers collect returns ${pickup}\\.`) })).toBeVisible()

  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(toast(page, '/help/returns is saved and on the shop now.')).toBeVisible()
  const shop = await browser.newPage()
  await shop.goto('/help/returns')
  await expect(shop.getByText(`Couriers collect returns ${pickup}.`, { exact: true })).toBeVisible()
  await expect(shop.getByText(/\{\{/)).toHaveCount(0)

  // Put back: the starting words restored as the draft, then published.
  await (await startingVersion(page)).getByRole('button', { name: 'Restore' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Restore version 1' }).click()
  await expect(toast(page, 'Version 1 restored as the draft. Publish it to put it on the shop.')).toBeVisible()
  await expect(page.getByText(/Couriers collect returns/)).toHaveCount(0)
  await expect(page.getByText('On the shop, draft waiting')).toBeVisible()
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  // The first Publish's toast can still be showing, with the same words: the shop is visited once no
  // draft is left waiting, so after this Publish, not while it is still being saved.
  await expect(page.getByText('On the shop, draft waiting')).toHaveCount(0)
  await expect(toast(page, '/help/returns is saved and on the shop now.')).toBeVisible()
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
  const [story] = await db<{ id: number }[]>`select id from journal_stories where slug = 'what-happens-at-a-fitting'`
  const intro = 'These terms were brought up to date in the office this morning.'
  const title = 'What happens at a fitting, from the first pin to the last'
  try {
    await signIn(page, 'manager', `/admin/site/pages/${terms!.id}`)
    await page.getByRole('textbox', { name: /^Introduction/ }).fill(intro)
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(toast(page, '/legal/terms is saved and on the shop now.')).toBeVisible()
    const shop = await browser.newPage()
    await shop.goto('/legal/terms')
    await expect(shop.getByText(intro)).toBeVisible()

    await page.goto(`/admin/site/journal/${story!.id}`)
    await page.getByRole('textbox', { name: 'Title', exact: true }).fill(title)
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(toast(page, 'The story is saved and on the journal now.')).toBeVisible()
    await shop.goto('/journal/what-happens-at-a-fitting')
    await expect(shop.getByRole('heading', { level: 1 })).toHaveText(title)
    await shop.close()
  } finally {
    await restoreStarting(browser, `/admin/site/pages/${terms!.id}`, { publish: true })
    await restoreStarting(browser, `/admin/site/journal/${story!.id}`, { publish: true })
  }
  const check = await browser.newPage()
  await check.goto('/legal/terms')
  await expect(check.getByText(intro)).toHaveCount(0)
  await check.goto('/journal/what-happens-at-a-fitting')
  await expect(check.getByRole('heading', { level: 1 })).toHaveText('What happens at a fitting')
  await check.close()
})

test('the journal’s introduction: changed on its own screen, published, and shown on the journal', async ({ page, browser }) => {
  // The office page must not load the journal itself, so the shop's visit after Publish is the first.
  await page.route((url) => /^\/journal(\/|$)/.test(url.pathname), (route) => route.abort())
  const intro = 'Notes from the atelier and the cutting table, written as the season turns.'
  try {
    await signIn(page, 'manager', '/admin/site/journal/intro')
    const field = page.getByRole('textbox', { name: /^Introduction/ })
    await expect(field).not.toHaveValue(intro)
    await field.fill(intro)
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(toast(page, /on the (shop|journal) now/)).toBeVisible()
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
  await expect(page.getByRole('link', { name: 'Add a page' })).toHaveCount(0)
  await page.getByRole('link', { name: 'Returns & exchanges' }).click()
  await expect(page.getByText('You can read this page but not change it. Managers and owners can.')).toBeVisible()
  await expect(page.getByLabel('Title', { exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Publish', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Save draft' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Add a section', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Move .* up$/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Restore' })).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Take the page off the shop' })).toHaveCount(0)
  // A section still opens, to read.
  await section(page, 1).getByRole('button', { name: /^Heading/ }).click()
  await expect(section(page, 1).getByLabel('Heading', { exact: true })).toBeDisabled()
  await expectNoOverflow(page)

  await page.goto('/admin/site/pages/new')
  await expect(page).toHaveURL(/\/admin\/no-access/)

  await page.goto('/admin/site/journal')
  await expect(page.getByRole('link', { name: 'Add a story' })).toHaveCount(0)
  const [story] = await db<{ id: number }[]>`select id from journal_stories order by story_date desc limit 1`
  await page.goto(`/admin/site/journal/${story!.id}`)
  await expect(page.getByText('You can read this story but not change it. Managers and owners can.')).toBeVisible()
  await expect(page.getByLabel('Title', { exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Publish', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Add a product' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Change photograph' }).first()).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Add a section', exact: true })).toHaveCount(0)
})

test('moving between page editors leaves each field its own label and the bar on its own page', async ({ page }) => {
  // The office keeps an editor it has left mounted but hidden (Cache Components), so two editors can be in the page at once.
  await signIn(page, 'manager', '/admin/site/pages')
  await page.getByRole('link', { name: 'Careers', exact: true }).click()
  await expect(page).toHaveURL(/\/admin\/site\/pages\/\d+$/)
  await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue('Careers')
  await page.goBack()
  await expect(page).toHaveURL(/\/admin\/site\/pages$/)
  await page.getByRole('link', { name: 'The atelier', exact: true }).click()
  await expect(page).toHaveURL(/\/admin\/site\/pages\/\d+$/)
  await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue('The atelier')

  // Save draft and Publish send this page's form, and no field shares its id with the hidden editor's.
  const sent = await page.getByRole('button', { name: 'Save draft', exact: true }).evaluate((button) => (button as HTMLButtonElement).form?.querySelector<HTMLInputElement>('input[name="value"]')?.value ?? '{}')
  expect((JSON.parse(sent) as { title?: string }).title).toBe('The atelier')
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
    [/^Photograph\b(?! side)/, (focused) => expect(focused).toHaveAccessibleName('Choose a photograph')],
    // A gallery's first photograph cannot move up: its chooser takes the focus, not that button.
    [/^Photographs side by side/, (focused) => expect(focused).toHaveAccessibleName('Choose a photograph')],
    [/^Product/, (focused) => expect(focused).toHaveAccessibleName('Add a product')],
    [/^Table/, (focused) => expect(focused).toHaveAccessibleName('Caption')],
  ]
  for (const [kind, check] of expected) {
    const add = page.getByRole('button', { name: 'Add a section', exact: true })
    await add.focus()
    await page.keyboard.press('Enter')
    await page.getByRole('button', { name: kind }).first().focus()
    await page.keyboard.press('Enter')
    const focused = page.locator(':focus')
    await expect(focused).toHaveCount(1)
    expect(await focused.evaluate((element) => element.closest('[data-section]') === [...document.querySelectorAll('[data-section]')].at(-1))).toBe(true)
    await check(focused)
  }
})
