import { createHash, randomBytes } from 'node:crypto'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from './base'
import { db } from './db'
import { expectProfessionalCopy, interactive } from './helpers'

/*
 * The site shell: header, navigation, search dialog, phone menu, bag drawer and full-page bag,
 * footer newsletter and the 404 page. The shop sells men's clothing only, so the header carries no
 * Women / Men switch. Runs in both projects (desktop 1440 px and phone 390 px); steps that only exist at one size check the project first.
 */

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768

async function axe(page: Page) {
  // A title streams in just after a client-side navigation: check the page once it has settled.
  await expect(page).not.toHaveTitle('')
  // @axe-core/playwright types its Page against an older Playwright; the object is the same.
  const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).analyze()
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
}

/** A browser session holding the Linen Shirt (Sand, S) and the Oxford Shirt (Sky, S) in its bag, signed in where a customer is given. */
async function sessionWithBag(page: Page, customer: string | null = null) {
  const token = randomBytes(24).toString('base64url')
  const id = createHash('sha256').update(token).digest('hex')
  await db`insert into sessions (id, user_id, expires_at) values (${id}, ${customer}, now() + interval '1 day')`
  const [cart] = await db<{ id: string }[]>`insert into carts (session_id, user_id) values (${customer ? null : id}, ${customer}) returning id`
  const variants = await db<{ id: number }[]>`
    select v.id from variants v
    join products p on p.id = v.product_id
    join product_colours c on c.id = v.colour_id
    where (p.slug = 'the-linen-shirt' and c.name = 'Sand' and v.size = 'S')
       or (p.slug = 'the-oxford-shirt' and c.name = 'Sky' and v.size = 'S')
    order by p.price desc`
  for (const v of variants) await db`insert into cart_lines (cart_id, variant_id, quantity) values (${cart!.id}, ${v.id}, 1)`
  await page.context().addCookies([{ name: 'stitchford_session', value: token, domain: 'localhost', path: '/', sameSite: 'Lax' }])
}

