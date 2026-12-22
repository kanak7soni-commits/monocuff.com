import AxeBuilder from '@axe-core/playwright'
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import postgres from 'postgres'

/*
 * No women anywhere (design/STITCHFORD.md §3.7): the men's shirt shop, on a production build, at
 * 1440 px (desktop project) and 390 px (phone project), walked page by page: the header, the phone
 * menu, the search dialog, the home page, the collections, every product page on sale, the journal
 * and its stories, the fabrics, search, the help and legal pages, the wishlist, the bag and the 404.
 * On every page:
 *   - no visible word, alt, aria-label or title names women, and nothing pairs women and men;
 *   - no link leads to a women's address, and every link the walk found answers without an error;
 *   - no Women / Men switch;
 *   - no rail, band or grid leaves an empty column at its right (a short row is either full, a
 *     designed span, or sits beside its words), and its photographs are sharp;
 *   - nothing scrolls sideways.
 * Then the header's balance, the phone home's first screen, the phone menu's rhythm and the
 * journal's hierarchy. tests/e2e/men-only.spec.ts checks the addresses and their answers.
 */

const db = postgres(process.env.TEST_DATABASE_URL ?? 'postgres://tenter:tenter@127.0.0.1:5432/tenter_test', { max: 1 })

/** Words that would name women (the side the shop does not sell). */
const WOMEN = /\b(women|women['’]s|woman|womenswear|her|heel)\b/i
/** Words that pair the sides, or name a side's journal. */
const PAIRS = /women and men|women['’]s and men['’]s|women or men|women['’]s journal|men['’]s journal/i

test.afterAll(async () => {
  await db.end()
})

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

/** Nothing on it names women, pairs women and men, or links to a women's address. */
async function expectNoWomen(scope: Page | Locator, where: string, found?: Set<string>) {
  const { text, attributes, links } = await wordsAndLinks(scope)
  for (const words of [text, ...attributes]) {
    expect(words.match(WOMEN)?.[0] ?? null, `${where}: “${excerpt(words, WOMEN)}”`).toBeNull()
    expect(words.match(PAIRS)?.[0] ?? null, `${where}: “${excerpt(words, PAIRS)}”`).toBeNull()
  }
  const wrong = links.filter((href) => /^\/women(\/|$|\?)/.test(href.split('#')[0]!))
  expect(wrong, `${where}: links to a women's address`).toEqual([])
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
  // A dialog fades in over --dur-base (240 ms): judged halfway, its words blend into the page behind
  // and fail on contrast they have once it is open. Wait for every animation that ends (not the
  // skeletons' endless sheen) to finish, so axe judges what the shopper reads.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => undefined)),
    ),
  )
  const builder = new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] })
  const results = await (include ? builder.include(include) : builder).analyze()
  await plain.evaluate((element) => (element as Element).remove())
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
}

async function fetchHtml(request: APIRequestContext, path: string) {
  const response = await request.get(path, { maxRedirects: 0 })
  return { status: response.status(), html: await response.text() }
}

/* ───────────────────────── The shop, walked ───────────────────────── */

/**
 * The products the shop shows (the seeded ten shirts; the added Oxford shirts are the same page
 * fourteen times). A product in a hidden category (T-shirts, to start with) has no page: t-shirts.spec.ts checks that.
 */
async function shirts(): Promise<string[]> {
  return (
    await db<{ slug: string }[]>`
      select p.slug from products p join categories c on c.id = p.category_id
      where p.status = 'active' and p.side = 'men' and not c.hidden and p.slug not like 'the-everyday-oxford-%' order by p.sort, p.id`
  ).map((p) => p.slug)
}

async function stories(): Promise<string[]> {
  return (await db<{ slug: string }[]>`select slug from journal_stories where published is not null order by story_date desc`).map((s) => s.slug)
}

