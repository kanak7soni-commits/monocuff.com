import { expect, test, type Page } from './base'
import { interactive } from './helpers'
import { addToBag, main } from './office'

/*
 * A window of the shop left open as its page is left: with Back, which on a phone is how a window is put away, or by a
 * link inside it. The router keeps the page as it was, to show it at once the next time; the window is not open again
 * then, and whatever page comes next answers and scrolls.
 */

const isPhone = (page: Page) => page.viewportSize()!.width < 768
const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { level: 1, name }).filter({ visible: true })
const inHeader = (page: Page, name: RegExp) => page.getByRole('banner').getByRole('button', { name }).filter({ visible: true }).first()

/** Names every window that opens from here on, also one that is gone again in a moment. */
async function watchWindows(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const opened: string[] = []
    const { showModal } = HTMLDialogElement.prototype
    HTMLDialogElement.prototype.showModal = function () {
      opened.push(this.getAttribute('aria-label') ?? this.querySelector('h2')?.textContent ?? 'a window')
      showModal.call(this)
    }
    Object.assign(window, { opened })
  })
  return () => page.evaluate(() => (window as unknown as { opened: string[] }).opened)
}

/** Nothing lies over the page, and it scrolls. */
async function isFree(page: Page) {
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).overflow)).not.toContain('hidden')
}

test('the bag is closed behind whoever goes to checkout, there and back', async ({ page }) => {
  const bag = await addToBag(page, 'the-linen-shirt', 'M')
  await bag.getByRole('link', { name: 'Go to checkout' }).click()
  await expect(heading(page, 'Checkout')).toBeVisible()
  await isFree(page)

  const opened = await watchWindows(page)
  await page.goBack()
  await expect(heading(page, /^The Linen Shirt/)).toBeVisible()
  await isFree(page)
  await page.goForward()
  await expect(heading(page, 'Checkout')).toBeVisible()
  await page.getByRole('banner').getByRole('link', { name: /home/ }).first().click()
  await expect(main(page).getByRole('heading', { level: 1 }).filter({ visible: true })).not.toHaveText('Checkout')
  await isFree(page)
  expect(await opened()).toEqual([])
})

test('the checkout scrolls and answers after Back from a search, and the search is closed on the way forward', async ({ page }) => {
  await addToBag(page, 'the-linen-shirt', 'M')
  await page.goto('/checkout')
  await page.getByRole('banner').getByRole('link', { name: /home/ }).first().click()
  await expect(heading(page, 'Checkout')).toHaveCount(0)
  const search = inHeader(page, /^Search/)
  await interactive(search)
  await search.click()
  await expect(page.getByRole('dialog', { name: 'Search' })).toBeVisible()

  await page.goBack()
  await expect(heading(page, 'Checkout')).toBeVisible()
  await isFree(page)
  await page.mouse.move(200, 400)
  await page.evaluate(() => window.scrollTo(0, 400))
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300)

  const opened = await watchWindows(page)
  await page.goForward()
  await expect(heading(page, 'Checkout')).toHaveCount(0)
  await isFree(page)
  expect(await opened()).toEqual([])
  // And it opens as it did.
  await search.click()
  await expect(page.getByRole('dialog', { name: 'Search' })).toBeVisible()
  await page.keyboard.press('Escape')
  await isFree(page)
})

test('a size guide put away with Back is closed as the shirt is opened next', async ({ page }) => {
  await page.goto('/men/oxford-shirts')
  const card = main(page).locator('article a[href^="/products/"]').filter({ visible: true }).first()
  await interactive(card)
  await card.click()
  await expect(heading(page, 'Oxford shirts')).toHaveCount(0)
  const guide = main(page).getByRole('button', { name: /size guide/i }).filter({ visible: true }).first()
  await interactive(guide)
  await guide.click()
  await expect(page.getByRole('dialog', { name: 'Size guide' })).toBeVisible()

  await page.goBack()
  await expect(heading(page, 'Oxford shirts')).toBeVisible()
  await isFree(page)
  const opened = await watchWindows(page)
  await page.goForward()
  await expect(guide).toBeVisible()
  await isFree(page)
  await guide.click()
  await expect(page.getByRole('dialog', { name: 'Size guide' })).toBeVisible()
  await page.goBack()
  await expect(heading(page, 'Oxford shirts')).toBeVisible()
  await card.click()
  await expect(guide).toBeVisible()
  await isFree(page)
  // Opened once by the press above, and not for a moment either as its page was shown again.
  expect(await opened()).toEqual(['Size guide'])
  await guide.click()
  await expect(page.getByRole('dialog', { name: 'Size guide' })).toBeVisible()
})