test.describe('header', () => {
  test('the wordmark leads home, the navigation holds the shirt types, and there is no Women / Men switch', async ({ page }) => {
    await page.goto('/men/oxford-shirts', { waitUntil: 'networkidle' })
    await expect(page.getByRole('group', { name: 'Shop for' })).toHaveCount(0)
    await expect(page.locator('button[aria-pressed]').filter({ hasText: /^(Women|Men)$/ })).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Stitchford, home' }).first()).toHaveAttribute('href', '/')
    // The wordmark is the brand's drawing (STITCHFORD.md §2.2): 27 px tall from 1080 px, 21 px below, in a 44 px target.
    const home = page.getByRole('banner').getByRole('link', { name: 'Stitchford, home' })
    const drawing = home.locator('svg[data-wordmark="drawn"]')
    await expect(drawing).toBeVisible()
    expect(Math.round((await drawing.boundingBox())!.height)).toBe(isPhone(page) ? 21 : 27)
    expect((await home.boundingBox())!.height).toBeGreaterThanOrEqual(44)

    if (!isPhone(page)) {
      const nav = page.getByRole('navigation', { name: 'Shop', exact: true })
      for (const [name, href] of [
        ['New in', '/men/new-in'],
        ['Oxford shirts', '/men/oxford-shirts'],
        ['Linen shirts', '/men/linen-shirts'],
        ['Cuban collar shirts', '/men/cuban-collar-shirts'],
        ['Formal shirts', '/men/formal-shirts'],
        ['Denim shirts', '/men/denim-shirts'],
        ['Sale', '/men/sale'],
      ] as const) {
        await expect(nav.getByRole('link', { name, exact: true })).toHaveAttribute('href', href)
      }
    }

    await page.getByRole('link', { name: 'Stitchford, home' }).first().click()
    await expect(page).toHaveURL(/\/$/)
    await expectProfessionalCopy(page)
  })

  test('marks the current section with aria-current', async ({ page }) => {
    test.skip(isPhone(page), 'The navigation row is shown from 1080 px')
    await page.goto('/men/oxford-shirts')
    const nav = page.getByRole('navigation', { name: 'Shop', exact: true })
    await expect(nav.getByRole('link', { name: 'Oxford shirts', exact: true })).toHaveAttribute('aria-current', 'page')
    await expect(nav.getByRole('link', { name: 'Linen shirts', exact: true })).not.toHaveAttribute('aria-current', 'page')
  })

  test('opens a category panel from its chevron, and Esc closes it', async ({ page }) => {
    test.skip(isPhone(page), 'The navigation row is shown from 1080 px')
    await page.goto('/', { waitUntil: 'networkidle' })
    const chevron = page.getByRole('button', { name: 'Oxford shirts menu' })
    await expect(chevron).toHaveAttribute('aria-expanded', 'false')
    await chevron.focus()
    await page.keyboard.press('Enter')
    await expect(chevron).toHaveAttribute('aria-expanded', 'true')
    const panel = page.locator(`#${await chevron.getAttribute('aria-controls')}`)
    await expect(panel.getByRole('heading', { name: 'Shop by fabric' })).toBeVisible()
    await expect(panel.getByRole('link', { name: /Linen shirts/ })).toBeVisible()
    await expect(panel.getByRole('link', { name: 'Oxford cotton' })).toHaveAttribute('href', '/fabrics/oxford-cotton')
    await expect(panel.getByRole('link', { name: 'Shop the Oxford Shirt' })).toBeVisible()
    // The feature's words start 24 px from its photograph, as on the MegaMenu board.
    const photo = (await panel.locator('img').boundingBox())!
    const featureName = (await panel.getByText('The Oxford Shirt', { exact: true }).boundingBox())!
    expect(Math.round(featureName.x - (photo.x + photo.width))).toBe(24)
    await page.keyboard.press('Escape')
    await expect(chevron).toHaveAttribute('aria-expanded', 'false')
    await expect(chevron).toBeFocused()
    await expect(panel).toBeHidden()
  })

  test('opens a panel when the pointer rests on a category, and closes it when the pointer leaves', async ({ page }) => {
    test.skip(isPhone(page), 'The navigation row is shown from 1080 px')
    await page.goto('/', { waitUntil: 'networkidle' })
    const nav = page.getByRole('navigation', { name: 'Shop', exact: true })
    const chevron = nav.getByRole('button', { name: 'Linen shirts menu' })
    await expect(chevron).toHaveAttribute('aria-expanded', 'false')
    await nav.getByRole('link', { name: 'Linen shirts', exact: true }).hover()
    await expect(chevron).toHaveAttribute('aria-expanded', 'true')
    const panel = page.locator(`#${await chevron.getAttribute('aria-controls')}`)
    await panel.getByRole('group', { name: 'Shop by fabric' }).getByRole('link').first().hover()
    await expect(chevron).toHaveAttribute('aria-expanded', 'true')
    await page.mouse.move(700, 880)
    await expect(chevron).toHaveAttribute('aria-expanded', 'false')
    await expect(panel).toBeHidden()
  })

  test('the header has no accessibility violations', async ({ page }) => {
    await page.goto('/')
    await axe(page)
  })
})

