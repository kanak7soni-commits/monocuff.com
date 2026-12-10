import AxeBuilder from '@axe-core/playwright'
import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from '@playwright/test'
import postgres from 'postgres'

/*
 * Every shop surface of a one-side shop (spec/SIDES.md §4 to §16, §22, §23.3), on a production
 * build, at 1440 px (desktop project) and 390 px (phone project). In each one-side state the owner
 * turns the other side off in the office, and the shop is walked: the header, the phone menu, the
 * search dialog, the home page, a collection, every product page on sale, the journal and its
 * stories, the fabrics, the search page, the wishlist, the bag and the 404. On every page:
 *   - no visible word, alt, aria-label or title names the side that is off, and nothing pairs the sides;
 *   - no link leads to the side that is off (its addresses, its products, its stories, its fabrics),
 *     and every link the walk found answers without an error;
 *   - no rail, band or grid leaves an empty column at its right (a short row is either full, a
 *     designed span, or sits beside its words);
 *   - nothing scrolls sideways.
 * Then the header's balance, the phone home's first screen, the phone menu's rhythm, the journal's
 * hierarchy, and a bag and wishlist holding the other side's pieces. Every describe turns the side
 * back on afterwards, through the office, so the other specs see the shop as it was.
 */

const db = postgres(process.env.TEST_DATABASE_URL ?? 'postgres://tenter:tenter@127.0.0.1:5432/tenter_test', { max: 1 })
const PASSWORD = 'monocuff-office-2026'
type Side = 'women' | 'men'
const NAME: Record<Side, string> = { women: 'Women', men: 'Men' }
const other = (side: Side): Side => (side === 'men' ? 'women' : 'men')

