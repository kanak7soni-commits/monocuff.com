import { createHash, randomBytes } from 'node:crypto'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import postgres from 'postgres'
import { expectProfessionalCopy } from './helpers'

/*
 * The site shell: header, Women / Men switch, navigation, search dialog, phone menu, bag drawer
 * and full-page bag, footer newsletter and the 404 page. Runs in both projects (desktop 1440 px
 * and phone 390 px); steps that only exist at one size check the project first.
 */

const db = postgres(process.env.TEST_DATABASE_URL ?? 'postgres://tenter:tenter@127.0.0.1:5432/tenter_test', { max: 1 })

test.afterAll(async () => {
  await db.end()
})

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768

async function axe(page: Page) {
  // A title streams in just after a client-side navigation: check the page once it has settled.
  await expect(page).not.toHaveTitle('')
  // @axe-core/playwright types its Page against an older Playwright; the object is the same.
  const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).analyze()
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
}

/** A browser session holding the Ink Coat (Ink, S) and the Bias Slip (Sage, S) in its bag. */
async function sessionWithBag(page: Page) {
  const token = randomBytes(24).toString('base64url')
  const id = createHash('sha256').update(token).digest('hex')
  await db`insert into sessions (id, expires_at) values (${id}, now() + interval '1 day')`
  const [cart] = await db<{ id: string }[]>`insert into carts (session_id) values (${id}) returning id`
  const variants = await db<{ id: number }[]>`
    select v.id from variants v
    join products p on p.id = v.product_id
    join product_colours c on c.id = v.colour_id
    where (p.slug = 'the-ink-coat' and c.name = 'Ink' and v.size = 'S')
       or (p.slug = 'the-bias-slip' and c.name = 'Sage' and v.size = 'S')
    order by p.price desc`
  for (const v of variants) await db`insert into cart_lines (cart_id, variant_id, quantity) values (${cart!.id}, ${v.id}, 1)`
  await page.context().addCookies([{ name: 'monocuff_session', value: token, domain: 'localhost', path: '/', sameSite: 'Lax' }])
}