test('the shop, walked: no word or link of women, no switch, no empty column, nothing scrolls sideways', async ({ page, request }) => {
  test.setTimeout(420_000)
  const found = new Set<string>()
  const pages = [
    '/',
    '/men/oxford-shirts',
    '/men/linen-shirts',
    '/men/denim-shirts',
    '/men/new-in',
    '/men/sale',
    ...(await shirts()).map((slug) => `/products/${slug}`),
    '/journal',
    ...(await stories()).map((slug) => `/journal/${slug}`),
    '/fabrics',
    '/fabrics/oxford-cotton',
    '/fabrics/cotton-linen',
    '/search',
    '/search?q=zzzz',
    '/help/size-guide',
    '/help/delivery',
    '/help/returns',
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
    await expectNoWomen(page, path, found)
    await expectNoSwitch(page)
    await expectNoOverflow(page, path)
    for (const id of ['complete-the-look', 'you-may-also-like', 'home-fabric', 'home-new', 'shop-the-story', 'fabric-others']) {
      await expectNoEmptyColumn(page.locator(`section[aria-labelledby="${id}"]`), `${path} #${id}`)
      await expectSharpPhotographs(page.locator(`section[aria-labelledby="${id}"]`), `${path} #${id}`)
    }
    if (path === '/journal') {
      await expectNoEmptyColumn(page.getByRole('list', { name: 'More stories' }), '/journal tiles')
      await expectSharpPhotographs(page.getByRole('list', { name: 'More stories' }), '/journal tiles')
    }
    // On phones /fabrics keeps two columns whatever the count.
    if (path === '/fabrics' && (page.viewportSize()?.width ?? 1440) >= 768) await expectNoEmptyColumn(page.getByRole('main').locator('ul[role="list"]').first(), '/fabrics')
  }

  // Every address the walk found answers.
  if (test.info().project.name === 'desktop') {
    for (const href of found) {
      if (href.startsWith('/admin') || href.startsWith('/api')) continue
      const status = (await request.get(href)).status()
      expect(status, href).toBeLessThan(400)
    }
  }
})

