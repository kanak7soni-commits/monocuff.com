import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import postgres from 'postgres'
import { SHIRTS } from './fixtures'
import { expectProfessionalCopy } from './helpers'

/*
 * Collection pages and search: filters, chips, Clear all, sort, Load more, the phone filter sheet,
 * the back button, the Sale collection, search results and no results, the header search count,
 * and a real 404 for an unknown collection. Runs in both projects (desktop 1440 px, phone 390 px);
 * steps that only exist at one size check the project first.
 *
 * The seeded catalogue has five women's coats and nothing reduced, so tests/e2e/fixtures.ts adds
 * what this spec needs (fourteen men's shirts and two reduced pieces) before the build and again
 * before the tests. The spec still waits until the site shows them, in case a server is reused.
 */

const db = postgres(process.env.TEST_DATABASE_URL ?? 'postgres://tenter:tenter@127.0.0.1:5432/tenter_test', { max: 1 })
const BASE = `http://localhost:${process.env.E2E_PORT ?? 3200}`

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768

async function axe(page: Page) {
  // A title streams in just after a client-side navigation: check the page once it has settled.
  await expect(page).not.toHaveTitle('')
  // @axe-core/playwright types its Page against an older Playwright; the object is the same.
  const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).analyze()
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
}

/** Catalogue reads are cached for a minute: wait until the site shows the added pieces. */
async function waitForCatalogue() {
  const ready = async () => {
    const page = (path: string) => fetch(`${BASE}${path}`).then((r) => r.text())
    const [shirts, women, men] = await Promise.all([page('/men/shirts'), page('/women/sale'), page('/men/sale')])
    return shirts.includes(`Showing 12 of ${SHIRTS} items`) && women.includes('The Swing Trench') && men.includes('The Moss Crew')
  }
  const deadline = Date.now() + 170_000
  while (!(await ready())) {
    if (Date.now() > deadline) throw new Error('The site did not show the added pieces within the cache lifetime.')
    await new Promise((resolve) => setTimeout(resolve, 3000))
  }
}

test.beforeAll(async ({}, testInfo) => {
  testInfo.setTimeout(200_000)
  await waitForCatalogue()
})

test.afterAll(async () => {
  await db.end()
})

/** The product names in a grid, in order, from each card's link ("/products/the-ecru-trench" → "The Ecru Trench"). */
async function namesIn(page: Page, scope: string): Promise<string[]> {
  const hrefs = await page.locator(`${scope} article > a[href^="/products/"]`).evaluateAll((links) => links.map((a) => a.getAttribute('href') ?? ''))
  return hrefs.map((href) =>
    href
      .replace('/products/', '')
      .split('-')
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' '),
  )
}

const gridNames = (page: Page) => namesIn(page, '#collection-grid')

/** The amounts in the grid, in rupees, in order (the price to pay, not a struck-through one). */
async function gridPrices(page: Page): Promise<number[]> {
  const texts = await page.locator('#collection-grid article .price').evaluateAll((prices) =>
    prices.map((price) => [...price.children].find((child) => !child.classList.contains('visually-hidden'))?.textContent ?? ''),
  )
  return texts.map((t) => Number(t.replace(/[^\d]/g, '')))
}

/** The count under the page's heading: "5 items". */
async function expectCount(page: Page, text: string) {
  await expect(page.getByRole('main').locator('header').first()).toContainText(text)
}

async function chooseInPanel(page: Page, panel: string, option: RegExp) {
  const bar = page.getByRole('form', { name: 'Filter and sort' })
  await bar.locator('summary', { hasText: panel }).click()
  await bar.getByRole('group', { name: panel }).getByRole('checkbox', { name: option }).check()
}

async function chooseInSheet(page: Page, option: { label: string; exact?: boolean }) {
  const sheet = page.getByRole('dialog', { name: 'Filter and sort' })
  await sheet.getByRole('checkbox', { name: option.label, exact: option.exact ?? true }).check()
}

