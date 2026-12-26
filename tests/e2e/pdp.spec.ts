import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from './base'
import { expectProfessionalCopy, setStock, stockOf } from './helpers'

/*
 * The product page (Product and MProduct boards) and the wishlist (Wishlist board), at 1440 px
 * (desktop project) and 390 px (phone project): Add to bag with and without a size, the bag
 * drawer, colours, sold-out sizes and Notify me, the size guide, the delivery check, the phone's
 * sticky bar, the rails, structured data, a real 404 for an unknown product, and the wishlist.
 */

const OXFORD = '/products/the-oxford-shirt'

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768

async function axe(page: Page) {
  // A title streams in just after a client-side navigation: check the page once it has settled.
  await expect(page).not.toHaveTitle('')
  // @axe-core/playwright types its Page against an older Playwright; the object is the same.
  const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).analyze()
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
}

async function openOxford(page: Page) {
  await page.goto(OXFORD, { waitUntil: 'networkidle' })
  await expect(page.getByRole('heading', { level: 1, name: /^The Oxford Shirt/ })).toBeVisible()
}

/** The buy box's own Add to bag (the phone's bar repeats it while it is out of view). */
const mainAdd = (page: Page) => page.getByRole('main').getByRole('button', { name: 'Add to bag', exact: true }).first()
const sizes = (page: Page) => page.getByRole('group', { name: /^Size(: \S+)?$/ })

/**
 * Presses the buy box's "Add to wishlist" and waits for the server to confirm it (the toast is
 * announced once the save is stored). The heart fills at once, before the save is stored, so
 * leaving the page on that alone can abandon the save.
 */
