import { existsSync } from 'node:fs'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import postgres from 'postgres'
import { expectProfessionalCopy } from './helpers'

/*
 * The editorial pages: the home page, the journal, the fabrics and the help, legal and house
 * pages. Runs in both projects (desktop 1440 px and phone 390 px). Counts and prices are
 * read from the test database, so the pages are checked against the real catalogue rather than the
 * boards' sample numbers.
 */

const db = postgres(process.env.TEST_DATABASE_URL ?? 'postgres://tenter:tenter@127.0.0.1:5432/tenter_test', { max: 1 })

test.afterAll(async () => {
  await db.end()
})

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const items = (n: number) => (n === 1 ? '1 item' : `${n} items`)
const inr = (paise: number) => `₹${new Intl.NumberFormat('en-IN').format(Math.round(paise / 100))}`

/** Site paths listed in /sitemap.xml, which is built from the content and the catalogue. */
async function sitemapPaths(page: Page): Promise<string[]> {
  const xml = await (await page.request.get('/sitemap.xml')).text()
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]!).pathname)
}

const isContentPage = (path: string) => /^\/(help|legal|about|services)(\/|$)|^\/credits$/.test(path)

async function axe(page: Page) {
  // A title streams in just after a client-side navigation: check the page once it has settled.
  await expect(page).not.toHaveTitle('')
  // @axe-core/playwright types its Page against an older Playwright; the object is the same.
  const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).analyze()
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
}

/** Categories with something in them, and their counts, as the home page should show them (the shop sells men's clothing only). */
async function categoryCounts() {
  return db<{ name: string; slug: string; count: number }[]>`
    select c.name, c.slug, count(p.id)::int as count
    from categories c
    join products p on p.category_id = c.id and p.status = 'active'
    where c.side = 'men' and not c.hidden
    group by c.name, c.slug, c.sort
    having count(p.id) > 0
    order by c.sort`
}

/**
 * The fabrics on the shop, in order (src/server/catalog.ts, getFabrics): one whose items on sale are
 * all in a hidden category is hidden with them (Cotton jersey, while the T-shirts are hidden).
 */
async function shownFabrics() {
  return db<{ slug: string; name: string }[]>`
    select f.slug, f.name from fabrics f
    where not exists (select 1 from products p where p.fabric_id = f.id and p.status = 'active')
      or exists (select 1 from products p join categories c on c.id = p.category_id where p.fabric_id = f.id and p.status = 'active' and not c.hidden)
    order by f.sort`
}

/**
 * Every link inside the page's main content must lead somewhere. Product pages are built by
 * another part of the site; until their route exists, links to them are left for that build.
 */
async function expectInternalLinksResolve(page: Page) {
  const hrefs = await page.locator('main a[href^="/"]').evaluateAll((links) => [
    ...new Set(links.map((a) => (a as HTMLAnchorElement).getAttribute('href')!.split('#')[0]!).filter(Boolean)),
  ])
  expect(hrefs.length).toBeGreaterThan(10)
  const productRouteBuilt = existsSync('src/app/(shop)/products')
  const failures: string[] = []
  for (const href of hrefs) {
    if (href.startsWith('/products/') && !productRouteBuilt) continue
    const response = await page.request.get(href, { maxRedirects: 0 })
    if (response.status() >= 400) failures.push(`${href} ${response.status()}`)
  }
  expect(failures).toEqual([])
}