async function openSheet(page: Page) {
  await page.getByRole('button', { name: /^Filter and sort/ }).click()
  const sheet = page.getByRole('dialog', { name: 'Filter and sort' })
  await expect(sheet).toBeVisible()
  return sheet
}

test.describe('a collection', () => {
  test('reads well, shows the real count and passes an accessibility check', async ({ page }) => {
    const response = await page.goto('/women/coats-jackets', { waitUntil: 'networkidle' })
    expect(response?.status()).toBe(200)
    await expect(page).toHaveTitle('Women’s coats & jackets | monocuff')
    await expect(page.getByRole('heading', { level: 1, name: 'Coats & jackets' })).toBeVisible()
    await expectCount(page, '5 items')
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Women' })).toHaveAttribute('href', '/women')
    await expect(page.locator('#collection-grid article')).toHaveCount(5)
    await expect(page.getByRole('heading', { name: 'Layered for evening' })).toBeVisible()
    await expect(page.getByRole('heading', { name: /Complimentary sleeve and hem alterations/ })).toBeVisible()
    await expect(page.getByText('Showing 5 of 5 items').first()).toBeVisible()
    await expect(page.getByRole('button', { name: 'Load more' })).toHaveCount(0)

    // The plain collection is indexed with its canonical address; structured data names the trail.
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${BASE}/women/coats-jackets`)
    await expect(page.locator('meta[name="robots"][content*="noindex"]')).toHaveCount(0)
    const ld = (await page.locator('script[type="application/ld+json"]').allTextContents()).map((json) => JSON.parse(json))
    const trail = ld.find((doc) => doc['@type'] === 'BreadcrumbList')
    expect(trail.itemListElement.map((item: { name: string }) => item.name)).toEqual(['Women', 'Coats & jackets'])
    expect(trail.itemListElement[1].item).toBe(`${BASE}/women/coats-jackets`)

    await expectProfessionalCopy(page)
    await axe(page)
  })

  test('filters by size and colour, with chips, Clear all and the back button', async ({ page }) => {
    await page.goto('/women/coats-jackets', { waitUntil: 'networkidle' })

    // Size L: the Check Overcoat is sold out in L.
    if (isPhone(page)) {
      await openSheet(page)
      await chooseInSheet(page, { label: 'L' })
    } else {
      await chooseInPanel(page, 'Size', /^L UK 12/)
    }
    await expect(page).toHaveURL(/\/women\/coats-jackets\?size=L$/)
    await expectCount(page, '4 items')
    await expect(page.locator('#collection-grid article')).toHaveCount(4)
    expect(await gridNames(page)).not.toContain('The Check Overcoat')
    // The filtered view is kept out of search results.
    await expect(page.locator('meta[name="robots"][content*="noindex"]').first()).toBeAttached()

    if (isPhone(page)) {
      await page.getByRole('dialog', { name: 'Filter and sort' }).getByRole('button', { name: 'Show 4 items' }).click()
      await expect(page.getByRole('dialog', { name: 'Filter and sort' })).toBeHidden()
      await openSheet(page)
      await chooseInSheet(page, { label: 'Ecru', exact: false })
      await page.getByRole('dialog', { name: 'Filter and sort' }).getByRole('button', { name: 'Show 1 item' }).click()
      await expect(page.getByRole('button', { name: 'Filter and sort (2)' })).toBeVisible()
    } else {
      await page.getByRole('form', { name: 'Filter and sort' }).getByRole('button', { name: 'Show 4 items' }).click()
      await chooseInPanel(page, 'Colour', /^Ecru/)
      await page.keyboard.press('Escape')
    }
    await expect(page).toHaveURL(/size=L&colour=ecru$/)
    await expectCount(page, '1 item')
    expect(await gridNames(page)).toEqual(['The Ecru Trench'])

    // A chip removes its filter, and focus moves to the chip left in its place.
    await page.getByRole('link', { name: 'Remove filter: colour ecru' }).click()
    await expect(page).toHaveURL(/\/women\/coats-jackets\?size=L$/)
    await expect(page.locator('#collection-grid article')).toHaveCount(4)
    await expect(page.getByRole('link', { name: 'Remove filter: size L' })).toBeFocused()

    // The back button restores the previous filter, and forward returns.
    await page.goBack()
    await expect(page).toHaveURL(/size=L&colour=ecru$/)
    await expect(page.locator('#collection-grid article')).toHaveCount(1)
    await page.goForward()
    await expect(page).toHaveURL(/\?size=L$/)

    // Clear all.
    if (isPhone(page)) {
      const sheet = await openSheet(page)
      await sheet.getByRole('link', { name: 'Clear all' }).click()
      await expect(page).toHaveURL(/\/women\/coats-jackets$/)
      // "Clear all" is now a disabled button; focus moves to "Show 5 items" instead of leaving the sheet.
      await expect(sheet.getByRole('button', { name: 'Show 5 items' })).toBeFocused()
      await sheet.getByRole('button', { name: 'Show 5 items' }).click()
    } else {
      await page.getByRole('link', { name: 'Clear all', exact: true }).click()
      await expect(page).toHaveURL(/\/women\/coats-jackets$/)
      // With no chips left, focus moves to the first filter rather than being lost.
      await expect(page.getByRole('form', { name: 'Filter and sort' }).locator('summary').first()).toBeFocused()
    }
    await expect(page.locator('#collection-grid article')).toHaveCount(5)
    await expectCount(page, '5 items')
    await expectProfessionalCopy(page)
  })

  test('sorts by price', async ({ page }) => {
    await page.goto('/women/coats-jackets', { waitUntil: 'networkidle' })
    if (isPhone(page)) {
      const sheet = await openSheet(page)
      await sheet.getByText('Price: low to high').click()
      await expect(page).toHaveURL(/sort=price-asc/)
      await sheet.getByRole('button', { name: 'Show 5 items' }).click()
    } else {
      await page.getByRole('form', { name: 'Filter and sort' }).locator('summary', { hasText: 'Sort' }).click()
      await page.getByRole('link', { name: 'Price: low to high' }).click()
      await expect(page).toHaveURL(/sort=price-asc/)
      await expect(page.getByText('Sort: Price: low to high')).toBeVisible()
    }
    await expect(async () => {
      const prices = await gridPrices(page)
      expect(prices).toHaveLength(5)
      expect(prices).toEqual([...prices].sort((a, b) => a - b))
    }).toPass()

    await page.goto('/women/coats-jackets?sort=price-desc')
    const prices = await gridPrices(page)
    expect(prices).toEqual([...prices].sort((a, b) => b - a))
    expect(prices[0]).toBe(68_500)
  })

  test('loads more in place, moves focus to the first new item and updates the tape measure', async ({ page }) => {
    await page.goto('/men/shirts', { waitUntil: 'networkidle' })
    await expectCount(page, `${SHIRTS} items`)
    await expect(page.locator('#collection-grid article')).toHaveCount(12)
    await expect(page.getByText(`Showing 12 of ${SHIRTS} items`).first()).toBeVisible()
    await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '12')

    await page.getByRole('button', { name: 'Load more' }).click()
    await expect(page).toHaveURL(/\/men\/shirts\?page=2$/)
    await expect(page.locator('#collection-grid article')).toHaveCount(SHIRTS)
    await expect(page.getByText(`Showing ${SHIRTS} of ${SHIRTS} items`).first()).toBeVisible()
    await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', String(SHIRTS))
    await expect(page.getByRole('button', { name: 'Load more' })).toHaveCount(0)
    await expect(page.locator('#collection-grid article').nth(12).locator('a[href^="/products/"]')).toBeFocused()

    // The address keeps both pages: a shared or reloaded link shows the same items.
    await page.reload()
    await expect(page.locator('#collection-grid article')).toHaveCount(SHIRTS)
    await expectProfessionalCopy(page)
    await axe(page)
  })

  test('on a tablet the look row sets its words under the photograph, and the fittings tile stays legible', async ({ page }) => {
    test.skip(isPhone(page), 'A tablet-width check, run once from the desktop project.')
    await page.setViewportSize({ width: 820, height: 1180 })
    await page.goto('/women/coats-jackets', { waitUntil: 'networkidle' })
    const look = page.locator('section', { has: page.getByRole('heading', { name: 'Layered for evening' }) }).first()
    const photo = await look.getByRole('img').boundingBox()
    const heading = await look.getByRole('heading', { name: 'Layered for evening' }).boundingBox()
    expect(heading!.y).toBeGreaterThan(photo!.y + photo!.height)
    // The tile's heading keeps to the photograph's lower part rather than covering it.
    const tile = page.locator('aside', { has: page.getByRole('heading', { name: /Complimentary sleeve/ }) })
    const tilePhoto = await tile.getByRole('img').boundingBox()
    const tileHeading = await tile.getByRole('heading').boundingBox()
    expect(tileHeading!.height).toBeLessThan(tilePhoto!.height / 3)
  })

  test('on a phone the trail, the grid and the fittings tile follow the MCollection board', async ({ page }) => {
    test.skip(!isPhone(page), 'A phone layout check.')
    await page.goto('/women/coats-jackets', { waitUntil: 'networkidle' })
    // The trail sits in its own row under the header, clear of the heading.
    const trail = (await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Women' }).boundingBox())!
    const heading = (await page.getByRole('heading', { level: 1, name: 'Coats & jackets' }).boundingBox())!
    expect(heading.y - (trail.y + trail.height)).toBeGreaterThanOrEqual(12)
    // 32 px between rows of cards.
    const cards = page.locator('#collection-grid article')
    const [first, second, third] = await Promise.all([0, 1, 2].map(async (n) => (await cards.nth(n).boundingBox())!))
    expect(Math.round(third!.y - Math.max(first!.y + first!.height, second!.y + second!.height))).toBe(32)
    // The tile's heading is set at the compact card name's size, its words at 13 px.
    const tile = page.locator('aside', { has: page.getByRole('heading', { name: /Complimentary sleeve/ }) })
    await expect(tile.getByRole('heading')).toHaveCSS('font-size', '17px')
    await expect(tile.getByText(/^In person at our Mumbai atelier/)).toHaveCSS('font-size', '13px')
  })

  test('the Sale collection shows only reduced pieces', async ({ page }) => {
    await page.goto('/women/sale', { waitUntil: 'networkidle' })
    await expect(page.getByRole('heading', { level: 1, name: 'Sale' })).toBeVisible()
    expect(await gridNames(page)).toEqual(['The Swing Trench'])
    const cards = page.locator('#collection-grid article')
    await expect(cards.first().getByText('Sale price', { exact: false })).toBeAttached()
    await expect(cards.first().getByText('was ₹55,000')).toBeVisible()
    await expectProfessionalCopy(page)
    await axe(page)

    await page.goto('/men/sale')
    expect(await gridNames(page)).toEqual(['The Moss Crew'])

    // In a category, "Sale" narrows the view to the reduced pieces.
    await page.goto('/women/coats-jackets?sale=1')
    expect(await gridNames(page)).toEqual(['The Swing Trench'])
  })
})

test.describe('the phone filter sheet', () => {
  test('opens, applies and closes', async ({ page }) => {
    test.skip(!isPhone(page), 'The sheet is the phone’s filter control.')
    await page.goto('/women/coats-jackets', { waitUntil: 'networkidle' })
    const trigger = page.getByRole('button', { name: 'Filter and sort' })
    await expect(trigger).toHaveAttribute('aria-haspopup', 'dialog')
    const sheet = await openSheet(page)
    await expect(sheet.getByRole('heading', { name: 'Filter and sort' })).toBeVisible()

    // As on the MFilterSheet board: the sheet rises to about four-fifths of the screen, so the
    // collection's heading stays in view above it.
    await expect(sheet.getByRole('button', { name: 'Close filters' })).toBeInViewport()
    // Measured once the sheet has finished rising.
    await sheet.evaluate((dialog) => Promise.all(dialog.getAnimations({ subtree: true }).map((a) => a.finished)))
    const panel = (await sheet.locator(':scope > div').first().boundingBox())!
    const pageHeading = (await page.getByRole('heading', { level: 1, name: 'Coats & jackets' }).boundingBox())!
    expect(panel.height).toBeLessThanOrEqual(page.viewportSize()!.height * 0.8)
    expect(pageHeading.y).toBeLessThan(panel.y)
    // Each sort choice is a 44 px row with its ring centred on the words; the chosen one is set in 500.
    const sortBy = sheet.getByRole('group', { name: 'Sort by' })
    expect(await sortBy.locator('label').evaluateAll((labels) => labels.map((l) => getComputedStyle(l).fontWeight))).toEqual(['500', '400', '400', '400'])
    const ring = (await sortBy.getByRole('radio', { name: 'New in' }).boundingBox())!
    const words = (await sortBy.getByText('New in', { exact: true }).boundingBox())!
    expect(Math.abs(ring.y + ring.height / 2 - (words.y + words.height / 2))).toBeLessThanOrEqual(2)

    await expect(sheet.getByRole('button', { name: 'Clear all' })).toBeDisabled()
    await expect(sheet.getByText('Sizes XS to XL are UK 6 to 14 and EU 34 to 42.')).toBeVisible()
    await axe(page)

    await chooseInSheet(page, { label: 'S' })
    await expect(page).toHaveURL(/size=S$/)
    await expect(sheet.getByText('S is UK 8 and EU 36.')).toBeVisible()
    await expect(sheet.getByRole('checkbox', { name: 'S', exact: true })).toBeChecked()
    await sheet.getByRole('button', { name: 'Show 5 items' }).click()
    await expect(sheet).toBeHidden()
    await expect(page.getByRole('button', { name: 'Filter and sort (1)' })).toBeFocused()
    await expect(page.getByRole('link', { name: 'Remove filter: size S' })).toBeVisible()

    // Esc closes it too, and the filter stays.
    await openSheet(page)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: 'Filter and sort' })).toBeHidden()
    await expect(page).toHaveURL(/size=S$/)
    await expectProfessionalCopy(page)
  })
})

test.describe('before the page is interactive', () => {
  // Blocks the application's scripts: the page streams in, but nothing is hydrated, as for a
  // shopper on a slow connection or with a script blocked.
  test.beforeEach(async ({ page }) => {
    await page.route('**/_next/static/**/*.js', (route) => route.abort())
  })

  test('filters are a form and Load more is a link', async ({ page }) => {
    await page.goto('/women/coats-jackets')
    if (isPhone(page)) {
      await page.locator('summary', { hasText: 'Filter and sort' }).click()
      // Open in place, the form scrolls with the page (a pinned bar would hide its lower half).
      const bar = page.locator('details[open]').locator('xpath=..')
      expect(await bar.evaluate((el) => getComputedStyle(el).position)).not.toBe('sticky')
      // The whole size tile is the checkbox's target.
      await page.locator('details[open] form').getByRole('checkbox', { name: 'L', exact: true }).check()
      await page.locator('details[open] form').getByRole('button', { name: 'Show 5 items' }).click()
    } else {
      await page.locator('summary', { hasText: 'Size' }).click()
      await page.getByRole('checkbox', { name: /^L UK 12/ }).check()
      await page.getByRole('group', { name: 'Size' }).getByRole('button', { name: 'Show 5 items' }).click()
    }
    await expect(page).toHaveURL(/size=L/)
    await expectCount(page, '4 items')
    await expect(page.locator('#collection-grid article')).toHaveCount(4)

    await page.goto('/men/shirts')
    await page.getByRole('link', { name: 'Load more' }).click()
    await expect(page).toHaveURL(/\/men\/shirts\?page=2$/)
    await expect(page.locator('#collection-grid article')).toHaveCount(SHIRTS)
  })
})

test.describe('unknown and empty collections', () => {
  test('an unknown category is a 404 from the very first request', async ({ page, request }) => {
    // A new address each run, so it cannot have been served before.
    const unknown = `/women/kids-${Date.now().toString(36)}`
    expect((await request.get(unknown)).status()).toBe(404)
    expect((await request.get('/men/dresses')).status()).toBe(404) // a women's category
    expect((await request.get('/women/coats-jackets')).status()).toBe(200)

    const response = await page.goto(`/men/old-lookbook-${Date.now().toString(36)}`)
    expect(response?.status()).toBe(404)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('We can’t find that page')
  })

  test('an empty category says so and offers a way out', async ({ page }) => {
    await page.goto('/women/shirts-blouses', { waitUntil: 'networkidle' })
    await expectCount(page, '0 items')
    await expect(page.getByRole('heading', { name: 'Nothing here at the moment' })).toBeVisible()
    await expect(page.getByText('We have no shirts or blouses for women in the shop yet.')).toBeVisible()
    await expect(page.getByRole('link', { name: /Coats & jackets/ }).last()).toHaveAttribute('href', '/women/coats-jackets')
    await expect(page.locator('meta[name="robots"][content*="noindex"]').first()).toBeAttached()
    await expectProfessionalCopy(page)
    await axe(page)
  })

  test('filters that match nothing explain how to see more', async ({ page }) => {
    await page.goto('/women/coats-jackets?size=L&colour=ink', { waitUntil: 'networkidle' })
    await expect(page.getByRole('heading', { name: 'No items match these filters' })).toBeVisible()
    await page.getByRole('link', { name: 'Clear all filters' }).click()
    await expect(page).toHaveURL(/\/women\/coats-jackets$/)
    await expect(page.locator('#collection-grid article')).toHaveCount(5)
  })
})

test.describe('search', () => {
  test('lists the three trenches, and says so when nothing matches', async ({ page }) => {
    await page.goto('/search?q=trench', { waitUntil: 'networkidle' })
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Results for “trench”')
    await expectCount(page, '3 items')
    const names = await namesIn(page, 'main ul[aria-label="Results for trench"]')
    expect(names.sort()).toEqual(['The Ecru Trench', 'The Field Trench', 'The Swing Trench'])
    await expect(page.locator('meta[name="robots"][content*="noindex"]').first()).toBeAttached()
    await expectProfessionalCopy(page)
    await axe(page)

    const form = page.getByRole('search', { name: 'Search the shop' })
    await form.getByRole('searchbox', { name: 'Search' }).fill('qwzx')
    await form.getByRole('button', { name: 'Search' }).click()
    await expect(page).toHaveURL(/\/search\?q=qwzx$/)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('No results for “qwzx”')
    await expect(page.getByText('Check the spelling, or try a broader word such as coat or jacket.')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Trench coat' })).toHaveAttribute('href', '/search?q=trench')
    await expect(page.getByRole('heading', { name: 'Shop by category' })).toBeVisible()
    await expectProfessionalCopy(page)
    await axe(page)

    // A popular search, then the back button: the field always shows the query the results are for.
    const field = form.getByRole('searchbox', { name: 'Search' })
    await page.getByRole('link', { name: 'Trench coat' }).click()
    await expect(page).toHaveURL(/\/search\?q=trench$/)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Results for “trench”')
    await expect(field).toHaveValue('trench')
    await page.goBack()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('No results for “qwzx”')
    await expect(field).toHaveValue('qwzx')
  })

  test('the header search gives the full count and the results page agrees', async ({ page }) => {
    await page.goto('/women', { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: 'Search' }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Search' })
    await dialog.getByRole('searchbox', { name: 'Search' }).fill('oxford')
    const seeAll = dialog.getByRole('link', { name: `See all ${SHIRTS} results` })
    await expect(seeAll).toHaveAttribute('href', '/search?q=oxford')
    await seeAll.click()
    await expect(page).toHaveURL(/\/search\?q=oxford$/)
    await expectCount(page, `${SHIRTS} items`)
    await expect(page.getByRole('list', { name: 'Results for oxford' }).locator('article')).toHaveCount(SHIRTS)
  })
})