test.describe('header', () => {
  test('the Women / Men switch updates its pressed state and the navigation', async ({ page }) => {
    await page.goto('/women', { waitUntil: 'networkidle' })
    const shopFor = page.getByRole('group', { name: 'Shop for' })
    const women = { name: 'Women', exact: true }
    const men = { name: 'Men', exact: true }
    await expect(shopFor.getByRole('button', women)).toHaveAttribute('aria-pressed', 'true')
    await expect(shopFor.getByRole('button', men)).toHaveAttribute('aria-pressed', 'false')

    if (!isPhone(page)) {
      await expect(page.getByRole('navigation', { name: 'Women’s shop' }).getByRole('link', { name: 'Shirts & blouses' })).toBeVisible()
    }

    await shopFor.getByRole('button', men).click()
    await expect(page).toHaveURL(/\/men$/)
    await expect(page.getByRole('group', { name: 'Shop for' }).getByRole('button', men)).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('group', { name: 'Shop for' }).getByRole('button', women)).toHaveAttribute('aria-pressed', 'false')
    await expect(page.getByRole('link', { name: 'monocuff, home' }).first()).toHaveAttribute('href', '/men')

    if (!isPhone(page)) {
      const nav = page.getByRole('navigation', { name: 'Men’s shop' })
      await expect(nav.getByRole('link', { name: 'Tailoring' })).toBeVisible()
      await expect(nav.getByRole('link', { name: 'Sale' })).toHaveAttribute('href', '/men/sale')
    }

    // The choice is remembered: the bare address now opens the men's side.
    await page.goto('/')
    await expect(page).toHaveURL(/\/men$/)
    await expectProfessionalCopy(page)
  })

  test('on a page outside either side, the side shown still leads to its home', async ({ page }) => {
    test.skip(isPhone(page), 'On phones the switch sits in the menu and on the two home pages')
    await page.goto('/bag', { waitUntil: 'networkidle' })
    const women = page.getByRole('group', { name: 'Shop for' }).getByRole('button', { name: 'Women', exact: true })
    await expect(women).toHaveAttribute('aria-pressed', 'true')
    await women.click()
    await expect(page).toHaveURL(/\/women$/)
  })

  test('marks the current section with aria-current', async ({ page }) => {
    test.skip(isPhone(page), 'The navigation row is shown from 1080 px')
    await page.goto('/women/coats-jackets')
    const nav = page.getByRole('navigation', { name: 'Women’s shop' })
    await expect(nav.getByRole('link', { name: 'Coats & jackets' })).toHaveAttribute('aria-current', 'page')
    await expect(nav.getByRole('link', { name: 'Knitwear' })).not.toHaveAttribute('aria-current', 'page')
  })

  test('opens a category panel from its chevron, and Esc closes it', async ({ page }) => {
    test.skip(isPhone(page), 'The navigation row is shown from 1080 px')
    await page.goto('/women', { waitUntil: 'networkidle' })
    const chevron = page.getByRole('button', { name: 'Coats & jackets menu' })
    await expect(chevron).toHaveAttribute('aria-expanded', 'false')
    await chevron.focus()
    await page.keyboard.press('Enter')
    await expect(chevron).toHaveAttribute('aria-expanded', 'true')
    const panel = page.locator(`#${await chevron.getAttribute('aria-controls')}`)
    await expect(panel.getByRole('heading', { name: 'Shop by fabric' })).toBeVisible()
    await expect(panel.getByRole('link', { name: /Knitwear/ })).toBeVisible()
    await expect(panel.getByRole('link', { name: 'See the Ink Coat' })).toBeVisible()
    // The feature's words start 24 px from its photograph, as on the MegaMenu board.
    const photo = (await panel.locator('img').boundingBox())!
    const featureName = (await panel.getByText('The Ink Coat', { exact: true }).boundingBox())!
    expect(Math.round(featureName.x - (photo.x + photo.width))).toBe(24)
    await page.keyboard.press('Escape')
    await expect(chevron).toHaveAttribute('aria-expanded', 'false')
    await expect(chevron).toBeFocused()
    await expect(panel).toBeHidden()
  })

  test('opens a panel when the pointer rests on a category, and closes it when the pointer leaves', async ({ page }) => {
    test.skip(isPhone(page), 'The navigation row is shown from 1080 px')
    await page.goto('/women', { waitUntil: 'networkidle' })
    const nav = page.getByRole('navigation', { name: 'Women’s shop' })
    const chevron = nav.getByRole('button', { name: 'Knitwear menu' })
    await expect(chevron).toHaveAttribute('aria-expanded', 'false')
    await nav.getByRole('link', { name: 'Knitwear', exact: true }).hover()
    await expect(chevron).toHaveAttribute('aria-expanded', 'true')
    const panel = page.locator(`#${await chevron.getAttribute('aria-controls')}`)
    await panel.getByRole('link', { name: 'Book a fitting' }).hover()
    await expect(chevron).toHaveAttribute('aria-expanded', 'true')
    await page.mouse.move(700, 880)
    await expect(chevron).toHaveAttribute('aria-expanded', 'false')
    await expect(panel).toBeHidden()
  })

  test('the header has no accessibility violations', async ({ page }) => {
    await page.goto('/women')
    await axe(page)
  })
})