test('the home page shows the real catalogue, and every link in it resolves', async ({ page }) => {
  await page.goto('/', { waitUntil: 'networkidle' })
  const main = page.locator('main')
  // The approved lines (design/brand/voice.md): the label, the headline and the two links.
  await expect(main.getByRole('heading', { level: 1 })).toHaveText('Shirts for every occasion')
  await expect(page).toHaveTitle('Stitchford: men’s shirts')
  await expect(main.getByText('Made in India', { exact: true }).first()).toBeVisible()
  await expect(main.getByRole('link', { name: 'Shop new arrivals', exact: true })).toHaveAttribute('href', '/men/new-in')
  await expect(main.getByRole('link', { name: 'Size guide', exact: true })).toHaveAttribute('href', '/help/size-guide')
  const [storyFabric] = await db<{ name: string; slug: string; origin: string; count: number }[]>`
    select f.name, f.slug, f.origin, count(p.id)::int as count from fabrics f join products p on p.fabric_id = f.id and p.status = 'active'
    where f.slug = 'oxford-cotton' group by f.name, f.slug, f.origin`
  // In the mock's order: New in, Shop by category, the featured fabric, the quality band, the services band and the journal.
  const order = ['New in', 'Shop by category', storyFabric!.name, 'Why choose Stitchford', 'Shop with confidence', 'From the journal']
  const tops: number[] = []
  for (const name of order) {
    const heading = main.getByRole('heading', { level: 2, name, exact: true })
    await expect(heading).toBeVisible()
    tops.push((await heading.boundingBox())!.y)
  }
  expect([...tops].sort((a, b) => a - b)).toEqual(tops)
  // No gifting band and no atelier band: Stitchford has neither (STITCHFORD.md §8).
  for (const name of [/gifts/i, 'Finished by hand', 'Shop by fabric']) await expect(main.getByRole('heading', { level: 2, name })).toHaveCount(0)

  // Shop by category: each category with its real count, linking to its collection; one index, after New in.
  const categories = main.getByRole('region', { name: 'Shop by category' })
  for (const c of await categoryCounts()) {
    const link = categories.getByRole('link', { name: new RegExp(`^${escape(c.name)}\\s+${items(c.count)}$`) })
    await expect(link).toHaveAttribute('href', `/men/${c.slug}`)
  }
  await expect(categories.locator('a[href="#home-gifts"]')).toHaveCount(0)
  await expect(categories.getByRole('link', { name: /gifts/i })).toHaveCount(0)
  await expect(main.getByRole('region', { name: 'Shop by category' })).toHaveCount(1)

  // New in: the three newest shirts beside the headline, and the count of all of them. Phones keep to
  // full rows of two, so an odd last one is left to "Shop all new arrivals".
  const [newRow] = await db<{ count: number }[]>`select count(*)::int as count from products p join categories c on c.id = p.category_id where p.is_new and p.status = 'active' and p.side = 'men' and not c.hidden`
  const newCount = newRow!.count
  await expect(main.getByRole('link', { name: `Shop all new arrivals (${newCount})` })).toHaveAttribute('href', '/men/new-in')
  const newIn = main.getByRole('list', { name: 'New in' })
  const newShown = Math.min(newCount, 3)
  await expect(newIn.getByRole('listitem')).toHaveCount(isPhone(page) && newShown > 1 && newShown % 2 ? newShown - 1 : newShown)
  if (!isPhone(page)) {
    // From 1080 px New in sits under the words, beside the picture.
    const picture = (await main.locator('figure').first().boundingBox())!
    const newBox = (await main.getByRole('region', { name: 'New in' }).boundingBox())!
    expect(newBox.x).toBeGreaterThan(picture.x + picture.width)
    expect(newBox.y).toBeLessThan(picture.y + picture.height)
  }

  // The featured fabric: its own words and facts from the catalogue, and its products one link away.
  const fabric = main.getByRole('region', { name: storyFabric!.name, exact: true })
  await expect(fabric.getByRole('img')).toHaveAttribute('alt', /\S/)
  // Under the swatch, never on it: the generated swatch says it is an illustration.
  await expect(fabric.locator('figcaption')).toHaveText(`${storyFabric!.name}, close up. Image for illustration purposes only.`)
  await expect(fabric.getByText(storyFabric!.origin, { exact: true })).toBeVisible()
  await expect(fabric.getByRole('link', { name: `Shop ${storyFabric!.name} (${storyFabric!.count})` })).toHaveAttribute('href', `/fabrics/${storyFabric!.slug}`)
  await expect(fabric.getByRole('link', { name: `All fabrics (${(await shownFabrics()).length})` })).toHaveAttribute('href', '/fabrics')

  // The quality band: three reasons on the dark ground, with the lay plan of a shirt's pieces on its marker paper.
  const making = main.getByRole('region', { name: 'Why choose Stitchford' })
  await expect(making.getByRole('heading', { level: 3 })).toHaveText(['Comfortable fabrics', 'Consistent sizing', 'Made in India'])
  await expect(making.getByRole('img', { name: /^Drawing of a shirt’s pattern pieces laid out on fabric for cutting/ })).toBeVisible()

  // The photograph (STITCHFORD.md §2.7), whole beside the headline and cropped from its top edge on
  // phones. It shows no product of the shop's, so its caption says what it shows, credits the
  // photographer, and names and links nothing on sale.
  const hero = main.getByRole('img', { name: /^A bearded man in a dark green shirt with white buttons/ })
  await expect(hero).toBeVisible()
  await expect(hero).toHaveAttribute('src', /man-in-a-dark-green-shirt\.jpg/)
  const heroCaption = main.locator('figcaption').first()
  await expect(heroCaption).toHaveText('A dark green shirt, worn untucked with jeans. Photograph by Thirdman.')
  await expect(heroCaption.getByRole('link')).toHaveCount(0)
  await expect(heroCaption.getByRole('button')).toHaveCount(0)

  // The services band: delivery and returns as the settings have them, and size assistance, at every width.
  const services = main.getByRole('region', { name: 'Shop with confidence' })
  await expect(services.getByRole('link', { name: /^Delivery Standard delivery is free on orders of ₹999 or more, and ₹79 below that\./ })).toHaveAttribute('href', '/help/delivery')
  await expect(services.getByRole('link', { name: /^Returns and exchanges Free returns and size exchanges within 15\sdays of delivery/ })).toHaveAttribute('href', '/help/returns')
  await expect(services.getByText('Unsure of your size? Our customer care team will help you choose.')).toBeVisible()
  await expect(services.getByRole('link', { name: 'Chat with us on WhatsApp' })).toHaveAttribute('href', /^https:\/\/wa\.me\//)

  // Structured data for the site.
  const jsonLd = await page.locator('script[type="application/ld+json"]').allTextContents()
  expect(jsonLd.join(' ')).toContain('"Organization"')
  expect(jsonLd.join(' ')).toContain('"WebSite"')

  await expectProfessionalCopy(page)
  await axe(page)
  await expectInternalLinksResolve(page)
})

test('Shop the look asks for a size for each piece, then puts the whole look in the bag', async ({ page }) => {
  // The Denim shirts collection's look: the Denim Shirt and the Chambray Shirt.
  await page.goto('/men/denim-shirts', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /^Shop the look \(2 items\)/ }).first().click()
  const panel = page.getByRole('dialog', { name: 'Shop the look' })
  await expect(panel).toBeVisible()
  await expect(panel.getByRole('heading', { name: 'The Denim Shirt' })).toBeVisible()
  await expect(panel.getByRole('heading', { name: 'The Chambray Shirt' })).toBeVisible()
  const sizes = panel.getByRole('group', { name: /^Size/ })
  await expect(sizes).toHaveCount(2)

  await panel.getByRole('button', { name: 'Add both to bag' }).click()
  await expect(panel.getByRole('alert').filter({ hasText: 'Please choose a size.' })).toHaveCount(2)
  await expect(sizes.nth(0).getByRole('button').first()).toBeFocused()
  await axe(page)

  await sizes.nth(0).getByRole('button', { name: /^S\b/ }).click()
  await sizes.nth(1).getByRole('button', { name: /^S\b/ }).click()
  await panel.getByRole('button', { name: 'Add both to bag' }).click()
  const bag = page.getByRole('dialog', { name: /Added to your bag/ })
  await expect(bag).toBeVisible()
  await expect(bag.getByRole('link', { name: /^The Denim Shirt/ })).toBeVisible()
  await expect(bag.getByRole('link', { name: /^The Chambray Shirt/ })).toBeVisible()
  await expect(panel).toBeHidden()
})