for (const visit of ['on the first visit', 'though it was left open the visit before'])
  test(`a size guide opened before the live stock has come stays open on a slow phone, ${visit}`, async ({ page }) => {
    await page.goto('/men/oxford-shirts')
    const card = main(page).locator('article a[href^="/products/"]').filter({ visible: true }).first()
    const guide = main(page).getByRole('button', { name: /size guide/i }).filter({ visible: true }).first()
    const window = page.getByRole('dialog', { name: 'Size guide' })
    await interactive(card)
    if (visit !== 'on the first visit') {
      await card.click()
      await expect(heading(page, 'Oxford shirts')).toHaveCount(0)
      await interactive(guide)
      await guide.click()
      await expect(window).toBeVisible()
      await page.goBack()
      await expect(heading(page, 'Oxford shirts')).toBeVisible()
    }

    // A slow connection: the answer with the live stock is on its way as the guide is opened.
    let comes = () => {}
    const held = new Promise<void>((resolve) => (comes = resolve))
    await page.route(/[?&]_rsc=/, async (route) => {
      const asks = route.request().headers()
      if (!asks['next-router-prefetch'] && !asks['next-router-segment-prefetch']) await held
      await route.continue().catch(() => {})
    })
    const answer = page.waitForResponse((response) => /[?&]_rsc=/.test(response.url()) && !response.request().headers()['next-router-prefetch'] && !response.request().headers()['next-router-segment-prefetch'])
    await card.click()
    await expect(guide).toBeVisible()
    await isFree(page)
    await guide.click()
    await expect(window).toBeVisible()
    // The first buy box is measured once more as it is taken off the page.
    const processor = await page.context().newCDPSession(page)
    await processor.send('Emulation.setCPUThrottlingRate', { rate: 6 })
    comes()
    await (await answer).finished()
    // The buy box is drawn with it, and one that closed its guide would have done so at once.
    await page.waitForTimeout(4000)
    await processor.send('Emulation.setCPUThrottlingRate', { rate: 1 })
    await expect(window).toBeVisible()
    await expect(window).toHaveCount(1)
    await window.getByRole('button', { name: 'Close the size guide' }).click()
    await isFree(page)
  })

test('Back from one search to another puts away the window that is open', async ({ page }) => {
  await page.goto('/search?q=linen')
  const search = inHeader(page, /^Search/)
  const dialog = page.getByRole('dialog', { name: 'Search' })
  await interactive(search)
  await search.click()
  await dialog.getByRole('searchbox').fill('oxford')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/q=oxford/)
  await isFree(page)
  await search.click()
  await expect(dialog).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(/q=linen/)
  await isFree(page)
  // Open again with a press, as always.
  await search.click()
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await isFree(page)

  // So with the menu of a phone, and with the bag.
  await page.goForward()
  await expect(page).toHaveURL(/q=oxford/)
  if (isPhone(page)) await inHeader(page, /^Menu/).click()
  else await page.getByRole('banner').getByRole('link', { name: /^Bag/ }).filter({ visible: true }).first().click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(/q=linen/)
  await isFree(page)
})

test('the sign-in form of the header goes with the page', async ({ page }) => {
  test.skip(isPhone(page), 'a phone signs in on a page of its own')
  await page.goto('/men/oxford-shirts')
  const card = main(page).locator('article a[href^="/products/"]').first()
  await interactive(card)
  await card.click()
  await expect(heading(page, 'Oxford shirts')).toHaveCount(0)
  await inHeader(page, /^Account/).click()
  await expect(page.getByRole('dialog', { name: 'Sign in or create an account' })).toBeVisible()
  await page.goBack()
  await expect(heading(page, 'Oxford shirts')).toBeVisible()
  await isFree(page)
})