test.describe('search', () => {
  test('finds the Oxford Shirt, and Esc closes the dialog and returns focus', async ({ page }) => {
    await page.goto('/', { waitUntil: 'networkidle' })
    const opener = page.getByRole('button', { name: 'Search' }).first()
    await opener.click()
    const dialog = page.getByRole('dialog', { name: 'Search' })
    await expect(dialog).toBeVisible()
    const field = dialog.getByRole('searchbox', { name: 'Search' })
    await expect(field).toBeFocused()
    await expect(dialog.getByRole('heading', { name: 'Popular searches' })).toBeVisible()

    await field.fill('oxford shirt')
    await expect(dialog.getByRole('link', { name: /The Oxford Shirt/ }).first()).toBeVisible()
    if (!isPhone(page)) {
      // The heart's 44 px plate sits 6 px in from the photograph's corner, as on every product card.
      const card = dialog.locator('article').first()
      const [photo, heart] = await Promise.all([card.locator('img').boundingBox(), card.getByRole('button', { name: /wishlist/ }).boundingBox()])
      expect(Math.round(heart!.y - photo!.y)).toBe(6)
      expect(Math.round(photo!.x + photo!.width - (heart!.x + heart!.width))).toBe(6)
    }
    await expect(dialog.getByRole('link', { name: /^See all/ })).toHaveAttribute('href', '/search?q=oxford%20shirt')
    await expectProfessionalCopy(page)
    await axe(page)

    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(opener).toBeFocused()
  })

  test('the page behind stays in its place as a window opens, where the scroll bar takes room of its own', async ({ page, playwright, baseURL }) => {
    test.skip(isPhone(page), 'A phone draws its scroll bar over the page')
    // Browser tests run without scroll bars otherwise.
    const browser = await playwright.chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] })
    try {
      const shop = await (await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })).newPage()
      await shop.goto('/products/the-oxford-shirt')
      const title = shop.getByRole('main').getByRole('heading', { level: 1 })
      const place = () => title.evaluate((heading) => ({ left: heading.getBoundingClientRect().left, width: document.documentElement.clientWidth }))
      const before = await place()
      expect(before.width, 'the scroll bar takes room').toBeLessThan(1440)
      const windows = [
        shop.getByRole('banner').getByRole('button', { name: 'Search' }),
        shop.getByRole('main').getByRole('button', { name: /^Enlarge/ }).first(),
        shop.getByRole('main').getByRole('button', { name: 'Size guide' }).first(),
      ]
      for (const opener of windows) {
        await interactive(opener)
        // Where it stands in the very moment the page is held, and once it has been drawn.
        const atOnce = title.evaluate((heading) => new Promise<number>((resolve) => {
          const held = new MutationObserver(() => {
            if (document.documentElement.style.overflow !== 'hidden') return
            held.disconnect()
            resolve(heading.getBoundingClientRect().left)
          })
          held.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] })
        }))
        await opener.click()
        await expect(shop.locator('dialog[open]')).toBeVisible()
        expect(await atOnce).toBe(before.left)
        expect(await place()).toEqual({ left: before.left, width: 1440 })
        await shop.keyboard.press('Escape')
        await expect(shop.locator('dialog[open]')).toHaveCount(0)
        expect(await place()).toEqual(before)
      }
    } finally {
      await browser.close()
    }
  })

  test('a result on the page already open closes the dialog, and shows the colour searched for', async ({ page }) => {
    const dialog = page.getByRole('dialog', { name: 'Search' })
    const searchFor = async (words: string) => {
      await page.getByRole('button', { name: 'Search' }).first().click()
      await dialog.getByRole('searchbox', { name: 'Search' }).fill(words)
      await expect(dialog.getByRole('link', { name: /^See all/ })).toHaveAttribute('href', `/search?q=${encodeURIComponent(words)}`)
    }
    await page.goto('/search?q=denim', { waitUntil: 'networkidle' })
    await searchFor('linen')
    await dialog.getByRole('link', { name: /^See all/ }).click()
    await expect(page).toHaveURL(/\/search\?q=linen$/)
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('article').filter({ hasText: 'The Linen Shirt' })).toBeVisible()

    // The Oxford Shirt in pink, then in sky, from its own page.
    await searchFor('pink oxford shirt')
    const found = dialog.getByRole('link', { name: /^The Oxford Shirt/ })
    const picture = dialog.getByRole('listitem').filter({ has: page.getByRole('link', { name: /^The Oxford Shirt/ }) }).locator('img')
    await expect(picture).toHaveAttribute('src', /pink/)
    await found.click()
    await expect(page).toHaveURL(/\/products\/the-oxford-shirt\?colour=pink$/)
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('group', { name: 'Colour: Pink' })).toBeVisible()
    await searchFor('sky oxford shirt')
    await expect(picture).toHaveAttribute('src', /sky/)
    await found.click()
    await expect(page).toHaveURL(/\/products\/the-oxford-shirt\?colour=sky$/)
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('group', { name: 'Colour: Sky' })).toBeVisible()
  })

  test('says so when nothing matches', async ({ page }) => {
    await page.goto('/', { waitUntil: 'networkidle' })
    const open = page.getByRole('banner').getByRole('button', { name: /^Search/ }).first()
    await interactive(open)
    await open.click()
    const dialog = page.getByRole('dialog', { name: 'Search' })
    await expect(dialog).toBeVisible()
    await dialog.getByRole('searchbox', { name: 'Search' }).fill('parka')
    const noResults = dialog.getByRole('heading', { name: 'No results for “parka”' })
    await expect(noResults).toBeVisible()
    const hint = dialog.getByText('Please check the spelling or try a more general term, such as a colour or a fabric.')
    await expect(hint).toBeVisible()
    // Spaced as on the Search board: 20 px to the hint, then 32 px to the popular searches.
    const [headingBox, hintBox, popularBox] = await Promise.all(
      [noResults, hint, dialog.getByRole('heading', { name: 'Popular searches' })].map(async (l) => (await l.boundingBox())!),
    )
    expect(Math.round(hintBox!.y - (headingBox!.y + headingBox!.height))).toBe(20)
    expect(Math.round(popularBox!.y - (hintBox!.y + hintBox!.height))).toBe(32)
    await dialog.getByRole('button', { name: 'Pinstripe' }).click()
    await expect(dialog.getByRole('searchbox', { name: 'Search' })).toHaveValue('pinstripe')
    await expect(dialog.getByRole('link', { name: /The Pinstripe Shirt/ }).first()).toBeVisible()
    await dialog.getByRole('button', { name: /Close/ }).click()
    await expect(dialog).toBeHidden()
  })
})