test('a journal story reads as on the Journal board and offers its pieces', async ({ page }) => {
  await page.goto('/journal/how-a-shirt-should-fit', { waitUntil: 'networkidle' })
  const main = page.locator('main')
  await expect(main.getByRole('heading', { level: 1 })).toHaveText('How a shirt should fit')
  // The kicker is the story's kind: the shop sells men only, so no story is the other side's.
  await expect(main.getByRole('link', { name: 'Fit', exact: true })).toHaveAttribute('href', '/journal')
  // It opens with an editorial photograph (STITCHFORD.md §4.5), its photographer credited at the end
  // of its caption, so the byline names none; a photograph is no illustration.
  await expect(main.getByText('Written by Meera Iyer.', { exact: true })).toBeVisible()
  await expect(main.getByText(/Photographs by/)).toHaveCount(0)
  const hero = main.locator('figure').first()
  await expect(hero.getByRole('img', { name: 'A man in a white shirt fastening a turned-back double cuff, seen from the collar down' })).toBeVisible()
  // The 3 : 2 photograph fills a 4 : 3 frame on phones, so it is fetched an eighth wider there.
  await expect(hero.getByRole('img')).toHaveAttribute('sizes', '(min-width: 1440px) 1312px, (min-width: 768px) 92vw, 104vw')
  await expect(hero.locator('figcaption')).toHaveText('A man fastening the cuff of a white shirt. Photograph by Caleb Oquendo.')
  await expect(main.getByText('5-minute read').first()).toBeVisible()
  await expect(main.locator('blockquote')).toContainText('If it sits at the edge of your shoulder, the rest of the shirt is likely to fit well.')
  await expect(main.getByRole('link', { name: 'Shop the Oxford Shirt' })).toHaveAttribute('href', '/products/the-oxford-shirt')
  // Beside the words, the shirt from the front, never its back.
  await expect(main.getByRole('complementary', { name: 'The Oxford Shirt' }).locator('img')).toHaveAttribute('src', /white-front\.jpg/)
  // The technical drawing with the four points every product page measures, served as it is.
  const drawing = main.getByRole('img', { name: /^Technical drawing of the Oxford Shirt/ })
  await expect(drawing).toHaveAttribute('src', '/images/products/the-oxford-shirt/flat.svg')
  // It loads as it nears the screen.
  await drawing.scrollIntoViewIfNeeded()
  await expect.poll(() => drawing.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true)
  await expect(drawing.locator('xpath=ancestor::figure[1]')).not.toContainText('Image for illustration purposes only.')

  const shop = main.getByRole('region', { name: 'Shop the story' })
  const productSlugs = ['the-oxford-shirt', 'the-poplin-shirt', 'the-cuban-collar-shirt']
  const rows = await db<{ slug: string; price: number }[]>`select slug, price from products where slug in ${db(productSlugs)}`
  await expect(shop.getByRole('list', { name: 'Shop the story' }).getByRole('listitem')).toHaveCount(productSlugs.length)
  const total = rows.reduce((sum, r) => sum + r.price, 0)
  await expect(shop.getByRole('button', { name: `Shop all three, ${inr(total)}` })).toBeVisible()
  const next = shop.getByRole('complementary', { name: 'Read next' }).getByRole('link')
  await expect(next).toHaveText('Oxford, poplin or linen')
  await expect(next).toHaveAttribute('href', '/journal/oxford-poplin-or-linen')

  const ld = (await page.locator('script[type="application/ld+json"]').allTextContents()).join(' ')
  expect(ld).toContain('"Article"')
  expect(ld).toContain('"BreadcrumbList"')

  await expectProfessionalCopy(page)
  await axe(page)

  const stories = (await sitemapPaths(page)).filter((path) => path.startsWith('/journal/'))
  const [published] = await db<{ count: number }[]>`select count(*)::int as count from journal_stories where published is not null`
  expect(stories.length).toBe(published!.count)
  await page.goto('/journal', { waitUntil: 'networkidle' })
  await expect(page.getByRole('heading', { level: 1, name: 'Journal' })).toBeVisible()
  const listed = await page.locator('main a[href^="/journal/"]').evaluateAll((links) => links.map((a) => a.getAttribute('href')))
  expect(new Set(listed)).toEqual(new Set(stories))
  await expectProfessionalCopy(page)
  await axe(page)

  // Every story opens with its title as the page's heading and document title.
  for (const path of stories) {
    await page.goto(path, { waitUntil: 'domcontentloaded' })
    const title = (await page.getByRole('heading', { level: 1 }).textContent())!.trim()
    await expect(page).toHaveTitle(`${title} | Stitchford`)
    await expect(page.getByRole('heading', { level: 2, name: 'Shop the story' })).toBeVisible()
  }
})