test('the header, the menu and the search dialog hold men’s clothing only', async ({ page }) => {
  test.setTimeout(120_000)
  await open(page, '/')
  const phone = (page.viewportSize()?.width ?? 1440) < 1080
  if (phone) {
    await page.getByRole('banner').getByRole('button', { name: 'Menu', exact: true }).click()
    const menu = page.getByRole('dialog', { name: 'Menu' })
    await expect(menu).toBeVisible()
    const sections = menu.getByRole('navigation', { name: 'Shop', exact: true })
    await expect(sections).toBeVisible()
    await expect(sections.getByRole('link', { name: /^Oxford shirts/ })).toHaveAttribute('href', '/men/oxford-shirts')
    await expect(menu.getByRole('group', { name: 'Shop for' })).toHaveCount(0)
    await expectNoWomen(menu, 'phone menu')
    // The sections start 12 px under the search field.
    const field = (await menu.getByRole('search').boundingBox())!
    const first = (await sections.getByRole('listitem').first().boundingBox())!
    expect(Math.round(first.y - (field.y + field.height))).toBe(12)
    await expect(menu.getByRole('link', { name: 'Stitchford, home' })).toHaveAttribute('href', '/')
    await axe(page, 'dialog[open]')
    await page.keyboard.press('Escape')
  } else {
    const nav = page.getByRole('banner').getByRole('navigation', { name: 'Shop', exact: true })
    await expect(nav).toBeVisible()
    for (const name of ['New in', 'Oxford shirts', 'Linen shirts', 'Cuban collar shirts', 'Formal shirts', 'Denim shirts', 'Sale']) await expect(nav.getByRole('link', { name, exact: true })).toBeVisible()
    await expectNoWomen(page.getByRole('banner'), 'header and mega menu')
    // A panel opened: the shirt types and the fabrics.
    await nav.locator('button[aria-controls]').first().click()
    const panel = page.locator(`#${await nav.locator('button[aria-controls]').first().getAttribute('aria-controls')}`)
    await expect(panel).toBeVisible()
    await expectNoWomen(panel, 'mega menu panel')
    await page.keyboard.press('Escape')
  }

  // The search dialog: one category list, popular searches that find something, the wordmark home.
  await page.getByRole('banner').getByRole('button', { name: 'Search' }).click()
  const dialog = page.getByRole('dialog', { name: 'Search' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('heading', { name: 'Shop by category' })).toBeVisible()
  await expectNoWomen(dialog, 'search dialog')
  // The dialog's bar shows the wordmark from 1080 px.
  if (!phone) await expect(dialog.getByRole('link', { name: 'Stitchford, home' })).toHaveAttribute('href', '/')
  await axe(page, 'dialog[open]')
  await dialog.getByRole('searchbox').fill('zzzz')
  await expect(dialog.getByText('No results for “zzzz”')).toBeVisible()
  await expectNoWomen(dialog, 'search dialog with no results')
  await page.keyboard.press('Escape')
  await axe(page)
})

test('the header balances around the wordmark, which leads home; one Search control at every width', async ({ page, request }) => {
  test.skip(test.info().project.name !== 'desktop', 'Measured at each width from the desktop project')
  test.setTimeout(120_000)
  for (const width of [390, 834, 1080, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await open(page, '/men/oxford-shirts')
    const banner = page.getByRole('banner')
    await expect(banner.getByRole('button', { name: 'Search' }), `${width}: one Search control`).toHaveCount(1)
    await expectNoSwitch(page)
    if (width < 1080) continue
    const link = banner.getByRole('link', { name: 'Stitchford, home' })
    const wordmark = (await link.boundingBox())!
    // The letters' centre: the wordmark's box ends with the letter spacing after its last letter.
    const trailing = await link.evaluate((el) => parseFloat(getComputedStyle(el).letterSpacing) || 0)
    const viewport = await page.evaluate(() => document.documentElement.clientWidth)
    expect(Math.abs(wordmark.x + (wordmark.width - trailing) / 2 - viewport / 2), `${width}: the wordmark is centred`).toBeLessThanOrEqual(1)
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
  // In the server's HTML (no JavaScript) the wordmark leads home, to "/".
  const { html } = await fetchHtml(request, '/men/oxford-shirts')
  const wordmarks = [...html.matchAll(/<a[^>]*aria-label="Stitchford, home"[^>]*>/g)].map((m) => m[0])
  expect(wordmarks.length).toBeGreaterThan(0)
  for (const tag of wordmarks) expect(tag).toContain('href="/"')
})

test('the phone home starts with the picture right under the header; a tablet sets it beside the headline', async ({ page }) => {
  test.skip(test.info().project.name !== 'phone', 'Phones and tablets')
  for (const width of [390, 834]) {
    await page.setViewportSize({ width, height: 844 })
    await open(page, '/')
    await expectNoSwitch(page)
    const header = (await page.getByRole('banner').boundingBox())!
    const figure = (await page.getByRole('main').locator('figure').first().boundingBox())!
    const headline = (await page.getByRole('main').getByRole('heading', { level: 1 }).boundingBox())!
    if (width < 768) {
      // Phones (design/brand/mock-phone.png): the picture across the page, the headline under it.
      expect(Math.abs(figure.y - (header.y + header.height)), `${width}: the picture meets the header`).toBeLessThanOrEqual(1)
      expect(figure.width, `${width}: across the page`).toBeGreaterThanOrEqual(width - 1)
      expect(headline.y).toBeGreaterThan(figure.y + figure.height)
    } else {
      // From 768 px (design/brand/mock-desktop.png): the picture in the first column, the headline beside it.
      expect(headline.x).toBeGreaterThan(figure.x + figure.width)
      expect(headline.y).toBeLessThan(figure.y + figure.height / 2)
    }
  }
})

test('the journal index keeps its lead the largest photograph, and kickers name categories', async ({ page }) => {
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

test('the ordinary 404 offers four ways on into the shop', async ({ page }) => {
  const unknown = await page.goto('/no-such-page')
  expect(unknown?.status()).toBe(404)
  const links = page.getByRole('main').getByRole('navigation').getByRole('link')
  await expect(links).toHaveCount(4)
  await expect(links.nth(0)).toHaveText('New in')
  await expect(links.nth(0)).toHaveAttribute('href', '/men/new-in')
  await expectNoWomen(page, '404')
  await expectNoOverflow(page, '404')
  await axe(page)
})

test('no row is left with an empty column at 834 and 1080 px, and every photograph in the rows is sharp', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'Both widths from one project; 390 and 1440 px are walked above')
  test.setTimeout(420_000)
  const paths = ['/', ...(await shirts()).map((slug) => `/products/${slug}`), '/products/the-everyday-oxford-01', '/products/the-everyday-oxford-02', '/journal', ...(await stories()).map((slug) => `/journal/${slug}`), '/fabrics', '/fabrics/oxford-cotton']
  for (const width of [834, 1080]) {
    await page.setViewportSize({ width, height: 900 })
    for (const path of paths) {
      await open(page, path)
      for (const id of ['complete-the-look', 'you-may-also-like', 'home-fabric', 'home-new', 'shop-the-story', 'fabric-others']) {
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
    for (const path of ['/', '/men/oxford-shirts', '/products/the-oxford-shirt', '/journal', '/journal/caring-for-cotton-and-linen', '/fabrics', '/fabrics/oxford-cotton', '/search', '/wishlist']) {
      await open(page, path)
      await expectNoOverflow(page, `${path} at ${width}`)
    }
  }
})