test.describe('phone menu', () => {
  test('opens from the left, lists the shirt types, and closes', async ({ page }) => {
    test.skip(!isPhone(page), 'The menu replaces the navigation row below 1080 px')
    await page.goto('/', { waitUntil: 'networkidle' })
    const menuButton = page.getByRole('button', { name: 'Menu' })
    await menuButton.click()
    const menu = page.getByRole('dialog', { name: 'Menu' })
    await expect(menu).toBeVisible()
    const sections = menu.getByRole('navigation', { name: 'Shop', exact: true })
    await expect(sections.getByRole('link', { name: /^Oxford shirts/ })).toHaveAttribute('href', '/men/oxford-shirts')
    await expect(sections.getByRole('link', { name: /^Denim shirts/ })).toHaveAttribute('href', '/men/denim-shirts')
    await expect(menu.getByRole('group', { name: 'Shop for' })).toHaveCount(0)
    // On phones the footer's columns are closed accordions, so read the link from the markup.
    const footerTrack = await page.getByRole('contentinfo').locator('a', { hasText: 'Track an order' }).first().getAttribute('href')
    await expect(menu.getByRole('link', { name: 'Track an order' })).toHaveAttribute('href', footerTrack!)
    await expectProfessionalCopy(page)
    await axe(page)

    await menu.getByRole('button', { name: /Close/ }).click()
    await expect(menu).toBeHidden()
    await expect(menuButton).toBeFocused()

    // A link to the page already shown closes the menu too.
    await menuButton.click()
    await expect(menu).toBeVisible()
    await menu.getByRole('link', { name: 'Stitchford, home' }).click()
    await expect(menu).toBeHidden()
    await expect(page).toHaveURL(/\/$/)
  })

  test('left open as a tablet is turned, it goes away and the page answers', async ({ page }) => {
    test.skip(isPhone(page), 'A tablet is checked from the desktop project')
    await page.setViewportSize({ width: 820, height: 1180 })
    await page.goto('/men/oxford-shirts')
    const menuButton = page.getByRole('button', { name: 'Menu' })
    await interactive(menuButton)
    await menuButton.click()
    const menu = page.getByRole('dialog', { name: 'Menu' })
    await expect(menu).toBeVisible()

    // The wide header has no Menu: a dialog nobody can see must not hold the page behind it.
    await page.setViewportSize({ width: 1180, height: 820 })
    await expect(page.locator('dialog[open]')).toHaveCount(0)
    await page.mouse.move(590, 500)
    await page.mouse.wheel(0, 600)
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(300)
    await page.setViewportSize({ width: 820, height: 1180 })
    await expect(menuButton).toBeVisible()
    await expect(menu).toBeHidden()
    await page.setViewportSize({ width: 1180, height: 820 })
    await page.getByRole('contentinfo').getByRole('link', { name: 'Track an order' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Track an order' })).toBeVisible()
  })
})

test.describe('bag', () => {
  test('an empty bag page offers new arrivals and the wishlist', async ({ page }) => {
    await page.goto('/bag')
    await expect(page.getByRole('heading', { level: 1, name: 'Your bag' })).toBeVisible()
    await expect(page.getByRole('main').getByText('Your bag is empty')).toBeVisible()
    await expect(page.getByRole('main').getByRole('link', { name: 'Shop new arrivals' })).toHaveAttribute('href', '/men/new-in')
    await expect(page.getByRole('main').getByRole('link', { name: 'View your wishlist' })).toBeVisible()
    await expectProfessionalCopy(page)
    await axe(page)
  })

  test('the drawer edits the bag and confirms each change inside itself', async ({ page }) => {
    test.skip(isPhone(page), 'On phones Bag (n) opens the full-page bag')
    await sessionWithBag(page)
    await page.goto('/', { waitUntil: 'networkidle' })
    await page.getByRole('link', { name: 'Bag, 2 items' }).click()
    const drawer = page.getByRole('dialog', { name: 'Your bag' })
    await expect(drawer).toBeVisible()
    // Two shirts cost ₹1,799 with the offer, and 5% GST is inside what is paid: ₹85.67.
    await expect(drawer.getByText('Includes GST of ₹86')).toBeVisible()
    await expect(drawer.getByRole('link', { name: 'Go to checkout' })).toHaveAttribute('href', '/checkout')
    await expect(drawer.getByRole('link', { name: 'Pay with UPI' })).toBeVisible()

    await drawer.getByRole('button', { name: 'Increase quantity of the Linen Shirt' }).click()
    await expect(drawer.getByText('Quantity of the Linen Shirt in Sand: 2')).toBeAttached()
    await expect(drawer.getByText('₹2,398')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Bag, 3 items' })).toBeAttached()

    await drawer.getByRole('button', { name: 'Remove the Oxford Shirt' }).click()
    await expect(drawer.getByText('The Oxford Shirt in Sky has been removed from your bag.')).toBeVisible()
    await drawer.getByRole('button', { name: /^Undo/ }).click()
    await expect(drawer.getByText('The Oxford Shirt in Sky has been added back to your bag.')).toBeVisible()
    await expect(drawer.getByRole('link', { name: /The Oxford Shirt/ })).toBeVisible()
    await expectProfessionalCopy(page)
    await axe(page)

    await page.keyboard.press('Escape')
    await expect(drawer).toBeHidden()
  })

  test('the full-page bag lists the items with the order summary', async ({ page }) => {
    await sessionWithBag(page)
    if (isPhone(page)) {
      // On phones Bag (n) in the header opens this page rather than the drawer.
      await page.goto('/', { waitUntil: 'networkidle' })
      await page.getByRole('banner').getByRole('link', { name: 'Bag, 2 items' }).click()
      await expect(page).toHaveURL(/\/bag$/)
      await expect(page.getByRole('dialog', { name: 'Your bag' })).toBeHidden()
    } else {
      await page.goto('/bag', { waitUntil: 'networkidle' })
    }
    await expect(page.getByRole('heading', { level: 1, name: 'Your bag (2)' })).toBeVisible()
    const items = page.getByRole('list', { name: 'Items in your bag' })
    await expect(items.getByRole('listitem')).toHaveCount(2)
    await expect(page.getByRole('heading', { name: 'Order summary' })).toBeVisible()
    await expect(page.getByText('₹2,198').first()).toBeVisible()

    await items.getByRole('button', { name: 'Move to wishlist: the Oxford Shirt' }).click()
    await expect(page.getByText('The Oxford Shirt in Sky has been moved to your wishlist.')).toBeVisible()
    await expect(items.getByRole('listitem')).toHaveCount(1)
    await expect(page.getByRole('heading', { level: 1, name: 'Your bag (1)' })).toBeVisible()
    await expectProfessionalCopy(page)
  })

  test('an item moved from the bag page’s wishlist to the bag and back is listed there again', async ({ page }) => {
    await sessionWithBag(page)
    await page.goto('/bag', { waitUntil: 'networkidle' })
    const items = page.getByRole('list', { name: 'Items in your bag' })
    const wishlist = page.getByRole('list', { name: 'Items in your wishlist' })
    for (let time = 1; time <= 2; time++) {
      await items.getByRole('button', { name: 'Move to wishlist: the Oxford Shirt' }).click()
      await expect(page.getByRole('heading', { name: 'Your wishlist (1)' })).toBeVisible()
      await expect(items.getByRole('listitem')).toHaveCount(1)
      await wishlist.getByRole('button', { name: 'Move to bag: the Oxford Shirt in Sky' }).click()
      await expect(page.getByText('The Oxford Shirt in Sky has been moved to your bag.')).toBeVisible()
      await expect(wishlist).toHaveCount(0)
      await expect(items.getByRole('listitem')).toHaveCount(2)
    }
  })

  test('delivery is dated for one PIN code everywhere: the one checked last, else the saved address’s', async ({ page }) => {
    const mobile = `+9197${String(Date.now()).slice(-8)}`
    const [customer] = await db<{ id: string }[]>`insert into users (name, mobile) values ('Meera Iyer', ${mobile}) returning id`
    await db`insert into addresses (user_id, full_name, mobile, pin, line1, line2, city, state_code, is_default)
      values (${customer!.id}, 'Meera Iyer', ${mobile}, '400050', '14 Hill Road', 'Bandra West', 'Mumbai', '27', true)`
    await sessionWithBag(page, customer!.id)
    const check = page.getByRole('region', { name: 'Delivery and returns' })
    /** The bag gives the date of the product page open. */
    const bagAgrees = async () => {
      const promise = (await check.getByText(/^Arrives .*\.$/).first().textContent())!
      await page.goto('/bag')
      await expect(page.getByRole('main').getByText(promise.replace(/^A(.*)\.$/, 'Delivery, a$1'), { exact: true })).toBeVisible()
    }
    await page.goto('/products/the-oxford-shirt')
    await expect(check.getByText('Delivering to 400050, Mumbai', { exact: true })).toBeVisible()
    await bagAgrees()

    await page.goto('/products/the-oxford-shirt')
    await check.getByRole('button', { name: 'Change the PIN code' }).click()
    await check.getByLabel('PIN code').fill('781001')
    await check.getByRole('button', { name: 'Check' }).click()
    await expect(check.getByText('Delivering to 781001, Guwahati', { exact: true })).toBeVisible()
    await page.goto('/products/the-poplin-shirt')
    await expect(check.getByText('Delivering to 781001, Guwahati', { exact: true })).toBeVisible()
    await bagAgrees()
  })

  test('no press on a row is lost on a slow connection, and the quantity asked for shows at once', async ({ page }) => {
    await sessionWithBag(page)
    await page.goto('/bag', { waitUntil: 'networkidle' })
    let sent = 0
    await page.route('**/bag', async (route) => {
      if (route.request().method() === 'POST') {
        sent += 1
        await new Promise((done) => setTimeout(done, 1500))
      }
      await route.fallback()
    })
    const more = page.getByRole('button', { name: 'Increase quantity of the Linen Shirt' })
    const quantity = (n: number) => page.getByText(`Quantity of the Linen Shirt in Sand: ${n}`, { exact: true })
    const heading = page.getByRole('heading', { level: 1 }).filter({ visible: true })
    await interactive(more)
    for (const n of [2, 3]) {
      await more.click()
      await expect(quantity(n)).toBeAttached({ timeout: 700 })
    }
    await expect(heading).toHaveText('Your bag (4)')
    await expect(quantity(3)).toBeAttached()
    expect(sent).toBe(2)

    // Removed while one more is still on its way: Undo puts back what was in the bag.
    await more.click()
    await page.getByRole('button', { name: 'Remove the Linen Shirt' }).click()
    await expect(page.getByText('The Linen Shirt in Sand has been removed from your bag.')).toBeVisible()
    await expect(heading).toHaveText('Your bag (1)')
    await page.getByRole('button', { name: /^Undo/ }).click()
    await expect(quantity(4)).toBeAttached()
  })

  test('a size bought by others while the bag is open is shown as sold out, without a reload', async ({ page }) => {
    await sessionWithBag(page)
    await page.goto('/bag', { waitUntil: 'networkidle' })
    const [sky] = await db<{ id: number; stock: number }[]>`
      select v.id, v.stock from variants v join products p on p.id = v.product_id join product_colours c on c.id = v.colour_id
      where p.slug = 'the-oxford-shirt' and c.name = 'Sky' and v.size = 'S'`
    await db`update variants set stock = 0 where id = ${sky!.id}`
    try {
      const more = page.getByRole('button', { name: 'Increase quantity of the Oxford Shirt in Sky' })
      const checkout = page.getByRole('main').getByRole('link', { name: 'Go to checkout' })
      await expect(checkout).toBeVisible()
      await more.click()
      await expect(page.getByRole('main').getByRole('alert')).toHaveText('Size S is sold out. Please remove this item to continue.')
      await expect(more).toHaveAttribute('aria-disabled', 'true')
      // The way to checkout gives way to what must change first, there as here.
      const sentence = 'The Oxford Shirt in Sky, size S (38), is now sold out. Please remove it from your bag.'
      await expect(page.getByRole('main').getByText(sentence)).toBeVisible()
      await expect(checkout).toHaveCount(0)
      await page.goto('/checkout')
      await expect(page.getByText(sentence)).toBeVisible()
      await page.getByRole('main').getByRole('link', { name: 'Back to bag' }).click()
      await page.getByRole('button', { name: 'Remove the Oxford Shirt in Sky' }).click()
      await expect(checkout).toBeVisible()
    } finally {
      await db`update variants set stock = ${sky!.stock} where id = ${sky!.id}`
    }
  })
})

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false })

  test('the search control and Bag (n) still lead somewhere', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('banner').getByRole('button', { name: 'Search' }).click()
    await expect(page).toHaveURL(/\/search\??$/)

    await page.goto('/')
    await page.getByRole('banner').getByRole('link', { name: /^Bag/ }).click()
    await expect(page).toHaveURL(/\/bag$/)
  })

  test('the full-page bag lists the items; the newsletter waits for JavaScript rather than sending the address in the URL', async ({ page }) => {
    await sessionWithBag(page)
    await page.goto('/')
    // The count streams in after the page's static shell, so without JavaScript it reads "Bag".
    await page.getByRole('banner').getByRole('link', { name: /^Bag/ }).click()
    await expect(page).toHaveURL(/\/bag$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Your bag (2)' })).toBeVisible()
    await expect(page.getByRole('list', { name: 'Items in your bag' }).getByRole('listitem')).toHaveCount(2)
    await expect(page.getByText('₹2,198').first()).toBeVisible()
    await expect(page.getByRole('link', { name: 'Go to checkout' })).toHaveAttribute('href', '/checkout')

    await expect(page.getByRole('contentinfo').getByRole('button', { name: 'Subscribe' })).toBeDisabled()
  })
})