test('the fabrics show where each is woven and the pieces made in it', async ({ page }) => {
  await page.goto('/fabrics', { waitUntil: 'networkidle' })
  await expect(page.getByRole('heading', { level: 1, name: 'Fabrics' })).toBeVisible()
  const fabrics = await shownFabrics()
  await expect(page.locator('main').getByRole('heading', { level: 2 })).toHaveText(fabrics.map((f) => f.name))
  for (const f of fabrics) await expect(page.locator('main').getByRole('link', { name: f.name, exact: true })).toHaveAttribute('href', `/fabrics/${f.slug}`)
  await expectProfessionalCopy(page)
  await axe(page)

  await page.locator('main').getByRole('link', { name: 'Cotton-linen', exact: true }).click()
  await expect(page).toHaveURL(/\/fabrics\/cotton-linen$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Cotton-linen' })).toBeVisible()
  await expect(page.getByText('Bhilwara, Rajasthan', { exact: true })).toBeVisible()
  // The generated swatch says it is an illustration, under the picture.
  await expect(page.getByRole('main').locator('figure').first().locator('figcaption')).toHaveText('Cotton-linen, close up. Image for illustration purposes only.')
  const made = await db<{ name: string }[]>`
    select p.name from products p join fabrics f on f.id = p.fabric_id where f.slug = 'cotton-linen' and p.status = 'active' order by p.sort`
  const list = page.getByRole('list', { name: 'Styles in cotton-linen' })
  await expect(list.getByRole('listitem')).toHaveCount(made.length)
  for (const p of made) await expect(list.getByRole('link', { name: new RegExp(`${escape(p.name)} in`) })).toBeVisible()
  await expectProfessionalCopy(page)
  await axe(page)
})

test('every help, legal and house page loads with its title', async ({ page }) => {
  test.setTimeout(240_000)
  const paths = (await sitemapPaths(page)).filter(isContentPage)
  // Every page the footer links to (other than order tracking) is among them.
  for (const path of ['/help/contact', '/help/delivery', '/help/returns', '/help/size-guide', '/help/faqs', '/about', '/legal/terms', '/legal/privacy', '/legal/cookies', '/legal/accessibility', '/legal/grievance', '/credits']) {
    expect(paths).toContain(path)
  }
  // Gift cards are not offered (STITCHFORD.md §5), nor fittings, the atelier or careers (§8): no page for them in the sitemap.
  for (const path of ['/gift-cards', '/services/fittings', '/about/atelier', '/about/careers']) expect(paths).not.toContain(path)
  for (const path of paths) {
    const response = await page.goto(path, { waitUntil: 'domcontentloaded' })
    expect(response?.status(), path).toBe(200)
    const heading = page.getByRole('heading', { level: 1 })
    await expect(heading, path).toHaveCount(1)
    const title = (await heading.textContent())!.trim()
    expect(title.length, path).toBeGreaterThan(2)
    await expect(page).toHaveTitle(`${title} | Stitchford`)
    if (path.startsWith('/legal/')) await expect(page.getByText(/^Last updated \d{1,2} \w+ \d{4}$/), path).toBeVisible()
    await expectProfessionalCopy(page)
    await axe(page)
  }
})

test('help pages list the other help pages, and an unknown page is a 404', async ({ page }) => {
  await page.goto('/help/returns')
  const nav = page.getByRole('navigation', { name: 'Customer care pages' }).filter({ visible: true })
  await expect(nav.getByRole('link', { name: 'Returns & exchanges' })).toHaveAttribute('aria-current', 'page')
  await expect(nav.getByRole('link', { name: 'Delivery' })).toHaveAttribute('href', '/help/delivery')
  await expect(nav.getByRole('link', { name: 'FAQs' })).toHaveAttribute('href', '/help/faqs')

  // Even the very first visit to an address that has never been asked for answers 404 (the proxy
  // checks it before the prerendered shell can stream with a 200), including addresses beside the
  // single pages and the sections that have no page of their own.
  const fresh = `nothing-${Date.now().toString(36)}`
  for (const href of [
    `/help/${fresh}`,
    `/legal/${fresh}`,
    `/journal/${fresh}`,
    `/fabrics/${fresh}`,
    `/about/${fresh}`,
    `/services/${fresh}`,
    // The gift cards page went with gift cards (STITCHFORD.md §5); the fittings, atelier and careers
    // pages and the fitting story went with them (§8): their old addresses answer 404, never a redirect.
    '/gift-cards',
    `/gift-cards/${fresh}`,
    '/services',
    '/services/fittings',
    '/about/atelier',
    '/about/careers',
    '/journal/what-happens-at-a-fitting',
    '/help',
    '/fabrics/OXFORD-COTTON',
  ]) {
    const response = await page.goto(href)
    expect(response?.status(), href).toBe(404)
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' }), href).toBeVisible()
    await expect(page.locator('meta[name="robots"][content*="noindex"]').first(), href).toBeAttached()
  }
})

/**
 * On a touch screen every link and button in the page's content is at least 44 px tall, except
 * links inside running text, and links stretched over their whole card.
 */
async function smallTouchTargets(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const small: string[] = []
    for (const el of document.querySelectorAll<HTMLElement>('main a[href], main button, main summary')) {
      const box = el.getBoundingClientRect()
      if (!box.width || !box.height) continue
      const parent = el.parentElement
      const inText =
        getComputedStyle(el).display === 'inline' &&
        !!parent &&
        /^(P|LI|SPAN|FIGCAPTION)$/.test(parent.tagName) &&
        (parent.textContent ?? '').trim().length > (el.textContent ?? '').trim().length + 3
      const after = getComputedStyle(el, '::after')
      const stretched = after.content !== 'none' && after.position === 'absolute'
      if (!inText && !stretched && box.height < 44) small.push(`${(el.textContent ?? '').trim().slice(0, 40)} (${Math.round(box.height)} px)`)
    }
    return small
  })
}