/** The words that would name the side that is off (§23.1). */
const CLOSED_WORDS: Record<Side, RegExp> = {
  men: /\b(men|men['’]s|man|menswear|his)\b/i,
  women: /\b(women|women['’]s|woman|womenswear|her|heel)\b/i,
}
/** Words that pair the sides, or name a side's journal: never shown with one side open. */
const PAIRS = /women and men|women['’]s and men['’]s|women or men|women['’]s journal|men['’]s journal/i

/** The fabrics each side takes with it when it is off (§9, the starting content). */
const HIDDEN_FABRICS: Record<Side, string[]> = { men: ['loden', 'lambswool'], women: ['double-faced-wool', 'washed-silk'] }
/** The open side's fabrics with pieces, and a story for both sides with Shop the story. */
const OPEN_FABRIC: Record<Side, string> = { women: 'washed-silk', men: 'loden' }

test.beforeEach(async () => {
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
})

test.afterAll(async ({ browser }) => {
  await bothOn(browser)
  await db.end()
})

/* ───────────────────────── The office ───────────────────────── */

async function sides(): Promise<{ women: boolean; men: boolean }> {
  const [row] = await db<{ published: { women: boolean; men: boolean } }[]>`select published from site_documents where key = 'settings.sides'`
  return row?.published ?? { women: true, men: true }
}

/** Keeps the office page from loading shop pages (its links to the shop are prefetched). */
async function keepOfficeOffShop(page: Page) {
  await page.route((url) => url.pathname === '/' || /^\/(women|men|journal|products|fabrics|search|help|legal|about|unavailable)(\/|$)/.test(url.pathname), (route) => route.abort())
}

/** Turns a side on or off as the owner, through the dialog. */
async function setSide(browser: Browser, side: Side, open: boolean) {
  const now = await sides()
  if (now[side] === open) return
  const context = await browser.newContext()
  const page = await context.newPage()
  await keepOfficeOffShop(page)
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
  await page.goto('/admin/sides')
  await page.getByLabel('Email address').fill('priya@monocuff.com')
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).not.toHaveURL(/\/admin\/sign-in/)
  await page.goto('/admin/sides')
  const verb = open ? 'on' : 'off'
  await page.getByRole('button', { name: `Turn ${verb} ${NAME[side]}`, exact: true }).click()
  const dialog = page.getByRole('dialog', { name: `Turn ${verb} ${NAME[side]}?` })
  await dialog.getByRole('button', { name: `Turn ${verb} ${NAME[side]}`, exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: open ? `${NAME[side]} is on again.` : `${NAME[side]} is off.` })).toBeVisible()
  await context.close()
}

async function bothOn(browser: Browser) {
  const now = await sides()
  for (const side of ['women', 'men'] as const) if (!now[side]) await setSide(browser, side, true)
}

/* ───────────────────────── What the side that is off takes with it ───────────────────────── */

interface Closed {
  side: Side
  products: Set<string>
  stories: Set<string>
  fabrics: Set<string>
}

async function closedLists(side: Side): Promise<Closed> {
  const products = await db<{ slug: string }[]>`select slug from products where side = ${side} and status = 'active'`
  const stories = await db<{ slug: string }[]>`select slug from journal_stories where published->>'side' = ${side}`
  return { side, products: new Set(products.map((p) => p.slug)), stories: new Set(stories.map((s) => s.slug)), fabrics: new Set(HIDDEN_FABRICS[side]) }
}

/** Whether a link leads to the side that is off. */
function leadsToClosed(href: string, closed: Closed): boolean {
  const path = href.split(/[?#]/)[0]!
  const [first, second] = path.split('/').filter(Boolean)
  if (first === closed.side) return true
  if (first === 'products' && second) return closed.products.has(second)
  if (first === 'journal' && second) return closed.stories.has(second)
  if (first === 'fabrics' && second) return closed.fabrics.has(second)
  return false
}

/* ───────────────────────── Checks on a page ───────────────────────── */

/** Every visible word and every alt, aria-label and title in the page's body, and every link's address. */
async function wordsAndLinks(scope: Page | Locator) {
  const root = 'evaluate' in scope && 'locator' in scope && !('page' in scope) ? (scope as Page).locator('body') : (scope as Locator)
  return root.evaluate((element) => {
    const attributes: string[] = []
    for (const node of element.querySelectorAll('[alt], [aria-label], [title]')) {
      for (const name of ['alt', 'aria-label', 'title']) {
        const value = node.getAttribute(name)
        if (value) attributes.push(value)
      }
    }
    // Links within the page (the skip link's "#main") are not addresses.
    const links = [...element.querySelectorAll('a[href]:not([href^="#"])')].map((a) => {
      const url = new URL((a as HTMLAnchorElement).href, location.href)
      return url.origin === location.origin ? url.pathname + url.search : null
    })
    return { text: (element as HTMLElement).innerText, attributes, links: links.filter((l): l is string => l !== null) }
  })
}

/** Nothing on it names the side that is off, pairs the sides, or links to the side that is off. */
async function expectNothingOfClosedSide(scope: Page | Locator, closed: Closed, where: string, found?: Set<string>) {
  const { text, attributes, links } = await wordsAndLinks(scope)
  for (const words of [text, ...attributes]) {
    expect(words.match(CLOSED_WORDS[closed.side])?.[0] ?? null, `${where}: “${excerpt(words, CLOSED_WORDS[closed.side])}”`).toBeNull()
    expect(words.match(PAIRS)?.[0] ?? null, `${where}: “${excerpt(words, PAIRS)}”`).toBeNull()
  }
  const wrong = links.filter((href) => leadsToClosed(href, closed))
  expect(wrong, `${where}: links to the side that is off`).toEqual([])
  for (const href of links) found?.add(href.split('#')[0]!)
}

function excerpt(text: string, pattern: RegExp): string {
  const at = text.search(pattern)
  return at < 0 ? '' : text.slice(Math.max(0, at - 40), at + 40).replace(/\s+/g, ' ')
}

/** No element of the switch: no "Shop for" group, no pressed Women / Men buttons. */
async function expectNoSwitch(page: Page) {
  await expect(page.getByRole('group', { name: 'Shop for' })).toHaveCount(0)
  await expect(page.locator('button[aria-pressed]').filter({ hasText: /^(Women|Men)$/ })).toHaveCount(0)
}

/** Nothing scrolls sideways. */
async function expectNoOverflow(page: Page, where: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow, `${where} scrolls sideways`).toBeLessThanOrEqual(0)
}

/**
 * The band's last row of cards reaches the band's right edge, or sits beside the band's words (a
 * designed short form): no empty column is left at the right. Cards are the list items with a
 * photograph; Read next and the heading are not cards.
 */
async function expectNoEmptyColumn(band: Locator, where: string) {
  if (!(await band.count())) return
  const result = await band.first().evaluate((section) => {
    const box = section.getBoundingClientRect()
    const right = box.right - parseFloat(getComputedStyle(section).paddingRight)
    const cards = [...section.querySelectorAll('li')]
      .filter((li) => li.querySelector('img') && !li.closest('aside'))
      .map((li) => li.getBoundingClientRect())
      .filter((r) => r.width > 0)
    if (!cards.length) return null
    const lastTop = Math.max(...cards.map((r) => r.top))
    const lastRow = cards.filter((r) => Math.abs(r.top - lastTop) < 4)
    const rowRight = Math.max(...lastRow.map((r) => r.right))
    const rowBottom = Math.max(...lastRow.map((r) => r.bottom))
    // Words beside the last row (the one-card forms that put the card left and the words right).
    const besideWords = [...section.querySelectorAll('h2, p, a, button')].some((el) => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.left >= rowRight - 1 && r.top < rowBottom && r.bottom > lastTop
    })
    return { right, rowRight, besideWords, cards: cards.length }
  })
  if (!result) return
  if (result.besideWords) return
  expect(Math.abs(result.right - result.rowRight), `${where}: the last row of ${result.cards} ends ${Math.round(result.right - result.rowRight)} px short`).toBeLessThanOrEqual(2)
}

/**
 * Every photograph in the band is drawn no wider than the photograph it fetched (§23.3, sharpness):
 * the width the chosen `srcset` candidate was made for (`w` in the image address) covers its drawn
 * width at the device's pixel ratio, so a card the short-row rule widened does not show a blurred
 * photograph fetched for a narrower `sizes`. Each photograph is brought into view so a lazy one loads.
 */
async function expectSharpPhotographs(band: Locator, where: string) {
  if (!(await band.count())) return
  const images = band.first().locator('img[srcset]')
  const count = await images.count()
  for (let i = 0; i < count; i++) {
    const image = images.nth(i)
    if (!(await image.isVisible())) continue
    await image.scrollIntoViewIfNeeded()
    await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0), { message: `${where}: photograph ${i + 1} loads` }).toBe(true)
    const drawn = await image.evaluate((img: HTMLImageElement) => {
      const fetched = Number(new URL(img.currentSrc, location.href).searchParams.get('w'))
      return { fetched, needed: img.getBoundingClientRect().width * devicePixelRatio, alt: img.alt.slice(0, 40) }
    })
    if (!drawn.fetched) continue
    expect(drawn.fetched, `${where}: "${drawn.alt}" drawn ${Math.round(drawn.needed)} px wide from a ${drawn.fetched} px photograph`).toBeGreaterThanOrEqual(Math.floor(drawn.needed))
  }
}

