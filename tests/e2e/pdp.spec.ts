import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { expectProfessionalCopy, stockOf } from './helpers'

/*
 * The product page (Product and MProduct boards) and the wishlist (Wishlist board), at 1440 px
 * (desktop project) and 390 px (phone project): Add to bag with and without a size, the bag
 * drawer, colours, sold-out sizes and Notify me, the size guide, the delivery check, the phone's
 * sticky bar, the rails, structured data, a real 404 for an unknown product, and the wishlist.
 */

const INK = '/products/the-ink-coat'

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768

async function axe(page: Page) {
  // A title streams in just after a client-side navigation: check the page once it has settled.
  await expect(page).not.toHaveTitle('')
  // @axe-core/playwright types its Page against an older Playwright; the object is the same.
  const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).analyze()
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
}

async function openInk(page: Page) {
  await page.goto(INK, { waitUntil: 'networkidle' })
  await expect(page.getByRole('heading', { level: 1, name: /^The Ink Coat/ })).toBeVisible()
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

test.describe('product page', () => {
  test('reads as the Product board, with structured data and an accessibility check', async ({ page }) => {
    await openInk(page)
    await expect(page).toHaveTitle('The Ink Coat in double-faced wool | monocuff')
    const main = page.getByRole('main')
    await expect(main.getByText('Made in Portugal').first()).toBeVisible()
    await expect(main.getByText('in double-faced wool', { exact: true })).toBeVisible()
    await expect(main.getByText('₹68,500').first()).toBeVisible()
    await expect(main.getByText('Inclusive of all taxes', { exact: true })).toBeVisible()
    await expect(main.getByText('No-cost EMI from ₹11,417 a month on select credit cards')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Ink', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(sizes(page).getByRole('button', { name: 'M Only 2 left' })).toBeVisible()
    await expect(sizes(page).getByRole('button', { name: 'L Sold out' })).toBeVisible()

    // The drawing is announced as a drawing, and the measurements beside it use its letters.
    await expect(page.getByRole('button', { name: /^Enlarge the technical drawing/ })).toBeAttached()
    await expect(page.getByRole('button', { name: /^Enlarge photograph 1 of 5/ })).toBeAttached()

    // The accordions: description open; the care label, the model and the legal details.
    await expect(main.getByText('Throat tab to fasten the collar when it is turned up')).toBeVisible()
    await main.getByText('Product details', { exact: true }).click()
    await expect(main.getByText('Imported and marketed by')).toBeVisible()
    await expect(main.getByText('Monocuff Clothing Private Limited, 14 Rampart Row, Kala Ghoda, Mumbai, Maharashtra 400001')).toBeVisible()
    await expect(main.getByText('The model is 5 ft 10 in (177 cm) and wears size S. The coat falls to her lower calf, about 30 cm below the knee.')).toBeAttached()

    // Rails: the pieces chosen to wear with it, then the rest of the category with its real count.
    const look = page.getByRole('list', { name: 'Complete the look' })
    await expect(look.getByRole('listitem')).toHaveCount(3)
    await expect(look.getByRole('link', { name: /The Roll-neck/ })).toBeVisible()
    await expect(look.getByRole('link', { name: /The Driving Gloves/ })).toBeVisible()
    await expect(look.getByRole('link', { name: /The Bias Slip/ })).toBeVisible()
    await expect(page.getByRole('list', { name: 'You may also like' }).getByRole('listitem')).toHaveCount(4)
    await expect(page.getByRole('link', { name: 'All coats & jackets (5)' })).toHaveAttribute('href', '/women/coats-jackets')

    // Structured data: the product with live availability (no rating, as no reviews are shown) and the breadcrumb.
    const ld = (await page.locator('script[type="application/ld+json"]').allTextContents()).map((text) => JSON.parse(text))
    const product = ld.find((d) => d['@type'] === 'Product')
    expect(product.name).toBe('The Ink Coat')
    expect(product.offers.price).toBe('68500.00')
    expect(product.offers.availability).toBe('https://schema.org/InStock')
    expect(product.aggregateRating).toBeUndefined()
    const crumbs = ld.find((d) => d['@type'] === 'BreadcrumbList')
    expect(crumbs.itemListElement.map((i: { name: string }) => i.name)).toEqual(['Women', 'Coats & jackets', 'The Ink Coat'])
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /1-full-length\.jpg$/)

    await expectProfessionalCopy(page)
    await axe(page)
  })

  test('an unknown product is a real 404 from the first request', async ({ page, request }) => {
    const first = await request.get('/products/the-velvet-cape')
    expect(first.status()).toBe(404)
    const response = await page.goto('/products/the-velvet-cape-in-silk')
    expect(response?.status()).toBe(404)
    await expect(page.getByRole('heading', { level: 1, name: /find that page/ })).toBeVisible()
  })

  test('Add to bag asks for a size, then adds the Ink Coat and opens the bag', async ({ page }) => {
    await openInk(page)
    await expect(page.getByRole('link', { name: 'Bag, empty' }).first()).toBeAttached()

    await mainAdd(page).click()
    await expect(page.getByRole('main').getByRole('alert')).toHaveText('Please select a size')
    await expect(sizes(page).getByRole('button', { name: 'XS', exact: true })).toBeFocused()

    await page.getByRole('button', { name: 'Ink', exact: true }).click()
    await sizes(page).getByRole('button', { name: 'S', exact: true }).click()
    await expect(page.getByRole('group', { name: 'Size: S' })).toBeVisible()
    await expect(page.getByText('S is UK 8 and EU 36.')).toBeVisible()
    await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0)
    await mainAdd(page).click()

    const drawer = page.getByRole('dialog', { name: 'Added to your bag' })
    await expect(drawer).toBeVisible()
    await expect(drawer.getByRole('link', { name: /The Ink Coat/ })).toBeVisible()
    await expect(drawer.getByText('Ink, size S (UK 8)')).toBeVisible()
    await expect(drawer.getByText('Includes GST of ₹10,449')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Bag, 1 item' }).first()).toBeAttached()

    await drawer.getByRole('button', { name: 'Increase quantity of the Ink Coat' }).click()
    // Once its contents change, the drawer is simply the bag.
    const bag = page.getByRole('dialog', { name: /^(Added to your bag|Your bag)/ })
    await expect(bag.getByText('Quantity of the Ink Coat: 2')).toBeAttached()
    await expect(bag.getByText('₹1,37,000').first()).toBeVisible()
    await expect(page.getByRole('link', { name: 'Bag, 2 items' }).first()).toBeAttached()
    await expectProfessionalCopy(page)
    await axe(page)

    await bag.getByRole('button', { name: 'Move to wishlist: the Ink Coat' }).click()
    await expect(bag.getByText('The Ink Coat is now in your wishlist.')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(bag).toBeHidden()
    await expect(page.getByRole('main').getByRole('button', { name: 'In your wishlist' })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('link', { name: 'Bag, empty' }).first()).toBeAttached()
  })

  test('another colour shows its own sizes and says which colour is photographed', async ({ page }) => {
    await openInk(page)
    await expect(page.getByText('Colour: Ink')).toBeVisible()
    await expect(page.getByText('Photographed in Ink.')).toHaveCount(0)

    await page.getByRole('button', { name: 'Loden', exact: true }).click()
    await expect(page.getByText('Colour: Loden')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Loden', exact: true })).toHaveAttribute('aria-pressed', 'true')
    // The catalogue has photographs of the Ink colour only, so the gallery keeps them and says so.
    await expect(page.getByText('Photographed in Ink.')).toBeVisible()
    await expect(sizes(page).getByRole('button', { name: 'XL Sold out' })).toBeVisible()
    await expect(sizes(page).getByRole('button', { name: 'L Only 1 left' })).toBeVisible()

    await page.getByRole('button', { name: 'Tobacco', exact: true }).click()
    await expect(sizes(page).getByRole('button', { name: 'XS Only 1 left' })).toBeVisible()
    await page.getByRole('button', { name: 'Ink', exact: true }).click()
    await expect(sizes(page).getByRole('button', { name: 'L Sold out' })).toBeVisible()
    await expect(page.getByText('Photographed in Ink.')).toHaveCount(0)
  })

  test('a sold-out size offers Notify me instead of adding to the bag', async ({ page }) => {
    expect(await stockOf('the-ink-coat', 'L')).toBe(0)
    await openInk(page)
    await sizes(page).getByRole('button', { name: 'L Sold out' }).click()
    await expect(page.getByRole('group', { name: 'Size: L' })).toBeVisible()
    const field = page.getByRole('textbox', { name: 'Email address or mobile number' })
    await expect(field).toBeVisible()
    await mainAdd(page).click()
    await expect(page.getByRole('main').getByRole('alert')).toHaveText('Please choose an available size')

    await field.fill('ananya.rao@gmail.com')
    await page.getByRole('main').getByRole('button', { name: 'Notify me', exact: true }).click()
    await expect(page.getByText('Thank you. We will email you when size L is back in stock.')).toBeVisible()
  })

  test('the size guide opens with the board’s figures, chooses a size and closes with Esc', async ({ page }) => {
    await openInk(page)
    const opener = sizes(page).getByRole('button', { name: 'Size guide', exact: true })
    await opener.click()
    const guide = page.getByRole('dialog', { name: 'Size guide' })
    await expect(guide).toBeVisible()
    await expect(guide.getByText('The Ink Coat', { exact: true })).toBeVisible()
    await expect(guide.getByRole('button', { name: 'Close the size guide' })).toBeVisible()
    const table = guide.getByRole('table', { name: 'All measurements in centimetres' })
    await expect(table.getByRole('columnheader', { name: 'A Chest' })).toBeVisible()
    await expect(table.getByRole('columnheader', { name: 'B Length' })).toBeVisible()
    await expect(table.getByRole('columnheader', { name: 'C Sleeve' })).toBeVisible()
    await expect(table.getByRole('row', { name: /^S / })).toContainText(/58\s*130\s*61/)
    await expect(guide.getByRole('img', { name: 'Drawing of the coat laid flat, marked A for chest, B for length and C for sleeve' })).toBeVisible()
    await expect(guide.getByRole('status')).toContainText('We recommend size S.')
    await expect(guide.getByRole('status')).toContainText('It will fall about 35 cm below your knee, just above the ankle.')

    if (!isPhone(page)) {
      // The board's 60 px buttons for the size usually worn, with the fit beside them.
      const usual = guide.getByRole('group', { name: 'Size you usually wear' }).getByRole('button')
      await expect(usual).toHaveCount(5)
      for (const button of await usual.all()) expect(Math.round((await button.boundingBox())!.width)).toBe(60)
      const fit = await guide.getByRole('group', { name: 'Preferred fit' }).boundingBox()
      expect(fit!.y).toBeLessThan((await usual.first().boundingBox())!.y)
    }

    await guide.getByRole('button', { name: 'Choose size S' }).click()
    await expect(guide).toBeHidden()
    await expect(page.getByRole('group', { name: 'Size: S' })).toBeVisible()

    await opener.click()
    await expect(guide).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(guide).toBeHidden()
    await expect(opener).toBeFocused()
  })

  test('the delivery check gives a date for a PIN code and remembers it', async ({ page }) => {
    await openInk(page)
    const delivery = page.getByRole('region', { name: 'Delivery and returns' })
    await delivery.getByLabel('PIN code').fill('400050')
    await delivery.getByRole('button', { name: 'Check' }).click()
    await expect(delivery.getByText('Delivering to 400050, Mumbai', { exact: true })).toBeVisible()
    await expect(delivery.getByText(/^Arrives [A-Z][a-z]+day \d{1,2} [A-Z][a-z]+\. Free delivery\.$/)).toBeVisible()
    await expect(delivery.getByText('Free returns within 30 days, with doorstep pickup.')).toBeVisible()
    await expect(delivery.getByRole('link', { name: 'Chat with a client advisor on WhatsApp' })).toBeVisible()

    // Not 'networkidle': after a reload the header's prefetches can stay queued for about 30 s.
    await page.reload()
    await expect(page.getByRole('region', { name: 'Delivery and returns' }).getByText('Delivering to 400050, Mumbai', { exact: true })).toBeVisible()
  })

  test('on a tablet, the gallery sits beside the buy box with the breadcrumb above', async ({ page }) => {
    test.skip(isPhone(page), 'The tablet layout is checked from the desktop project')
    await page.setViewportSize({ width: 768, height: 1024 })
    await openInk(page)
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Coats & jackets' })).toBeVisible()
    const gallery = await page.getByRole('region', { name: 'Photographs of the Ink Coat' }).boundingBox()
    const name = await page.getByRole('heading', { level: 1, name: /^The Ink Coat/ }).boundingBox()
    expect(gallery && name).toBeTruthy()
    // Side by side, and the name and price are on the first screen.
    expect(name!.x).toBeGreaterThan(gallery!.x + gallery!.width - 1)
    expect(name!.y).toBeLessThan(400)
    await expect(mainAdd(page)).toBeInViewport()
    // One photograph at a time, with thumbnails; the drawing is named as a drawing.
    await expect(page.getByRole('group', { name: 'Photographs' }).getByRole('button', { name: 'Technical drawing' })).toBeVisible()
    await axe(page)
  })

  test('a piece with one photograph shows it across the whole gallery, with no empty column beside it', async ({ page }) => {
    await page.goto('/products/the-moss-crew', { waitUntil: 'networkidle' })
    const gallery = page.getByRole('region', { name: 'Photographs of the Moss Crew' })
    const frame = gallery.getByRole('button', { name: /^Enlarge photograph 1 of 1/ })
    await expect(frame).toBeVisible()
    await expect(gallery.getByRole('group', { name: 'Photographs' })).toHaveCount(0)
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
    await openInk(page)
    const look = page.getByRole('list', { name: 'Complete the look' })
    const cards = look.getByRole('listitem')
    await expect(cards).toHaveCount(3)
    const [a, b, c] = await Promise.all([0, 1, 2].map(async (i) => (await cards.nth(i).boundingBox())!))
    if (isPhone(page)) {
      // MProduct: the photograph starts right under the header, and the rail is a grid, not a sideways scroller.
      const header = (await page.getByRole('banner').boundingBox())!
      const photo = (await page.getByRole('button', { name: /^Enlarge photograph 1 of 5/ }).boundingBox())!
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
      await page.goto('/products/the-merino-crew')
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
    await openInk(page)
    const adds = page.getByRole('button', { name: 'Add to bag', exact: true })
    // At the top the buy box's own button is below the fold, so the bar is up.
    await expect(adds).toHaveCount(2)
    await expect(page.getByRole('button', { name: 'Add the Ink Coat to your wishlist' })).toBeVisible()

    await mainAdd(page).scrollIntoViewIfNeeded()
    await expect(adds).toHaveCount(1)

    await page.evaluate(() => window.scrollTo(0, 0))
    await expect(adds).toHaveCount(2)
    await adds.last().click()
    await expect(page.getByRole('main').getByRole('alert')).toHaveText('Please select a size')
    await expect(sizes(page).getByRole('button', { name: 'XS', exact: true })).toBeFocused()
    // With the sizes in view the buy box's own button is too, and the bar steps aside.
    await expect(adds).toHaveCount(1)
  })
})

test.describe('wishlist', () => {
  test('an empty wishlist invites the shopper to sign in or carry on shopping', async ({ page }) => {
    await page.goto('/wishlist', { waitUntil: 'networkidle' })
    await expect(page.getByRole('heading', { level: 1, name: 'Wishlist' })).toBeVisible()
    await expect(page.getByRole('main').getByText('0 items', { exact: true })).toBeVisible()
    await expect(page.getByText('Your wishlist is empty.')).toBeVisible()
    await expect(page.getByRole('main').getByRole('link', { name: 'Continue shopping' })).toHaveAttribute('href', '/women')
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
    await openInk(page)
    await saveToWishlist(page, 'The Ink Coat')

    if (isPhone(page)) {
      await page.goto('/wishlist', { waitUntil: 'networkidle' })
    } else {
      await page.getByRole('banner').getByRole('link', { name: 'Wishlist, 1 item' }).click()
      await expect(page).toHaveURL(/\/wishlist$/)
      await expect(page.getByRole('banner').getByRole('link', { name: 'Wishlist, 1 item' })).toHaveAttribute('aria-current', 'page')
    }
    await expect(page.getByRole('heading', { level: 1, name: 'Wishlist' })).toBeVisible()
    await expect(page.getByRole('main').getByText('1 item', { exact: true })).toBeVisible()
    await expect(page.getByText('Your wishlist is saved in this browser.')).toBeVisible()
    const card = page.getByRole('article', { name: 'The Ink Coat' })
    await expect(card.getByText('₹68,500')).toBeVisible()
    await expect(card.getByText('Ink', { exact: true })).toBeVisible()
    // More from the coats, without the piece already saved.
    const rail = page.getByRole('list', { name: 'You may also like' })
    await expect(rail.getByRole('listitem')).toHaveCount(4)
    await expect(rail.getByRole('link', { name: /The Ink Coat/ })).toHaveCount(0)
    if (!isPhone(page)) {
      // Four to a row, 20 px apart, like the saved pieces above it (Wishlist board).
      const [first, second] = await Promise.all([0, 1].map(async (i) => (await rail.getByRole('listitem').nth(i).boundingBox())!))
      expect(Math.round(second!.x - (first!.x + first!.width))).toBe(20)
    }
    await expect(page.getByRole('link', { name: 'All coats & jackets (5)' })).toBeVisible()

    await card.getByRole('button', { name: 'Add to bag' }).click()
    await expect(card.getByRole('alert')).toHaveText('Please select a size')
    await expect(card.getByRole('button', { name: 'XS, UK 6' })).toBeFocused()

    const group = card.getByRole('group', { name: 'Size, the Ink Coat' })
    await group.getByRole('button', { name: 'M, UK 10, only 2 left' }).click()
    await expect(card.getByText('Only 2 left in M')).toBeVisible()
    await group.getByRole('button', { name: 'L, UK 12, sold out' }).click()
    await expect(card.getByText('Size L is sold out')).toBeVisible()
    await expect(card.getByRole('button', { name: 'Notify me' })).toBeVisible()
    await expectProfessionalCopy(page)
    await axe(page)

    await group.getByRole('button', { name: 'S, UK 8' }).click()
    await expect(group.getByRole('button', { name: 'S, UK 8' })).toHaveAttribute('aria-pressed', 'true')
    await card.getByRole('button', { name: 'Add to bag' }).click()
    const drawer = page.getByRole('dialog', { name: 'Added to your bag' })
    await expect(drawer).toBeVisible()
    await expect(drawer.getByText('Ink, size S (UK 8)')).toBeVisible()
    await page.keyboard.press('Escape')

    // The size chosen is kept with the piece.
    // Not 'networkidle': after a reload the header's prefetches can stay queued for about 30 s.
    await page.reload()
    await expect(page.getByRole('article', { name: 'The Ink Coat' }).getByRole('button', { name: 'S, UK 8' })).toHaveAttribute('aria-pressed', 'true')
  })

  test('the heart removes a piece, with Undo', async ({ page }) => {
    for (const [slug, name] of [
      ['the-roll-neck', 'The Roll-neck'],
      ['the-driving-gloves', 'The Driving Gloves'],
    ] as const) {
      await page.goto(`/products/${slug}`, { waitUntil: 'networkidle' })
      await saveToWishlist(page, name)
    }
    await page.goto('/wishlist', { waitUntil: 'networkidle' })
    await expect(page.getByRole('main').getByText('2 items', { exact: true })).toBeVisible()
    // Newest first.
    await expect(page.getByRole('article').first()).toHaveAccessibleName('The Driving Gloves')

    // A size chosen on the wishlist comes back with the piece.
    const rollNeck = page.getByRole('article', { name: 'The Roll-neck' })
    await rollNeck.getByRole('button', { name: 'M, UK 10' }).click()
    await expect(rollNeck.getByRole('button', { name: 'M, UK 10' })).toHaveAttribute('aria-pressed', 'true')

    await page.getByRole('button', { name: 'Remove the Roll-neck from your wishlist' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'The Roll-neck has been removed from your wishlist.' })).toBeVisible()
    await expect(page.getByRole('main').getByText('1 item', { exact: true })).toBeVisible()
    await expect(page.getByRole('article', { name: 'The Roll-neck' })).toHaveCount(0)
    if (!isPhone(page)) await expect(page.getByRole('banner').getByRole('link', { name: 'Wishlist, 1 item' })).toBeVisible()

    await page.getByRole('button', { name: /^Undo/ }).click()
    await expect(page.getByText('The Roll-neck has been added back to your wishlist.')).toBeVisible()
    await expect(rollNeck).toBeVisible()
    await expect(rollNeck.getByRole('button', { name: 'M, UK 10' })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('main').getByText('2 items', { exact: true })).toBeVisible()
    if (!isPhone(page)) await expect(page.getByRole('banner').getByRole('link', { name: 'Wishlist, 2 items' })).toBeVisible()
  })
})