test('links and buttons are at least 44 px tall on a touch screen', async ({ page }) => {
  test.skip(!isPhone(page), 'The phone project is the touch screen.')
  for (const path of ['/', '/men/oxford-shirts', '/journal/how-a-shirt-should-fit', '/fabrics/cotton-linen', '/about', '/help/contact', '/credits']) {
    await page.goto(path, { waitUntil: 'networkidle' })
    expect(await smallTouchTargets(page), path).toEqual([])
  }
})

test('the FAQs open and close from the keyboard', async ({ page }) => {
  await page.goto('/help/faqs', { waitUntil: 'networkidle' })
  const item = page.locator('main details').filter({ has: page.locator('summary', { hasText: 'Can I pay with UPI?' }) })
  const question = item.locator('summary')
  await expect(item).not.toHaveAttribute('open', '')
  await question.focus()
  await expect(question).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(item).toHaveAttribute('open', '')
  await expect(item.getByText(/UPI/).last()).toBeVisible()
  await page.keyboard.press('Space')
  await expect(item).not.toHaveAttribute('open', '')

  // Tab moves on to the next question.
  await page.keyboard.press('Tab')
  await expect(page.locator('main summary').filter({ hasText: 'Do you offer cash on delivery?' })).toBeFocused()

  const ld = (await page.locator('script[type="application/ld+json"]').allTextContents()).join(' ')
  expect(ld).toContain('"FAQPage"')
  expect(ld).toContain('Can I pay with UPI?')
})