/** Opens a page and waits until it has hydrated (the header's request-time parts have streamed in). */
async function open(page: Page, path: string) {
  const response = await page.goto(path)
  expect(response?.status(), path).toBeLessThan(400)
  await page.waitForLoadState('networkidle')
}

async function axe(page: Page, include?: string) {
  const plain = await page.addStyleTag({ content: '*, *::before, *::after { background-image: none !important; }' })
  // A title streams in just after a client-side navigation: check the page once it has settled.
  await expect(page).not.toHaveTitle('')
  const builder = new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] })
  const results = await (include ? builder.include(include) : builder).analyze()
  await plain.evaluate((element) => (element as Element).remove())
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
}

async function fetchHtml(request: APIRequestContext, path: string) {
  const response = await request.get(path, { maxRedirects: 0 })
  return { status: response.status(), html: await response.text() }
}

/* ───────────────────────── Each one-side state ───────────────────────── */

for (const openSide of ['women', 'men'] as const) {
  const closedSide = other(openSide)

  test.describe(`${NAME[openSide]} only`, () => {
    test.describe.configure({ mode: 'serial' })
    let closed: Closed
    /** The wordmark's x with both sides open, at 1080 and 1440 px, measured before the change. */
    const wordmarkX: Record<number, number> = {}

    test.beforeAll(async ({ browser }) => {
      test.setTimeout(180_000)
      await bothOn(browser)
      const context = await browser.newContext()
      const page = await context.newPage()
      for (const width of [1080, 1440]) {
        await page.setViewportSize({ width, height: 900 })
        await page.goto(`/${openSide}/coats-jackets`)
        wordmarkX[width] = (await page.getByRole('banner').getByRole('link', { name: 'monocuff, home' }).boundingBox())!.x
      }
      await context.close()
      await setSide(browser, closedSide, false)
      closed = await closedLists(closedSide)
    })

    test.afterAll(async ({ browser }) => {
      await setSide(browser, closedSide, true)
    })

    test('the shop, walked: no word or link of the side that is off, no empty column, nothing scrolls sideways', async ({ page, request }) => {
      test.setTimeout(420_000)
      const found = new Set<string>()
      const products = (await db<{ slug: string }[]>`
        select slug from products where status = 'active' and side in (${openSide}, 'unisex') and slug not like 'the-oxford-shirt-%' order by sort, id`).map((p) => p.slug)
      const stories = (await db<{ slug: string }[]>`select slug from journal_stories where published is not null and published->>'side' <> ${closedSide}`).map((s) => s.slug)
      const pages = [
        `/${openSide}`,
        `/${openSide}/coats-jackets`,
        `/${openSide}/accessories`,
        `/${openSide}/new-in`,
        ...products.map((slug) => `/products/${slug}`),
        '/journal',
        ...stories.map((slug) => `/journal/${slug}`),
        '/fabrics',
        `/fabrics/${OPEN_FABRIC[openSide]}`,
        '/fabrics/irish-linen',
        '/search',
        '/search?q=zzzz',
        '/help/size-guide',
        '/about',
        '/legal/privacy',
        '/legal/cookies',
        '/credits',
        '/wishlist',
        '/bag',
        '/no-such-page',
      ]
      for (const path of pages) {
        const response = await page.goto(path)
        // The 404 page answers 404 by design; every other page opens.
        if (path !== '/no-such-page') expect(response?.status(), path).toBeLessThan(400)
        await page.waitForLoadState('networkidle')
        await expectNothingOfClosedSide(page, closed, path, found)
        await expectNoSwitch(page)
        await expectNoOverflow(page, path)
        for (const id of ['complete-the-look', 'you-may-also-like', 'home-gifts-title', 'home-fabrics', 'home-new', 'shop-the-story', 'fabric-others']) {
          await expectNoEmptyColumn(page.locator(`section[aria-labelledby="${id}"]`), `${path} #${id}`)
          await expectSharpPhotographs(page.locator(`section[aria-labelledby="${id}"]`), `${path} #${id}`)
        }
        if (path === '/journal') {
          await expectNoEmptyColumn(page.getByRole('list', { name: 'More stories' }), '/journal tiles')
          await expectSharpPhotographs(page.getByRole('list', { name: 'More stories' }), '/journal tiles')
        }
        // On phones /fabrics keeps two columns whatever the count, as five fabrics have always been laid out (§9).
        if (path === '/fabrics' && (page.viewportSize()?.width ?? 1440) >= 768) await expectNoEmptyColumn(page.getByRole('main').locator('ul[role="list"]').first(), '/fabrics')
      }

      // Every address the walk found answers (the closed side's would answer 404).
      if (test.info().project.name === 'desktop') {
        for (const href of found) {
          if (href.startsWith('/admin') || href.startsWith('/api')) continue
          const status = (await request.get(href)).status()
          expect(status, href).toBeLessThan(400)
        }
      }
    })

    test('the header, the menu and the search dialog hold the open side only', async ({ page }) => {
      test.setTimeout(120_000)
      await open(page, `/${openSide}`)
      const phone = (page.viewportSize()?.width ?? 1440) < 1080
      if (phone) {
        await page.getByRole('banner').getByRole('button', { name: 'Menu', exact: true }).click()
        const menu = page.getByRole('dialog', { name: 'Menu' })
        await expect(menu).toBeVisible()
        await expect(menu.getByRole('navigation', { name: 'Shop', exact: true })).toBeVisible()
        await expect(menu.getByRole('group', { name: 'Shop for' })).toHaveCount(0)
        await expectNothingOfClosedSide(menu, closed, 'phone menu')
        // The sections start 12 px under the search field, where the switch's own top margin put them.
        const field = (await menu.getByRole('search').boundingBox())!
        const first = (await menu.getByRole('navigation', { name: 'Shop', exact: true }).getByRole('listitem').first().boundingBox())!
        expect(Math.round(first.y - (field.y + field.height))).toBe(12)
        await expect(menu.getByRole('link', { name: 'monocuff, home' })).toHaveAttribute('href', `/${openSide}`)
        await axe(page, 'dialog[open]')
        await page.keyboard.press('Escape')
      } else {
        const nav = page.getByRole('banner').getByRole('navigation', { name: 'Shop', exact: true })
        await expect(nav).toBeVisible()
        await expectNothingOfClosedSide(page.getByRole('banner'), closed, 'header and mega menu')
        // A panel opened: the open side's categories, the fabrics shown and the services.
        await nav.locator('button[aria-controls]').first().click()
        const panel = page.locator(`#${await nav.locator('button[aria-controls]').first().getAttribute('aria-controls')}`)
        await expect(panel).toBeVisible()
        await expectNothingOfClosedSide(panel, closed, 'mega menu panel')
        for (const fabric of HIDDEN_FABRICS[closedSide]) await expect(panel.locator(`a[href="/fabrics/${fabric}"]`)).toHaveCount(0)
        await page.keyboard.press('Escape')
      }

      // The search dialog: one category list, popular searches that find something, the wordmark to the open side.
      await page.getByRole('banner').getByRole('button', { name: 'Search' }).click()
      const dialog = page.getByRole('dialog', { name: 'Search' })
      await expect(dialog).toBeVisible()
      await expect(dialog.getByRole('heading', { name: 'Shop by category' })).toBeVisible()
      await expectNothingOfClosedSide(dialog, closed, 'search dialog')
      // The dialog's bar shows the wordmark from 1080 px.
      if (!phone) await expect(dialog.getByRole('link', { name: 'monocuff, home' })).toHaveAttribute('href', `/${openSide}`)
      await axe(page, 'dialog[open]')
      await dialog.getByRole('searchbox').fill('zzzz')
      await expect(dialog.getByText('No results for “zzzz”')).toBeVisible()
      await expectNothingOfClosedSide(dialog, closed, 'search dialog with no results')
      await page.keyboard.press('Escape')
      await axe(page)
    })

    test('the header balances around the wordmark, which leads straight to the open side; one Search control at every width', async ({ page, request }) => {
      test.skip(test.info().project.name !== 'desktop', 'Measured at each width from the desktop project')
      test.setTimeout(120_000)
      for (const width of [390, 834, 1080, 1440]) {
        await page.setViewportSize({ width, height: 900 })
        await open(page, `/${openSide}/coats-jackets`)
        const banner = page.getByRole('banner')
        await expect(banner.getByRole('button', { name: 'Search' }), `${width}: one Search control`).toHaveCount(1)
        await expectNoSwitch(page)
        if (width < 1080) continue
        const link = banner.getByRole('link', { name: 'monocuff, home' })
        const wordmark = (await link.boundingBox())!
        // The letters' centre: the wordmark's box ends with the letter spacing after its last letter.
        const trailing = await link.evaluate((el) => parseFloat(getComputedStyle(el).letterSpacing) || 0)
        const viewport = await page.evaluate(() => document.documentElement.clientWidth)
        expect(Math.abs(wordmark.x + (wordmark.width - trailing) / 2 - viewport / 2), `${width}: the wordmark is centred`).toBeLessThanOrEqual(1)
        expect(Math.abs(wordmark.x - wordmarkX[width]!), `${width}: the wordmark has not moved`).toBeLessThanOrEqual(0.5)
        const search = (await banner.getByRole('button', { name: 'Search' }).boundingBox())!
        expect(Math.round(search.width), `${width}: Search is 200 px`).toBe(200)
        const account = (await banner.getByRole('link', { name: 'Account' }).or(banner.getByRole('button', { name: /^Account|^Sign in/ })).first().boundingBox())!
        const bag = (await banner.getByRole('link', { name: /^Bag/ }).first().boundingBox())!
        const end = bag.x + bag.width - account.x
        expect(Math.abs(end - search.width), `${width}: the two ends balance`).toBeLessThan(40)
        // Search sits at the start of the row, at the gutter, and the end keeps Account, Wishlist and Bag.
        expect(search.x).toBeLessThan(wordmark.x)
        expect(account.x).toBeGreaterThan(wordmark.x + wordmark.width)
      }
      // In the server's HTML (no JavaScript) the wordmark leads to the open side, never to "/".
      const { html } = await fetchHtml(request, `/${openSide}/coats-jackets`)
      const wordmarks = [...html.matchAll(/<a[^>]*aria-label="monocuff, home"[^>]*>/g)].map((m) => m[0])
      expect(wordmarks.length).toBeGreaterThan(0)
      for (const tag of wordmarks) expect(tag).toContain(`href="/${openSide}"`)
    })

    test('the phone home starts with the campaign photograph right under the header', async ({ page }) => {
      test.skip(test.info().project.name !== 'phone', 'Phones and tablets')
      for (const width of [390, 834]) {
        await page.setViewportSize({ width, height: 844 })
        await open(page, `/${openSide}`)
        await expectNoSwitch(page)
        const header = (await page.getByRole('banner').boundingBox())!
        const figure = (await page.getByRole('main').locator('figure').first().boundingBox())!
        expect(Math.abs(figure.y - (header.y + header.height)), `${width}: the photograph meets the header`).toBeLessThanOrEqual(1)
      }
    })

    test('the journal index keeps its lead the largest photograph, and kickers name categories', async ({ page }) => {
      await page.setViewportSize({ width: test.info().project.name === 'desktop' ? 1440 : 390, height: 900 })
      for (const width of test.info().project.name === 'desktop' ? [1080, 1440] : [390]) {
        await page.setViewportSize({ width, height: 900 })
        await open(page, '/journal')
        const tiles = page.getByRole('list', { name: 'More stories' })
        await expectNoEmptyColumn(tiles, `/journal at ${width}`)
        if (width >= 1080) {
          const lead = (await page.getByRole('main').locator('article').first().locator('img').first().boundingBox())!
          for (const image of await tiles.locator('img').all()) {
            expect((await image.boundingBox())!.height, 'a tile is shorter than the lead').toBeLessThan(lead.height)
          }
        }
        // Every kicker is the story's category: no "Men's journal" or "Women's journal".
        await expect(page.getByRole('main').getByText(/(wo)?men['’]s journal/i)).toHaveCount(0)
      }
    })

    test('the closed side’s old address answers with the closed-side page, and the ordinary 404 offers the open side', async ({ page }) => {
      const response = await page.goto(`/${closedSide}/coats-jackets`)
      expect(response?.status()).toBe(404)
      await expect(page.getByRole('heading', { level: 1, name: 'This page is not available' })).toBeVisible()
      await expect(page.getByRole('main').getByRole('link', { name: `Shop ${openSide === 'men' ? 'men’s' : 'women’s'} clothing` })).toHaveAttribute('href', `/${openSide}`)
      await expectNoOverflow(page, 'closed-side page')
      await axe(page)
      const unknown = await page.goto('/no-such-page')
      expect(unknown?.status()).toBe(404)
      const links = page.getByRole('main').getByRole('navigation').getByRole('link')
      await expect(links).toHaveCount(4)
      await expect(links.nth(0)).toHaveText('New in')
      await expect(links.nth(0)).toHaveAttribute('href', `/${openSide}/new-in`)
      await expect(links.nth(2)).toHaveText('Gift cards')
      await expectNothingOfClosedSide(page, closed, '404')
    })

    test('no row is left with an empty column at 834 and 1080 px, and every photograph in the rows is sharp', async ({ page }) => {
      test.skip(test.info().project.name !== 'desktop', 'Both widths from one project; 390 and 1440 px are walked above')
      test.setTimeout(420_000)
      const products = (await db<{ slug: string }[]>`
        select slug from products where status = 'active' and side in (${openSide}, 'unisex') and slug not like 'the-oxford-shirt-%' order by sort, id`).map((p) => p.slug)
      const stories = (await db<{ slug: string }[]>`select slug from journal_stories where published is not null and published->>'side' <> ${closedSide}`).map((s) => s.slug)
      const paths = [`/${openSide}`, ...products.map((slug) => `/products/${slug}`), '/journal', ...stories.map((slug) => `/journal/${slug}`), '/fabrics', `/fabrics/${OPEN_FABRIC[openSide]}`, '/fabrics/irish-linen']
      for (const width of [834, 1080]) {
        await page.setViewportSize({ width, height: 900 })
        for (const path of paths) {
          await open(page, path)
          for (const id of ['complete-the-look', 'you-may-also-like', 'home-gifts-title', 'home-fabrics', 'home-new', 'shop-the-story', 'fabric-others']) {
            await expectNoEmptyColumn(page.locator(`section[aria-labelledby="${id}"]`), `${path} #${id} at ${width}`)
            await expectSharpPhotographs(page.locator(`section[aria-labelledby="${id}"]`), `${path} #${id} at ${width}`)
          }
          if (path === '/journal') {
            await expectNoEmptyColumn(page.getByRole('list', { name: 'More stories' }), `/journal tiles at ${width}`)
            await expectSharpPhotographs(page.getByRole('list', { name: 'More stories' }), `/journal tiles at ${width}`)
          }
          if (path === '/fabrics') await expectNoEmptyColumn(page.getByRole('main').locator('ul[role="list"]').first(), `/fabrics at ${width}`)
        }
      }
    })

    test('nothing scrolls sideways at 320, 390, 834, 1080 and 1440 px', async ({ page }) => {
      test.skip(test.info().project.name !== 'desktop', 'Every width from one project')
      test.setTimeout(240_000)
      for (const width of [320, 390, 834, 1080, 1440]) {
        await page.setViewportSize({ width, height: 900 })
        for (const path of [`/${openSide}`, '/products/the-driving-gloves', '/journal', '/journal/wool-that-lasts', '/fabrics', `/fabrics/${OPEN_FABRIC[openSide]}`, '/search', '/wishlist']) {
          await open(page, path)
          await expectNoOverflow(page, `${path} at ${width}`)
        }
      }
    })
  })
}

/* ───────────────────────── A bag and a wishlist holding the other side's pieces ───────────────────────── */

test.describe('a bag and a wishlist holding the other side’s pieces (§13, §14)', () => {
  test.afterEach(async ({ browser }) => {
    await bothOn(browser)
  })

  test('show them apart as no longer available, count and charge only what is on sale, and let the customer remove them', async ({ page, browser }) => {
    test.setTimeout(240_000)
    const desktop = test.info().project.name === 'desktop'
    await bothOn(browser)
    // With both sides on: the Reading Coat and the Ink Coat in the bag; the Moss Crew and the Check Overcoat saved.
    for (const [slug, size] of [
      ['the-reading-coat', '40'],
      ['the-ink-coat', 'M'],
    ] as const) {
      await page.goto(`/products/${slug}`)
      const sizes = page.getByRole('group', { name: /^Size(: \S+)?$/ })
      await expect(async () => {
        await sizes.getByRole('button', { name: new RegExp(`^${size}( |$)`) }).click()
        await expect(page.getByRole('group', { name: `Size: ${size}` })).toBeVisible({ timeout: 1000 })
      }).toPass({ timeout: 30_000 })
      await page.getByRole('main').getByRole('button', { name: 'Add to bag', exact: true }).first().click()
      await expect(page.getByRole('dialog', { name: 'Added to your bag' })).toBeVisible()
      await page.keyboard.press('Escape')
    }
    for (const slug of ['the-moss-crew', 'the-check-overcoat']) {
      await page.goto(`/products/${slug}`)
      const heart = page.getByRole('main').getByRole('button', { name: 'Add to wishlist', exact: true }).first()
      await expect(async () => {
        await heart.click()
        await expect(page.getByRole('main').getByRole('button', { name: 'In your wishlist', exact: true }).first()).toBeVisible({ timeout: 1500 })
      }).toPass({ timeout: 30_000 })
    }

    await setSide(browser, 'men', false)

    // The bag: the Reading Coat apart, the count and the total without it.
    await open(page, '/bag')
    const main = page.getByRole('main')
    await expect(main.getByRole('heading', { level: 1 })).toHaveText('Your bag (1)')
    await expect(page.getByRole('banner').getByRole('link', { name: /^Bag/ }).first()).toHaveAccessibleName('Bag, 1 item')
    const group = main.getByRole('region', { name: 'No longer available' })
    await expect(group).toContainText('This item is no longer available, so it is not included in your total.')
    await expect(group).toContainText('The Reading Coat')
    await expect(group.getByRole('link')).toHaveCount(0)
    await expect(group.locator('.price')).toHaveCount(0)
    await expect(main.getByText('1 item').first()).toBeVisible()

    if (desktop) {
      // The drawer shows the same group, after gift wrap.
      await open(page, '/women')
      await page.getByRole('banner').getByRole('link', { name: /^Bag/ }).first().click()
      const drawer = page.getByRole('dialog', { name: 'Your bag' })
      await expect(drawer.getByRole('region', { name: 'No longer available' })).toContainText('The Reading Coat')
      await axe(page, 'dialog[open]')
      await page.keyboard.press('Escape')
    }

    // Checkout leaves it out, with the note always in view (without opening the summary on a phone).
    await open(page, '/checkout')
    const note = page.getByText('Not included: the Reading Coat, which is no longer available. It stays in your bag until you remove it.')
    // Under the folded summary bar below 1080 px, under the order summary from 1080 px: one of them shows.
    await expect(note.filter({ visible: true })).toHaveCount(1)
    await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0)

    // The wishlist: the Check Overcoat on sale, the Moss Crew apart.
    await open(page, '/wishlist')
    await expect(main.getByText('1 item', { exact: true })).toBeVisible()
    const saved = main.getByRole('region', { name: 'No longer available' })
    await expect(saved).toContainText('This item is no longer available. It stays in your wishlist until you remove it.')
    await expect(saved).toContainText('The Moss Crew')
    await expect(saved.getByRole('link')).toHaveCount(0)
    await axe(page)

    // Removing them: only the customer's Remove takes a line away.
    await saved.getByRole('button', { name: 'Remove the Moss Crew' }).click()
    await expect(main.getByText('The Moss Crew has been removed from your wishlist.')).toBeVisible()
    await open(page, '/bag')
    await group.getByRole('button', { name: 'Remove the Reading Coat' }).click()
    await expect(main.getByText('The Reading Coat has been removed from your bag.')).toBeVisible()
    await expect(main.getByRole('region', { name: 'No longer available' })).toHaveCount(0)

    // An empty bag offers the open side's new arrivals, without naming a side.
    await main.getByRole('button', { name: 'Remove the Ink Coat' }).click()
    await expect(main.getByText('Your bag is empty.')).toBeVisible()
    await expect(main.getByRole('link', { name: 'Shop new in' })).toHaveAttribute('href', '/women/new-in')
  })
})