test.describe('search', () => {
  test('finds the Ink Coat, and Esc closes the dialog and returns focus', async ({ page }) => {
    await page.goto('/women', { waitUntil: 'networkidle' })
    const opener = page.getByRole('button', { name: 'Search' }).first()
    await opener.click()
    const dialog = page.getByRole('dialog', { name: 'Search' })
    await expect(dialog).toBeVisible()
    const field = dialog.getByRole('searchbox', { name: 'Search' })
    await expect(field).toBeFocused()
    await expect(dialog.getByRole('heading', { name: 'Popular searches' })).toBeVisible()

    await field.fill('ink coat')
    await expect(dialog.getByRole('link', { name: /The Ink Coat/ }).first()).toBeVisible()
    if (!isPhone(page)) {
      // The heart's 44 px plate sits 6 px in from the photograph's corner, as on every product card.
      const card = dialog.locator('article').first()
      const [photo, heart] = await Promise.all([card.locator('img').boundingBox(), card.getByRole('button', { name: /wishlist/ }).boundingBox()])
      expect(Math.round(heart!.y - photo!.y)).toBe(6)
      expect(Math.round(photo!.x + photo!.width - (heart!.x + heart!.width))).toBe(6)
    }
    await expect(dialog.getByRole('link', { name: /^See all/ })).toHaveAttribute('href', '/search?q=ink%20coat')
    await expectProfessionalCopy(page)
    await axe(page)

    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(opener).toBeFocused()
  })

  test('says so when nothing matches, and opens with the / key', async ({ page }) => {
    await page.goto('/women', { waitUntil: 'networkidle' })
    const dialog = page.getByRole('dialog', { name: 'Search' })
    // Retried until the page has hydrated and the shortcut is listening.
    await expect(async () => {
      await page.keyboard.press('/')
      await expect(dialog).toBeVisible({ timeout: 1000 })
    }).toPass()
    await dialog.getByRole('searchbox', { name: 'Search' }).fill('parka')
    const noResults = dialog.getByRole('heading', { name: 'No results for “parka”' })
    await expect(noResults).toBeVisible()
    const hint = dialog.getByText('Check the spelling, or try a broader word such as coat or jacket.')
    await expect(hint).toBeVisible()
    // Spaced as on the Search board: 20 px to the hint, then 32 px to the popular searches.
    const [headingBox, hintBox, popularBox] = await Promise.all(
      [noResults, hint, dialog.getByRole('heading', { name: 'Popular searches' })].map(async (l) => (await l.boundingBox())!),
    )
    expect(Math.round(hintBox!.y - (headingBox!.y + headingBox!.height))).toBe(20)
    expect(Math.round(popularBox!.y - (hintBox!.y + hintBox!.height))).toBe(32)
    await dialog.getByRole('button', { name: 'Loden' }).click()
    await expect(dialog.getByRole('searchbox', { name: 'Search' })).toHaveValue('loden')
    await expect(dialog.getByRole('link', { name: /The Reading Coat/ }).first()).toBeVisible()
    await dialog.getByRole('button', { name: /Close/ }).click()
    await expect(dialog).toBeHidden()
  })
})