test.describe('footer', () => {
  test('the newsletter sign-up announces errors and success', async ({ page }) => {
    await page.goto('/', { waitUntil: 'networkidle' })
    const footer = page.getByRole('contentinfo')
    const field = footer.getByRole('textbox', { name: 'Email address' })
    await field.fill('not-an-email')
    await footer.getByRole('button', { name: 'Subscribe' }).click()
    await expect(footer.getByRole('alert')).toHaveText('Enter an email address, for example name@example.in.')
    await expect(field).toHaveAttribute('aria-invalid', 'true')

    await field.fill(`shell-${Date.now()}@example.in`)
    await footer.getByRole('button', { name: 'Subscribe' }).click()
    const thanks = 'Thank you for subscribing. We will email you about new arrivals, collections and offers. If you have unsubscribed before, please subscribe again in your account.'
    await expect(footer.getByRole('status')).toHaveText(thanks)
    await expect(footer.getByRole('status').getByRole('link', { name: 'your account' })).toHaveAttribute('href', '/account/details')
    await expect(field).toHaveValue('')
    await expect(footer.getByText('GSTIN 27ABCDE1234F1Z5', { exact: false })).toBeVisible()
    await expect(footer.getByRole('link', { name: 'grievance@stitchford.com' })).toHaveAttribute('href', 'mailto:grievance@stitchford.com')
  })
})