/** Characters on each full line of an element's text (its last line left out). */
async function charactersPerLine(page: Page, selector: string): Promise<number[]> {
  return page.locator(selector).first().evaluate((el) => {
    const lines = new Map<number, number>()
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node as Text
      for (let i = 0; i < text.length; i++) {
        const range = document.createRange()
        range.setStart(text, i)
        range.setEnd(text, i + 1)
        const rect = range.getClientRects()[0]
        if (rect) lines.set(Math.round(rect.top), (lines.get(Math.round(rect.top)) ?? 0) + 1)
      }
    }
    return [...lines.values()].slice(0, -1)
  })
}

test('the editorial pages keep the boards’ finishing', async ({ page }) => {
  // The pull quote sets each sentence on a line of its own (Journal board).
  await page.goto('/journal/how-a-shirt-should-fit', { waitUntil: 'networkidle' })
  const quote = page.locator('main blockquote p')
  await expect(quote.locator('br')).toHaveCount(1)
  expect(await quote.evaluate((p) => (p as HTMLElement).innerText.split('\n').at(-1))).toBe('If it sits at the edge of your shoulder, the rest of the shirt is likely to fit well.')
  // The house face keeps its old-style figures ("5 to 9 cm"); amounts keep lining figures.
  expect(await page.locator('main p').filter({ hasText: '5 to 9 cm' }).evaluate((p) => getComputedStyle(p).fontVariantNumeric)).not.toContain('lining')
  expect(await page.locator('main .price').first().evaluate((p) => getComputedStyle(p).fontVariantNumeric)).toContain('lining-nums')

  // A fabric swatch fetches a file wide enough for the photograph it crops (a 3 : 2 photograph in a square or 4 : 3 frame is drawn wider than its frame).
  await page.goto('/fabrics/cotton-linen', { waitUntil: 'networkidle' })
  const swatch = page.locator('main article img').first()
  await expect.poll(() => swatch.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true)
  const drawn = await swatch.evaluate((img: HTMLImageElement) => {
    const box = img.getBoundingClientRect()
    // object-fit: cover draws the 3 : 2 photograph at the frame's height, so it is wider than the frame.
    const width = Math.max(box.width, box.height * (img.naturalWidth / img.naturalHeight))
    // The width of the file chosen from the srcset (naturalWidth reports the width the sizes asked for).
    return { needed: Math.min(1200, width * devicePixelRatio), fetched: Number(new URL(img.currentSrc).searchParams.get('w')) }
  })
  expect(drawn.fetched).toBeGreaterThanOrEqual(drawn.needed * 0.9)

  // Help, legal and house text runs 55 to 70 characters a line (Type board).
  await page.goto('/help/delivery', { waitUntil: 'networkidle' })
  if (!isPhone(page)) {
    const lines = await charactersPerLine(page, 'main h2 + p')
    expect(Math.max(...lines)).toBeLessThanOrEqual(74)
    expect(lines.reduce((a, b) => a + b, 0) / lines.length).toBeLessThanOrEqual(70)
  }

  // A photograph set aside on a house page sits beside the text that follows it from 1080 px.
  await page.goto('/about', { waitUntil: 'networkidle' })
  const aside = page.locator('main figure').filter({ hasText: 'Folded shirts in plain colours, stripes and checks.' })
  const next = page.locator('main p').filter({ hasText: /^Our range includes button-down Oxford shirts/ })
  const [figureBox, textBox] = [(await aside.boundingBox())!, (await next.boundingBox())!]
  if (isPhone(page)) {
    expect(figureBox.y + figureBox.height).toBeLessThanOrEqual(textBox.y)
    expect(Math.abs(figureBox.x - textBox.x)).toBeLessThan(2)
  } else {
    expect(figureBox.x).toBeGreaterThan(textBox.x + 300)
    expect(figureBox.y).toBeLessThan(textBox.y + 40)
    // The next heading clears the photograph.
    const heading = (await page.getByRole('heading', { level: 2, name: 'Our fabrics' }).boundingBox())!
    expect(heading.y).toBeGreaterThan(figureBox.y + figureBox.height)
  }

  // On an inverse ground (the footer, now that the atelier band is gone) the focus ring is sprig, not ink.
  await page.goto('/', { waitUntil: 'networkidle' })
  const footerLink = page.getByRole('contentinfo').getByRole('link').filter({ visible: true }).first()
  await footerLink.focus()
  expect(await footerLink.evaluate((a) => getComputedStyle(a).outlineColor)).toBe('rgb(134, 200, 166)')
})

test('the shop frame and the editorial pages reflow at 320 px without scrolling sideways', async ({ page }) => {
  test.skip(isPhone(page), 'Run once, at a 320 px viewport.')
  await page.setViewportSize({ width: 320, height: 700 })
  for (const path of ['/', '/journal/how-a-shirt-should-fit', '/fabrics/cotton-linen', '/help/contact', '/legal/terms']) {
    await page.goto(path, { waitUntil: 'networkidle' })
    const widths = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, viewport: document.documentElement.clientWidth }))
    expect(widths.page, path).toBeLessThanOrEqual(widths.viewport)
    await expect(page.getByRole('banner').getByRole('link', { name: /^Bag/ }), path).toBeInViewport({ ratio: 1 })
  }
})