test.describe('phone menu', () => {
  test('opens from the left, switches side in place, and closes', async ({ page }) => {
    test.skip(!isPhone(page), 'The menu replaces the navigation row below 1080 px')
    await page.goto('/women', { waitUntil: 'networkidle' })
    const menuButton = page.getByRole('button', { name: 'Menu' })
    await menuButton.click()
    const menu = page.getByRole('dialog', { name: 'Menu' })
    await expect(menu).toBeVisible()
    await expect(menu.getByRole('navigation', { name: 'Women’s shop' }).getByRole('link', { name: /Coats & jackets/ })).toBeVisible()
    // On phones the footer's columns are closed accordions, so read the link from the markup.
    const footerTrack = await page.getByRole('contentinfo').locator('a', { hasText: 'Track an order' }).first().getAttribute('href')
    await expect(menu.getByRole('link', { name: 'Track an order' })).toHaveAttribute('href', footerTrack!)

    await menu.getByRole('button', { name: 'Men', exact: true }).click()
    await expect(menu.getByRole('button', { name: 'Men', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(menu.getByRole('navigation', { name: 'Men’s shop' }).getByRole('link', { name: 'Tailoring' })).toBeVisible()
    await expect(page).toHaveURL(/\/women$/)
    await expectProfessionalCopy(page)
    await axe(page)

    await menu.getByRole('button', { name: /Close/ }).click()
    await expect(menu).toBeHidden()
    await expect(menuButton).toBeFocused()

    // A link to the page already shown closes the menu too.
    await menuButton.click()
    await expect(menu).toBeVisible()
    await menu.getByRole('link', { name: 'monocuff, home' }).click()
    await expect(menu).toBeHidden()
    await expect(page).toHaveURL(/\/women$/)
  })
})

test.describe('bag', () => {
  test('an empty bag page offers new arrivals and the wishlist', async ({ page }) => {
    await page.goto('/bag')
    await expect(page.getByRole('heading', { level: 1, name: 'Your bag' })).toBeVisible()
    await expect(page.getByRole('main').getByText('Your bag is empty.')).toBeVisible()
    await expect(page.getByRole('main').getByRole('link', { name: 'Shop women’s new in' })).toHaveAttribute('href', '/women/new-in')
    await expect(page.getByRole('main').getByRole('link', { name: 'View your wishlist' })).toBeVisible()
    await expectProfessionalCopy(page)
    await axe(page)
  })

  test('the drawer edits the bag and confirms each change inside itself', async ({ page }) => {
    test.skip(isPhone(page), 'On phones Bag (n) opens the full-page bag')
    await sessionWithBag(page)
    await page.goto('/women', { waitUntil: 'networkidle' })
    await page.getByRole('link', { name: 'Bag, 2 items' }).click()
    const drawer = page.getByRole('dialog', { name: 'Your bag' })
    await expect(drawer).toBeVisible()
    await expect(drawer.getByText('Includes GST of ₹13,469')).toBeVisible()
    await expect(drawer.getByRole('link', { name: 'Go to checkout' })).toHaveAttribute('href', '/checkout')
    await expect(drawer.getByRole('link', { name: 'Pay with UPI' })).toBeVisible()

    await drawer.getByRole('button', { name: 'Increase quantity of the Ink Coat' }).click()
    await expect(drawer.getByText('Quantity of the Ink Coat: 2')).toBeAttached()
    await expect(drawer.getByText('₹1,37,000')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Bag, 3 items' })).toBeAttached()

    await drawer.getByRole('button', { name: 'Remove the Bias Slip' }).click()
    await expect(drawer.getByText('The Bias Slip has been removed from your bag.')).toBeVisible()
    await drawer.getByRole('button', { name: /^Undo/ }).click()
    await expect(drawer.getByText('The Bias Slip is back in your bag.')).toBeVisible()
    await expect(drawer.getByRole('link', { name: /The Bias Slip/ })).toBeVisible()
    await expectProfessionalCopy(page)
    await axe(page)

    await page.keyboard.press('Escape')
    await expect(drawer).toBeHidden()
  })

  test('the full-page bag lists the items with the order summary', async ({ page }) => {
    await sessionWithBag(page)
    if (isPhone(page)) {
      // On phones Bag (n) in the header opens this page rather than the drawer.
      await page.goto('/women', { waitUntil: 'networkidle' })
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
    await expect(page.getByText('₹88,300').first()).toBeVisible()

    await items.getByRole('button', { name: 'Move to wishlist: the Bias Slip' }).click()
    await expect(page.getByText('The Bias Slip is now in your wishlist.')).toBeVisible()
    await expect(items.getByRole('listitem')).toHaveCount(1)
    await expect(page.getByRole('heading', { level: 1, name: 'Your bag (1)' })).toBeVisible()
    await expectProfessionalCopy(page)
  })
})

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false })

  test('the Women / Men switch, the search control and Bag (n) still lead somewhere', async ({ page }) => {
    await page.goto('/women')
    const header = page.getByRole('banner')
    await header.getByRole('button', { name: 'Men', exact: true }).click()
    await expect(page).toHaveURL(/\/men\??$/)
    await expect(page.getByRole('banner').getByRole('button', { name: 'Men', exact: true })).toHaveAttribute('aria-pressed', 'true')

    await page.getByRole('banner').getByRole('button', { name: 'Search' }).click()
    await expect(page).toHaveURL(/\/search\??$/)

    await page.goto('/women')
    await page.getByRole('banner').getByRole('link', { name: /^Bag/ }).click()
    await expect(page).toHaveURL(/\/bag$/)
  })

  test('the full-page bag lists the items; the newsletter waits for JavaScript rather than sending the address in the URL', async ({ page }) => {
    await sessionWithBag(page)
    await page.goto('/women')
    // The count streams in after the page's static shell, so without JavaScript it reads "Bag".
    await page.getByRole('banner').getByRole('link', { name: /^Bag/ }).click()
    await expect(page).toHaveURL(/\/bag$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Your bag (2)' })).toBeVisible()
    await expect(page.getByRole('list', { name: 'Items in your bag' }).getByRole('listitem')).toHaveCount(2)
    await expect(page.getByText('₹88,300').first()).toBeVisible()
    await expect(page.getByRole('link', { name: 'Go to checkout' })).toHaveAttribute('href', '/checkout')

    await expect(page.getByRole('contentinfo').getByRole('button', { name: 'Subscribe' })).toBeDisabled()
  })
})

test.describe('footer', () => {
  test('the newsletter sign-up announces errors and success', async ({ page }) => {
    await page.goto('/women', { waitUntil: 'networkidle' })
    const footer = page.getByRole('contentinfo')
    const field = footer.getByRole('textbox', { name: 'Email address' })
    await field.fill('not-an-email')
    await footer.getByRole('button', { name: 'Subscribe' }).click()
    await expect(footer.getByRole('alert')).toHaveText('Enter an email address, for example name@example.in.')
    await expect(field).toHaveAttribute('aria-invalid', 'true')

    await field.fill(`shell-${Date.now()}@example.in`)
    await footer.getByRole('button', { name: 'Subscribe' }).click()
    await expect(footer.getByRole('status')).toHaveText('Thank you. The next letter will reach you at the start of the month.')
    await expect(field).toHaveValue('')
    await expect(footer.getByText('GSTIN 27ABCDE1234F1Z5', { exact: false })).toBeVisible()
    await expect(footer.getByRole('link', { name: 'grievance@monocuff.com' })).toHaveAttribute('href', 'mailto:grievance@monocuff.com')
  })
})

test.describe('page not found', () => {
  test('shows the shop header and footer once around the 404 body', async ({ page }) => {
    // An address that matches no route at all: a real 404 status.
    const deep = await page.goto('/women/coats-jackets/old/lookbook')
    expect(deep?.status()).toBe(404)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('We can’t find that page')
    await expect(page.getByRole('banner')).toHaveCount(1)
    await expect(page.getByRole('contentinfo')).toHaveCount(1)
    await expect(page.getByRole('main')).toHaveCount(1)
    await expect(page.getByRole('link', { name: 'Skip to content' })).toBeAttached()
    await expectProfessionalCopy(page)

    // One page serves every unknown address; once hydrated, its header follows the address shown.
    if (!isPhone(page)) {
      await page.goto('/men/old-lookbook')
      const shopFor = page.getByRole('group', { name: 'Shop for' })
      await expect(shopFor.getByRole('button', { name: 'Men', exact: true })).toHaveAttribute('aria-pressed', 'true')
      await expect(shopFor.getByRole('button', { name: 'Women', exact: true })).toHaveAttribute('aria-pressed', 'false')
      await expect(page.getByRole('navigation', { name: 'Men’s shop' })).toBeVisible()
    }

    // An unknown side (/kids) reaches the side home, which answers with the same page. With partial
    // prefetching the very first visit to an unlisted address streams from the shell, so its status
    // can be 200; Next.js marks that response noindex, and later visits get the stored 404.
    await page.goto('/the-old-autumn-lookbook')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('We can’t find that page')
    await expect(page.locator('meta[name="robots"][content*="noindex"]').first()).toBeAttached()
    await expect(page.getByRole('banner')).toHaveCount(1)
    await expect(page.getByRole('main')).toHaveCount(1)
  })
})