async function saveToWishlist(page: Page, name: string) {
  await page.getByRole('main').getByRole('button', { name: 'Add to wishlist' }).click()
  await expect(page.getByRole('main').getByRole('button', { name: 'In your wishlist' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('status').filter({ hasText: `Added to your wishlist. ${name}` })).toHaveCount(1)
}

/** The sizes these tests read and buy, as a new shop has them, whatever was sold or stocked before. */
test.beforeAll(async () => {
  for (const [colour, size, stock] of [['White', 'S', 6], ['White', 'M', 14], ['White', '3XL', 0], ['Sky', 'S', 5], ['Sky', 'M', 12], ['Sky', 'L', 2], ['Sky', '3XL', 3], ['Pink', 'M', 9]] as const)
    await setStock('the-oxford-shirt', colour, size, stock)
  await setStock('the-everyday-oxford-04', 'Grey', 'M', 2)
})

test.describe('product page', () => {
  test('reads as the Product board, with structured data and an accessibility check', async ({ page }) => {
    await openOxford(page)
    await expect(page).toHaveTitle('The Oxford Shirt in Oxford cotton | Stitchford')
    const main = page.getByRole('main')
    await expect(main.getByText('Made in India').first()).toBeVisible()
    await expect(page.getByRole('heading', { level: 1 }).getByText('in Oxford cotton', { exact: true })).toBeVisible()
    await expect(main.getByText('₹999').first()).toBeVisible()
    await expect(main.getByText('Inclusive of all taxes', { exact: true })).toBeVisible()
    // EMI is not offered (STITCHFORD.md §5): no monthly figure under the price.
    await expect(main.getByText(/EMI|a month on select credit cards/)).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'White', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(sizes(page).getByRole('button', { name: '3XL Sold out' })).toBeVisible()
    await expect(main.getByText('Sizes S (38) to 3XL (48) fit a chest of 36½ to 48 in.')).toBeVisible()

    // The drawing is announced as a drawing, and the measurements beside it use its letters.
    await expect(page.getByRole('button', { name: /^Enlarge the technical drawing/ })).toBeAttached()
    await expect(page.getByRole('button', { name: /^Enlarge image 1 of 4: The Oxford Shirt in white, laid flat, seen from the front$/ })).toBeAttached()

    // The accordions: description open; the care label and the legal details. No model: the shirts are laid flat.
    await expect(main.getByText('Patch pocket on the left chest')).toBeVisible()
    await expect(main.getByText(/The model is/)).toHaveCount(0)
    await main.getByText('Product details', { exact: true }).click()
    await expect(main.getByText('Manufactured and marketed by')).toBeVisible()
    await expect(main.getByText('Stitchford Clothing Private Limited, 14 Rampart Row, Kala Ghoda, Mumbai, Maharashtra 400001')).toBeVisible()
    await expect(main.getByText('Month and year of manufacture')).toBeVisible()
    await expect(main.getByText('October 2026')).toBeVisible()
    await expect(main.getByText('₹999 inclusive of all taxes')).toBeVisible()
    // What the goods are, the sizes sold and how to reach customer care (Legal Metrology).
    await expect(main.getByText('Men’s shirt', { exact: true })).toBeVisible()
    await expect(main.getByText('S (38), M (40), L (42), XL (44), XXL (46) and 3XL (48). The number in brackets is the chest size in inches.')).toBeVisible()
    await expect(main.getByRole('link', { name: 'care@stitchford.com' })).toHaveAttribute('href', 'mailto:care@stitchford.com')

    // Rails: no Complete the look for a starting shirt; the rest of the category with its real count.
    await expect(page.getByRole('list', { name: 'Complete the look' })).toHaveCount(0)
    await expect(page.getByRole('list', { name: 'You may also like' }).getByRole('listitem')).toHaveCount(4)
    await expect(page.getByRole('link', { name: 'All Oxford shirts (16)', exact: true })).toHaveAttribute('href', '/men/oxford-shirts')

    // Structured data: the product with live availability and the rating of its one sample review, and the breadcrumb.
    const ld = (await page.locator('script[type="application/ld+json"]').allTextContents()).map((text) => JSON.parse(text))
    const product = ld.find((d) => d['@type'] === 'Product')
    expect(product.name).toBe('The Oxford Shirt')
    expect(product.offers.price).toBe('999.00')
    expect(product.offers.availability).toBe('https://schema.org/InStock')
    expect(product.aggregateRating).toMatchObject({ ratingValue: '5.0', reviewCount: 1 })
    const crumbs = ld.find((d) => d['@type'] === 'BreadcrumbList')
    expect(crumbs.itemListElement.map((i: { name: string }) => i.name)).toEqual(['Home', 'Oxford shirts', 'The Oxford Shirt'])
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /\/_next\/image\?url=%2Fimages%2Fproducts%2Fthe-oxford-shirt%2Fwhite-front\.jpg&w=1280&q=75$/)

    await expectProfessionalCopy(page)
    await axe(page)
  })

  test('an unknown product is a real 404 from the first request', async ({ page, request }) => {
    const first = await request.get('/products/the-velvet-shirt')
    expect(first.status()).toBe(404)
    const response = await page.goto('/products/the-velvet-shirt-in-silk')
    expect(response?.status()).toBe(404)
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible()
  })

  test('Add to bag asks for a size, then adds the Oxford Shirt and opens the bag', async ({ page }) => {
    await openOxford(page)
    await expect(page.getByRole('link', { name: 'Bag, empty' }).first()).toBeAttached()

    await mainAdd(page).click()
    await expect(page.getByRole('main').getByRole('alert')).toHaveText('Please choose a size.')
    await expect(sizes(page).getByRole('button', { name: 'S', exact: true })).toBeFocused()

    await page.getByRole('button', { name: 'Sky', exact: true }).click()
    await sizes(page).getByRole('button', { name: 'M', exact: true }).click()
    await expect(page.getByRole('group', { name: 'Size: M' })).toBeVisible()
    await expect(page.getByText('M (40) fits a chest of 38½ to 40 in (98 to 102 cm).')).toBeVisible()
    await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0)
    await mainAdd(page).click()

    const drawer = page.getByRole('dialog', { name: 'Added to your bag' })
    await expect(drawer).toBeVisible()
    await expect(drawer.getByRole('link', { name: /The Oxford Shirt/ })).toBeVisible()
    await expect(drawer.getByText('Sky, size M (40)')).toBeVisible()
    await expect(drawer.getByText('Includes GST of ₹48')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Bag, 1 item' }).first()).toBeAttached()

    await drawer.getByRole('button', { name: 'Increase quantity of the Oxford Shirt' }).click()
    // Once its contents change, the drawer is simply the bag.
    const bag = page.getByRole('dialog', { name: /^(Added to your bag|Your bag)/ })
    await expect(bag.getByText('Quantity of the Oxford Shirt in Sky: 2')).toBeAttached()
    await expect(bag.getByText('₹1,998').first()).toBeVisible()
    await expect(page.getByRole('link', { name: 'Bag, 2 items' }).first()).toBeAttached()
    await expectProfessionalCopy(page)
    await axe(page)

    await bag.getByRole('button', { name: 'Move to wishlist: the Oxford Shirt' }).click()
    await expect(bag.getByText('The Oxford Shirt in Sky has been moved to your wishlist.')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(bag).toBeHidden()
    await expect(page.getByRole('main').getByRole('button', { name: 'In your wishlist' })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('link', { name: 'Bag, empty' }).first()).toBeAttached()
  })

  test('each colour shows its own photographs and sizes', async ({ page }) => {
    await openOxford(page)
    const gallery = page.getByRole('region', { name: 'Images of the Oxford Shirt' })
    const first = gallery.getByRole('img').first()
    await expect(page.getByText('Colour: White')).toBeVisible()
    await expect(first).toHaveAttribute('alt', 'The Oxford Shirt in white, laid flat, seen from the front')
    // The flat-lays are generated, and the first frame's caption says so after what it shows (STITCHFORD.md §2.7).
    await expect(gallery.locator('figcaption').first()).toHaveText('Front view. Image for illustration purposes only.')

    await page.getByRole('button', { name: 'Sky', exact: true }).click()
    await expect(page.getByText('Colour: Sky')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Sky', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(first).toHaveAttribute('alt', 'The Oxford Shirt in sky, laid flat, seen from the front')
    await expect(gallery.locator('figcaption').first()).toHaveText('Front view. Image for illustration purposes only.')
    await expect(sizes(page).getByRole('button', { name: 'L Only 2 left' })).toBeVisible()
    await expect(sizes(page).getByRole('button', { name: '3XL', exact: true })).toBeVisible()
    // Every colour of a starting shirt is photographed in itself.
    await expect(page.getByText(/^Shown in/)).toHaveCount(0)

    await page.getByRole('button', { name: 'White', exact: true }).click()
    await expect(sizes(page).getByRole('button', { name: '3XL Sold out' })).toBeVisible()
    await expect(first).toHaveAttribute('alt', 'The Oxford Shirt in white, laid flat, seen from the front')
  })

  test('a colour without photographs of its own says which colour is photographed', async ({ page }) => {
    await page.goto('/products/the-everyday-oxford-04', { waitUntil: 'networkidle' })
    await expect(page.getByText('Shown in White.')).toHaveCount(0)
    await page.getByRole('button', { name: 'Grey', exact: true }).click()
    await expect(page.getByText('Colour: Grey')).toBeVisible()
    // The gallery keeps the white shirt's photograph, and says so.
    await expect(page.getByText('Shown in White.')).toBeVisible()
    await expect(sizes(page).getByRole('button', { name: 'M Only 2 left' })).toBeVisible()
    await page.getByRole('button', { name: 'White', exact: true }).click()
    await expect(page.getByText('Shown in White.')).toHaveCount(0)
  })

  test('choosing a colour asks nothing of the server, and the page then stays where it is when the bag or the wishlist changes', async ({ page }) => {
    const place = () => page.evaluate(() => Math.round(window.scrollY))
    /** Notes where each frame painted shows the page, from now on. */
    const watch = () =>
      page.evaluate(() => {
        const seen: number[] = ((window as unknown as { seen: number[] }).seen = [])
        const note = () => {
          seen.push(Math.round(window.scrollY))
          if (seen.length < 90) requestAnimationFrame(note)
        }
        note()
      })
    const placesSeen = async () => {
      await page.waitForFunction(() => (window as unknown as { seen: number[] }).seen.length >= 90)
      return page.evaluate(() => [...new Set((window as unknown as { seen: number[] }).seen)])
    }
    await openOxford(page)
    await sizes(page).getByRole('button', { name: 'S', exact: true }).click()

    // Without a connection, a colour is chosen all the same.
    await page.context().setOffline(true)
    await page.getByRole('button', { name: 'Pink', exact: true }).click()
    await expect(page.getByText('Colour: Pink')).toBeVisible()
    await expect(page).toHaveURL(/\?colour=pink$/)
    await page.context().setOffline(false)

    // In the middle of the page, not at its top.
    await page.evaluate(() => window.scrollTo(0, 400))
    await mainAdd(page).scrollIntoViewIfNeeded()
    const reading = await place()
    expect(reading).toBeGreaterThan(200)
    await watch()
    await mainAdd(page).click()
    const drawer = page.getByRole('dialog', { name: 'Added to your bag' })
    await expect(drawer.getByText('Pink, size S (38)')).toBeVisible()
    expect(await placesSeen()).toEqual([reading])
    await page.keyboard.press('Escape')
    await expect(drawer).toBeHidden()

    // The heart, after another colour.
    await page.getByRole('button', { name: 'Sky', exact: true }).click()
    await expect(page).toHaveURL(/\?colour=sky$/)
    await page.getByRole('main').getByRole('button', { name: 'Add to wishlist' }).scrollIntoViewIfNeeded()
    const again = await place()
    await watch()
    await saveToWishlist(page, 'The Oxford Shirt in Sky')
    expect(await placesSeen()).toEqual([again])

    // A link to another of its colours is a move, and opens at the top.
    await mainAdd(page).click()
    await drawer.getByRole('link', { name: 'The Oxford Shirt' }).first().click()
    await expect(page).toHaveURL(/\?colour=pink$/)
    await expect(page.getByText('Colour: Pink')).toBeVisible()
    await expect.poll(place).toBe(0)
  })

  test('a sold-out size offers Notify me instead of adding to the bag', async ({ page }) => {
    expect(await stockOf('the-oxford-shirt', '3XL')).toBe(0)
    await openOxford(page)
    await sizes(page).getByRole('button', { name: '3XL Sold out' }).click()
    await expect(page.getByRole('group', { name: 'Size: 3XL' })).toBeVisible()
    const field = page.getByRole('textbox', { name: 'Email address or mobile number' })
    await expect(field).toBeVisible()
    await mainAdd(page).click()
    await expect(page.getByRole('main').getByRole('alert')).toHaveText('Sold out. Please choose another size.')

    await field.fill('ananya.rao@gmail.com')
    await page.getByRole('main').getByRole('button', { name: 'Notify me', exact: true }).click()
    await expect(page.getByText('Thank you. We will email you when size 3XL is back in stock.')).toBeVisible()
  })

  test('the size guide opens with the shirt chart in inches, recommends a size, chooses it and closes with Esc', async ({ page }) => {
    await openOxford(page)
    const opener = sizes(page).getByRole('button', { name: 'Size guide', exact: true })
    await opener.click()
    const guide = page.getByRole('dialog', { name: 'Size guide' })
    await expect(guide).toBeVisible()
    await expect(guide.getByText('The Oxford Shirt', { exact: true })).toBeVisible()
    await expect(guide.getByRole('button', { name: 'Close the size guide' })).toBeVisible()
    // Inches first, as shirts are sized in India; centimetres a press away.
    await expect(guide.getByRole('button', { name: 'in', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(guide.getByText(/the shirt is 2 to 3½ inches bigger around the chest/)).toBeVisible()
    const inches = guide.getByRole('table', { name: 'All measurements in inches' })
    for (const header of ['Indian size', 'Fits chest', 'A Chest', 'B Length', 'C Sleeve', 'D Shoulder']) await expect(inches.getByRole('columnheader', { name: header })).toBeVisible()
    await expect(inches.getByRole('row', { name: /^M / })).toContainText(/40\s*38½–40\s*21\s*29\s*25\s*17½/)
    await guide.getByRole('button', { name: 'cm', exact: true }).click()
    const centimetres = guide.getByRole('table', { name: 'All measurements in centimetres' })
    await expect(centimetres.getByRole('row', { name: /^S / })).toContainText(/38\s*93–97\s*51\s*72\s*62\s*43/)
    // "9 cm" stays on one line, by a space that does not break.
    await expect(guide.getByText(/the shirt is 5 to 9\scm bigger around the chest/)).toBeVisible()
    await expect(guide.getByRole('img', { name: 'Drawing of the shirt laid flat with a tape measure across the chest, marked A for chest, B for length, C for sleeve and D for shoulder' })).toBeVisible()
    await expect(guide.getByRole('status')).toContainText('We recommend size L.')

    if (!isPhone(page)) {
      // A button for each of the six sizes usually worn, sharing the row evenly and wide enough
      // to press (the board's 60 px for five sizes), with the fit beside them.
      const usual = guide.getByRole('group', { name: 'Your usual size' }).getByRole('button')
      await expect(usual).toHaveCount(6)
      const widths = await Promise.all((await usual.all()).map(async (button) => Math.round((await button.boundingBox())!.width)))
      expect(new Set(widths).size).toBe(1)
      expect(widths[0]).toBeGreaterThanOrEqual(48)
      const fit = await guide.getByRole('group', { name: 'Preferred fit' }).boundingBox()
      expect(fit!.y).toBeLessThan((await usual.first().boundingBox())!.y)
    }

    await guide.getByRole('group', { name: 'Your usual size' }).getByRole('button', { name: 'M 40' }).click()
    await expect(guide.getByRole('status')).toContainText('We recommend size M.')
    await guide.getByRole('button', { name: 'Choose size M' }).click()
    await expect(guide).toBeHidden()
    await expect(page.getByRole('group', { name: 'Size: M' })).toBeVisible()

    await opener.click()
    await expect(guide).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(guide).toBeHidden()
    await expect(opener).toBeFocused()
  })

  test('the delivery check gives a date for a PIN code and remembers it', async ({ page }) => {
    await openOxford(page)
    const delivery = page.getByRole('region', { name: 'Delivery and returns' })
    await delivery.getByLabel('PIN code').fill('400050')
    await delivery.getByRole('button', { name: 'Check' }).click()
    await expect(delivery.getByText('Delivering to 400050, Mumbai', { exact: true })).toBeVisible()
    await expect(delivery.getByText(/^Arrives [A-Z][a-z]+day \d{1,2} [A-Z][a-z]+\.$/)).toBeVisible()
    // The money rules (STITCHFORD.md §5): free delivery from ₹999, and 15 days to return.
    await expect(delivery.getByText('Free delivery on orders of ₹999 or more.', { exact: true })).toBeVisible()
    await expect(delivery.getByText('Free returns within 15 days, with doorstep pickup.')).toBeVisible()
    await expect(delivery.getByRole('link', { name: 'Chat with us on WhatsApp' })).toBeVisible()
    // No alterations promised, and no client advisor (STITCHFORD.md §8).
    await expect(delivery).not.toContainText(/alteration|advisor|complimentary/i)

    // Not 'networkidle': after a reload the header's prefetches can stay queued for about 30 s.
    await page.reload()
    await expect(page.getByRole('region', { name: 'Delivery and returns' }).getByText('Delivering to 400050, Mumbai', { exact: true })).toBeVisible()
  })

  test('the technical drawing lies on light paper in a dark look too, and in a dark high contrast theme', async ({ page }) => {
    await page.goto('/products/the-oxford-shirt')
    const drawing = page.getByRole('main').locator('figure img[src$="/flat.svg"]').filter({ visible: true }).first()
    await drawing.scrollIntoViewIfNeeded()
    const paper = () => drawing.evaluate((img) => getComputedStyle(img.parentElement!).backgroundColor)
    const light = await paper()
    expect(light).not.toBe('rgba(0, 0, 0, 0)')
    // A dark look chosen in the office: the page's paper is dark, and the drawing keeps the one it was drawn for.
    await page.evaluate((colour) => {
      document.documentElement.style.setProperty('--c-marker-paper', '#1c2123')
      document.documentElement.style.setProperty('--drawing-paper', colour)
    }, light)
    expect(await paper()).toBe(light)
    await page.evaluate(() => document.documentElement.removeAttribute('style'))
    await page.emulateMedia({ forcedColors: 'active', colorScheme: 'dark' })
    expect(await paper()).toBe(light)
  })

  test('on a tablet, the gallery sits beside the buy box with the breadcrumb above', async ({ page }) => {
    test.skip(isPhone(page), 'The tablet layout is checked from the desktop project')
    await page.setViewportSize({ width: 768, height: 1024 })
    await openOxford(page)
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Oxford shirts' })).toBeVisible()
    const gallery = await page.getByRole('region', { name: 'Images of the Oxford Shirt' }).boundingBox()
    const name = await page.getByRole('heading', { level: 1, name: /^The Oxford Shirt/ }).boundingBox()
    expect(gallery && name).toBeTruthy()
    // Side by side, and the name and price are on the first screen, with Add to bag beside the sizes or in the bar at its foot.
    expect(name!.x).toBeGreaterThan(gallery!.x + gallery!.width - 1)
    expect(name!.y).toBeLessThan(400)
    await expect(page.getByRole('main').getByRole('button', { name: 'Add to bag', exact: true }).filter({ visible: true }).last()).toBeInViewport()
    // One photograph at a time, with thumbnails; the drawing is named as a drawing.
    await expect(page.getByRole('group', { name: 'Images' }).getByRole('button', { name: 'Technical drawing' })).toBeVisible()
    await axe(page)

    // With a keyboard: the photograph that Tab reaches is the one on view, as is its number.
    const frames = page.getByRole('region', { name: 'Images of the Oxford Shirt' }).getByRole('button', { name: /^Enlarge/ })
    await expect(frames).toHaveCount(5)
    await frames.first().focus()
    for (let i = 1; i < 5; i++) {
      await page.keyboard.press('Tab')
      await expect(frames.nth(i)).toBeFocused()
      await expect(frames.nth(i)).toBeInViewport({ ratio: 0.6 })
      await expect(page.getByRole('group', { name: 'Images' }).getByRole('button').nth(i)).toHaveAttribute('aria-current', 'true')
    }
  })

  test('a piece with one photograph shows it across the whole gallery, with no empty column beside it', async ({ page }) => {
    await page.goto('/products/the-everyday-oxford-03', { waitUntil: 'networkidle' })
    const gallery = page.getByRole('region', { name: 'Images of the Everyday Oxford 03' })
    const frame = gallery.getByRole('button', { name: /^Enlarge image 1 of 1/ })
    await expect(frame).toBeVisible()
    await expect(gallery.getByRole('group', { name: 'Images' })).toHaveCount(0)
    const [area, photo] = [await gallery.boundingBox(), await frame.boundingBox()]
    expect(Math.abs(area!.width - photo!.width)).toBeLessThan(2)
    if (isPhone(page)) {
      // Edge to edge on a phone.
      expect(photo!.x).toBeLessThan(1)
      expect(photo!.width).toBeGreaterThan(page.viewportSize()!.width - 2)
    } else {
      // Across both of the gallery's columns, beside the buy box.
      expect(photo!.width).toBeGreaterThan(700)
    }
  })

  test('the rails are laid out as on the boards, never leaving an empty column: two columns on a phone, four 20 px apart on a desktop', async ({ page }) => {
    // A shirt the office has given a Complete the look of three (tests/e2e/fixtures.ts).
    await page.goto('/products/the-everyday-oxford-01', { waitUntil: 'networkidle' })
    const look = page.getByRole('list', { name: 'Complete the look' })
    const cards = look.getByRole('listitem')
    await expect(cards).toHaveCount(3)
    const [a, b, c] = await Promise.all([0, 1, 2].map(async (i) => (await cards.nth(i).boundingBox())!))
    if (isPhone(page)) {
      // MProduct: the photograph starts right under the header, and the rail is a grid, not a sideways scroller.
      const header = (await page.getByRole('banner').boundingBox())!
      const photo = (await page.getByRole('button', { name: /^Enlarge image 1 of 1/ }).boundingBox())!
      expect(Math.abs(photo.y - (header.y + header.height))).toBeLessThan(1)
      expect(await look.evaluate((list) => list.scrollWidth <= list.clientWidth)).toBe(true)
      // Three in two columns (DESIGN.md §9): the first across both in a 3 : 2 frame, then a pair, so no column is left empty.
      const list = (await look.boundingBox())!
      expect(Math.abs(a!.width - list.width)).toBeLessThan(1)
      const frame = (await cards.nth(0).locator('img').first().boundingBox())!
      expect(frame.width / frame.height).toBeCloseTo(1.5, 1)
      expect(b!.y).toBeGreaterThan(a!.y + a!.height)
      expect(Math.round(c!.y)).toBe(Math.round(b!.y))
      expect(Math.round(b!.x)).toBe(Math.round(a!.x))
      expect(Math.abs(c!.x + c!.width - (list.x + list.width))).toBeLessThan(1)
    } else {
      expect(Math.round(b!.y)).toBe(Math.round(a!.y))
      expect(Math.round(b!.x - (a!.x + a!.width))).toBe(20)
      expect(Math.round(c!.y)).toBe(Math.round(a!.y))
      const also = page.getByRole('list', { name: 'You may also like' }).getByRole('listitem')
      const [d, e] = await Promise.all([0, 1].map(async (i) => (await also.nth(i).boundingBox())!))
      expect(Math.round(e!.x - (d!.x + d!.width))).toBe(20)
    }
  })

  test('Complete the look of two leaves no column empty: its heading takes the columns the cards leave', async ({ page }) => {
    test.skip(isPhone(page), 'Two pieces fill a phone’s two columns as built; the tablet and desktop forms are checked from the desktop project')
    for (const width of [834, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      await page.goto('/products/the-everyday-oxford-02')
      const section = page.locator('section[aria-labelledby="complete-the-look"]')
      const cards = page.getByRole('list', { name: 'Complete the look' }).getByRole('listitem')
      await expect(cards).toHaveCount(2)
      const heading = (await section.getByRole('heading', { name: 'Complete the look' }).boundingBox())!
      const [a, b] = await Promise.all([0, 1].map(async (i) => (await cards.nth(i).boundingBox())!))
      const edge = await section.evaluate((s) => s.getBoundingClientRect().right - parseFloat(getComputedStyle(s).paddingRight))
      // The two cards side by side to the right of the heading, the second reaching the row's right edge.
      expect(Math.round(b!.y), `at ${width}`).toBe(Math.round(a!.y))
      expect(a!.x, `at ${width}`).toBeGreaterThan(heading.x + heading.width)
      expect(Math.abs(b!.x + b!.width - edge), `at ${width}`).toBeLessThan(2)
    }
  })

  test('on a phone, a bar with Add to bag stays in reach while the buy box is out of view', async ({ page }) => {
    test.skip(!isPhone(page), 'The sticky bar is the phone layout')
    await openOxford(page)
    const adds = page.getByRole('button', { name: 'Add to bag', exact: true })
    // At the top the buy box's own button is below the fold, so the bar is up.
    await expect(adds).toHaveCount(2)
    await expect(page.getByRole('button', { name: 'Add the Oxford Shirt in White to your wishlist' })).toBeVisible()

    await mainAdd(page).scrollIntoViewIfNeeded()
    await expect(adds).toHaveCount(1)

    await page.evaluate(() => window.scrollTo(0, 0))
    await expect(adds).toHaveCount(2)
    await adds.last().click()
    await expect(page.getByRole('main').getByRole('alert')).toHaveText('Please choose a size.')
    await expect(sizes(page).getByRole('button', { name: 'S', exact: true })).toBeFocused()
    // With the sizes in view the buy box's own button is too, and the bar steps aside.
    await expect(adds).toHaveCount(1)
  })

  test('the bar at the foot goes away at the end of the page with the focus in it, and nobody is taken back to the title', async ({ page }) => {
    test.skip(!isPhone(page), 'The sticky bar is the phone layout')
    await openOxford(page)
    const adds = page.getByRole('button', { name: 'Add to bag', exact: true })
    await expect(adds).toHaveCount(2)
    await adds.last().focus()
    await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))
    await expect(adds).toHaveCount(1)
    // A control that vanished with a finished step would give its focus to the heading within a second or so.
    await page.waitForTimeout(1500)
    expect(await page.evaluate(() => [document.activeElement === document.body, scrollY > 1500])).toEqual([true, true])
  })
})

test.describe('wishlist', () => {
  test('an empty wishlist invites the shopper to sign in or carry on shopping', async ({ page }) => {
    await page.goto('/wishlist', { waitUntil: 'networkidle' })
    await expect(page.getByRole('heading', { level: 1, name: 'Wishlist' })).toBeVisible()
    await expect(page.getByRole('main').getByText('0 items', { exact: true })).toBeVisible()
    await expect(page.getByText('Your wishlist is empty', { exact: true })).toBeVisible()
    await expect(page.getByRole('main').getByRole('link', { name: 'Continue shopping' })).toHaveAttribute('href', '/')
    await expect(page.getByRole('main').getByRole('button', { name: 'Sign in' })).toBeVisible()
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/)
    // Something to start from: a full row of the newest pieces.
    await expect(page.getByRole('list', { name: 'You may also like' }).getByRole('listitem')).toHaveCount(4)
    await expectProfessionalCopy(page)
    await axe(page)

    // Signing in keeps the wishlist on every device: the drawer opens over the page.
    await page.getByRole('main').getByRole('button', { name: 'Sign in' }).click()
    const drawer = page.getByRole('dialog', { name: 'Sign in or create an account' })
    await expect(drawer).toBeVisible()
    await expect(drawer.getByRole('textbox', { name: 'Mobile number' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(drawer).toBeHidden()
  })

  test('a heart on the product page saves it; the wishlist chooses a size and adds it to the bag', async ({ page }) => {
    await openOxford(page)
    await saveToWishlist(page, 'The Oxford Shirt in White')

    if (isPhone(page)) {
      await page.goto('/wishlist', { waitUntil: 'networkidle' })
    } else {
      await page.getByRole('banner').getByRole('link', { name: 'Wishlist, 1 item' }).click()
      await expect(page).toHaveURL(/\/wishlist$/)
      await expect(page.getByRole('banner').getByRole('link', { name: 'Wishlist, 1 item' })).toHaveAttribute('aria-current', 'page')
    }
    await expect(page.getByRole('heading', { level: 1, name: 'Wishlist' })).toBeVisible()
    await expect(page.getByRole('main').getByText('1 item', { exact: true })).toBeVisible()
    await expect(page.getByText('Your wishlist is saved on this device.')).toBeVisible()
    const card = page.getByRole('article', { name: 'The Oxford Shirt' })
    await expect(card.getByText('₹999')).toBeVisible()
    // The heart saves the piece; it shows in its first colour, in that colour's photograph.
    await expect(card.getByText('White', { exact: true })).toBeVisible()
    await expect(card.getByRole('img').first()).toHaveAttribute('alt', 'The Oxford Shirt in white, laid flat, seen from the front')
    // More Oxford shirts, without the piece already saved.
    const rail = page.getByRole('list', { name: 'You may also like' })
    await expect(rail.getByRole('listitem')).toHaveCount(4)
    await expect(rail.getByRole('link', { name: /^The Oxford Shirt/ })).toHaveCount(0)
    if (!isPhone(page)) {
      // Four to a row, 20 px apart, like the saved pieces above it (Wishlist board).
      const [first, second] = await Promise.all([0, 1].map(async (i) => (await rail.getByRole('listitem').nth(i).boundingBox())!))
      expect(Math.round(second!.x - (first!.x + first!.width))).toBe(20)
    }
    await expect(page.getByRole('link', { name: 'All Oxford shirts (16)', exact: true })).toBeVisible()

    await card.getByRole('button', { name: 'Add to bag' }).click()
    await expect(card.getByRole('alert')).toHaveText('Please choose a size.')
    await expect(card.getByRole('button', { name: 'S, Indian size 38' })).toBeFocused()

    const group = card.getByRole('group', { name: 'Size, the Oxford Shirt in White' })
    await group.getByRole('button', { name: '3XL, Indian size 48, sold out' }).click()
    await expect(card.getByText('Size 3XL is sold out')).toBeVisible()
    await expect(card.getByRole('button', { name: 'Notify me' })).toBeVisible()
    await expectProfessionalCopy(page)
    await axe(page)

    await group.getByRole('button', { name: 'M, Indian size 40' }).click()
    await expect(group.getByRole('button', { name: 'M, Indian size 40' })).toHaveAttribute('aria-pressed', 'true')
    await card.getByRole('button', { name: 'Add to bag' }).click()
    const drawer = page.getByRole('dialog', { name: 'Added to your bag' })
    await expect(drawer).toBeVisible()
    await expect(drawer.getByText('White, size M (40)')).toBeVisible()
    await page.keyboard.press('Escape')

    // The size chosen is kept with the piece.
    // Not 'networkidle': after a reload the header's prefetches can stay queued for about 30 s.
    await page.reload()
    await expect(page.getByRole('article', { name: 'The Oxford Shirt' }).getByRole('button', { name: 'M, Indian size 40' })).toHaveAttribute('aria-pressed', 'true')
  })

  test('a heart saves the colour and size chosen, and the wishlist and the bag lead back to that colour', async ({ page }) => {
    await openOxford(page)
    await page.getByRole('button', { name: 'Pink', exact: true }).click()
    await sizes(page).getByRole('button', { name: 'M', exact: true }).click()
    await saveToWishlist(page, 'The Oxford Shirt in Pink')
    await page.goto('/wishlist', { waitUntil: 'networkidle' })
    const card = page.getByRole('article', { name: 'The Oxford Shirt' })
    await expect(card.getByText('Pink', { exact: true })).toBeVisible()
    await expect(card.getByRole('img').first()).toHaveAttribute('alt', 'The Oxford Shirt in pink, laid flat, seen from the front')
    await expect(card.getByRole('button', { name: 'M, Indian size 40' })).toHaveAttribute('aria-pressed', 'true')
    await card.getByRole('link', { name: 'The Oxford Shirt' }).first().click()
    await expect(page).toHaveURL(/\/products\/the-oxford-shirt\?colour=pink$/)
    await expect(page.getByText('Colour: Pink')).toBeVisible()

    // From the bag drawer, a product's name leads to the colour in the bag, on its own page too.
    await page.getByRole('button', { name: 'Sky', exact: true }).click()
    await sizes(page).getByRole('button', { name: 'S', exact: true }).click()
    await mainAdd(page).click()
    await page.getByRole('button', { name: 'White', exact: true }).evaluate((button: HTMLElement) => button.click())
    await expect(page).toHaveURL(/\/products\/the-oxford-shirt$/)
    const drawer = page.getByRole('dialog', { name: 'Added to your bag' })
    await drawer.getByRole('link', { name: 'The Oxford Shirt' }).last().click()
    await expect(drawer).toBeHidden()
    await expect(page).toHaveURL(/\/products\/the-oxford-shirt\?colour=sky$/)
    await expect(page.getByText('Colour: Sky')).toBeVisible()

    // So it does while the bag is still answering a change: the address then goes from Sky to White and back unseen.
    await mainAdd(page).click()
    await expect(drawer).toBeVisible()
    await page.route('**/*', async (route) => {
      if (route.request().method() === 'POST') await new Promise((resolve) => setTimeout(resolve, 1500))
      await route.continue()
    })
    await drawer.getByRole('button', { name: 'Increase quantity of the Oxford Shirt' }).click()
    await page.getByRole('button', { name: 'White', exact: true }).evaluate((button: HTMLElement) => button.click())
    await expect(page.getByText('Colour: White')).toBeVisible()
    await drawer.getByRole('link', { name: 'The Oxford Shirt' }).last().click()
    await expect(page).toHaveURL(/\/products\/the-oxford-shirt\?colour=sky$/)
    await expect(page.getByText('Colour: Sky')).toBeVisible()
  })

  test('moved from the bag, a piece keeps its colour, its photograph and its size', async ({ page }) => {
    await openOxford(page)
    await page.getByRole('button', { name: 'Sky', exact: true }).click()
    await sizes(page).getByRole('button', { name: 'L Only 2 left' }).click()
    await mainAdd(page).click()
    // Once its contents change, the drawer is simply the bag.
    const drawer = page.getByRole('dialog', { name: /^(Added to your bag|Your bag)/ })
    await drawer.getByRole('button', { name: 'Move to wishlist: the Oxford Shirt' }).click()
    await expect(drawer.getByText('The Oxford Shirt in Sky has been moved to your wishlist.')).toBeVisible()
    await page.goto('/wishlist', { waitUntil: 'networkidle' })
    const card = page.getByRole('article', { name: 'The Oxford Shirt' })
    await expect(card.getByText('Sky', { exact: true })).toBeVisible()
    await expect(card.getByRole('img').first()).toHaveAttribute('alt', 'The Oxford Shirt in sky, laid flat, seen from the front')
    await expect(card.getByRole('group', { name: 'Size, the Oxford Shirt in Sky' }).getByRole('button', { name: 'L, Indian size 42, only 2 left' })).toHaveAttribute('aria-pressed', 'true')
    await expect(card.getByText('Only 2 left in L')).toBeVisible()
  })

  test('each colour is saved on its own, and a heart does what it says whatever another tab has done', async ({ page, context }) => {
    const heart = (tab: Page, name: string) => tab.getByRole('main').getByRole('button', { name })
    await openOxford(page)
    const other = await context.newPage()
    await openOxford(other)
    await saveToWishlist(page, 'The Oxford Shirt in White')
    // Pink is not saved with it; chosen again, White still is.
    await page.getByRole('button', { name: 'Pink', exact: true }).click()
    await expect(heart(page, 'Add to wishlist')).toBeVisible()
    await saveToWishlist(page, 'The Oxford Shirt in Pink')
    await page.getByRole('button', { name: 'White', exact: true }).click()
    await expect(heart(page, 'In your wishlist')).toBeVisible()

    // The other tab, drawn before, still offers to save White: it stays saved.
    await saveToWishlist(other, 'The Oxford Shirt in White')
    await other.goto('/wishlist', { waitUntil: 'networkidle' })
    await expect(other.getByRole('main').getByText('2 items', { exact: true })).toBeVisible()
    await other.getByRole('button', { name: 'Remove the Oxford Shirt in Pink from your wishlist' }).click()
    await expect(other.getByRole('main').locator('p').filter({ hasText: 'The Oxford Shirt in Pink has been removed from your wishlist.' })).toBeFocused()
    await expect(other.getByRole('button', { name: 'Remove the Oxford Shirt in White from your wishlist' })).toBeVisible()
    await expect(other.getByRole('main').getByText('1 item', { exact: true })).toBeVisible()
  })

  test('the heart removes a piece, with Undo', async ({ page }) => {
    for (const [slug, name] of [
      ['the-pinstripe-shirt', 'The Pinstripe Shirt in Navy pinstripe'],
      ['the-denim-shirt', 'The Denim Shirt in Indigo'],
    ] as const) {
      await page.goto(`/products/${slug}`, { waitUntil: 'networkidle' })
      await saveToWishlist(page, name)
    }
    await page.goto('/wishlist', { waitUntil: 'networkidle' })
    await expect(page.getByRole('main').getByText('2 items', { exact: true })).toBeVisible()
    // Newest first.
    await expect(page.getByRole('article').first()).toHaveAccessibleName('The Denim Shirt')

    // A size chosen on the wishlist comes back with the piece.
    const pinstripe = page.getByRole('article', { name: 'The Pinstripe Shirt' })
    await pinstripe.getByRole('button', { name: 'M, Indian size 40' }).click()
    await expect(pinstripe.getByRole('button', { name: 'M, Indian size 40' })).toHaveAttribute('aria-pressed', 'true')

    await page.getByRole('button', { name: 'Remove the Pinstripe Shirt in Navy pinstripe from your wishlist' }).click()
    await expect(page.getByRole('main').locator('p').filter({ hasText: 'The Pinstripe Shirt in Navy pinstripe has been removed from your wishlist.' })).toBeFocused()
    await expect(page.getByRole('main').getByText('1 item', { exact: true })).toBeVisible()
    await expect(page.getByRole('article', { name: 'The Pinstripe Shirt' })).toHaveCount(0)
    if (!isPhone(page)) await expect(page.getByRole('banner').getByRole('link', { name: 'Wishlist, 1 item' })).toBeVisible()

    await page.getByRole('button', { name: /^Undo/ }).click()
    await expect(page.getByText('The Pinstripe Shirt in Navy pinstripe has been added back to your wishlist.')).toBeVisible()
    await expect(pinstripe).toBeVisible()
    await expect(pinstripe.getByRole('button', { name: 'M, Indian size 40' })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('main').getByText('2 items', { exact: true })).toBeVisible()
    if (!isPhone(page)) await expect(page.getByRole('banner').getByRole('link', { name: 'Wishlist, 2 items' })).toBeVisible()
  })
})