test.describe('page not found', () => {
  test('shows the shop header and footer once around the 404 body', async ({ page }) => {
    // An address that matches no route at all: a real 404 status.
    const deep = await page.goto('/men/oxford-shirts/old/lookbook')
    expect(deep?.status()).toBe(404)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found')
    await expect(page.getByRole('banner')).toHaveCount(1)
    await expect(page.getByRole('contentinfo')).toHaveCount(1)
    await expect(page.getByRole('main')).toHaveCount(1)
    await expect(page.getByRole('link', { name: 'Skip to content' })).toBeAttached()
    await expectProfessionalCopy(page)

    // One page serves every unknown address, with the shop's own navigation.
    if (!isPhone(page)) {
      await page.goto('/men/old-lookbook')
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found')
      await expect(page.getByRole('navigation', { name: 'Shop', exact: true })).toBeVisible()
      await expect(page.getByRole('group', { name: 'Shop for' })).toHaveCount(0)
    }

    // An unknown first segment answers with the same page.
    expect((await page.goto('/the-old-autumn-lookbook'))?.status()).toBe(404)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found')
    await expect(page.locator('meta[name="robots"][content*="noindex"]').first()).toBeAttached()
    await expect(page.getByRole('banner')).toHaveCount(1)
    await expect(page.getByRole('main')).toHaveCount(1)
  })

  test('answers a made-up address under any part of the shop at the door, a missing picture too', async ({ request }) => {
    // Taken for a collection, each would be answered 200 at first, and have a page of its own kept (src/lib/site/shop-paths.ts).
    // New addresses each run: none has been served before.
    const word = Date.now().toString(36)
    for (const path of ['/bag', '/search', '/track', '/checkout', '/sign-in', '/robots.txt', '/images', '/textures', '/api', '/account', '']) {
      const answer = await request.get(`${path}/${word}`, { maxRedirects: 0 })
      expect(answer.status(), path).toBe(404)
      expect(await answer.text(), path).toContain('Page not found')
    }
    for (const path of ['/order', '/pay', '/unsubscribe', '/images', `/images/a/${word}.png`]) expect((await request.get(path)).status(), path).toBe(404)
    for (const path of ['/images/brand/share.png', '/robots.txt', '/sitemap.xml', '/favicon.ico', '/api/health']) expect((await request.get(path)).status(), path).toBe(200)
  })
})
