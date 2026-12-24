import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from './base'
import { expectProfessionalCopy, forgetNotifyRequests, interactive, latestMessage } from './helpers'

/**
 * The product and commerce components, on their style guide page (/styleguide/commerce), which
 * composes them with the seeded catalogue and live stock: the wishlist heart, the size picker's
 * error and focus, the PIN delivery check, the gallery's enlarged view and the size guide.
 */

async function open(page: Page) {
  await page.goto('/styleguide/commerce')
  await expect(page.getByRole('heading', { level: 1, name: 'Commerce' })).toBeVisible()
}

test.describe('commerce components', () => {
  test('read as professional copy and pass an accessibility check', async ({ page }) => {
    await open(page)
    await expect(page).toHaveTitle('Commerce components | Stitchford')
    await expectProfessionalCopy(page)
    // A title streams in just after a client-side navigation: check the page once it has settled.
    await expect(page).not.toHaveTitle('')
    // @axe-core/playwright types its Page against an older Playwright; the object is the same.
    const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).analyze()
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
  })

  test('the wishlist heart changes at once, announces the change and can be undone', async ({ page }) => {
    await open(page)
    const add = page.getByRole('button', { name: 'Add the Striped Oxford in Blue stripe to your wishlist' }).first()
    await expect(add).toHaveAttribute('aria-pressed', 'false')
    await add.click()

    const remove = page.getByRole('button', { name: 'Remove the Striped Oxford in Blue stripe from your wishlist' }).first()
    await expect(remove).toHaveAttribute('aria-pressed', 'true')
    const toasts = page.getByRole('region', { name: 'Notifications' })
    await expect(toasts.getByText('Added to your wishlist')).toBeVisible()
    await expect(toasts.getByText('The Striped Oxford')).toBeVisible()
    await expect(page.getByRole('status').filter({ hasText: 'Added to your wishlist. The Striped Oxford in Blue stripe' })).toHaveCount(1)
    // Every heart for the same product agrees.
    for (const heart of await page.getByRole('button', { name: /the Striped Oxford in Blue stripe (to|from) your wishlist/ }).all()) {
      await expect(heart).toHaveAttribute('aria-pressed', 'true')
    }

    await toasts.getByRole('button', { name: 'Undo' }).click()
    await expect(page.getByRole('button', { name: 'Add the Striped Oxford in Blue stripe to your wishlist' }).first()).toHaveAttribute('aria-pressed', 'false')
    await expect(toasts.getByText('Removed from your wishlist')).toBeVisible()

    // The buy box button shows the same state in words.
    const section = page.locator('#wishlist')
    await section.getByRole('button', { name: 'Add to wishlist' }).click()
    await expect(section.getByRole('button', { name: 'In your wishlist' })).toHaveAttribute('aria-pressed', 'true')
    await expect(toasts.getByText('The Cuban Collar Shirt')).toBeVisible()
  })

  test('Add to bag without a size says so by the sizes and moves focus to them', async ({ page }) => {
    await open(page)
    const box = page.locator('#product')
    await box.getByRole('button', { name: 'Add to bag' }).click()

    await expect(box.getByRole('alert')).toHaveText('Please choose a size.')
    await expect(box.getByRole('button', { name: 'S', exact: true })).toBeFocused()
    await expect(box.getByRole('group', { name: 'Size' })).toBeVisible()

    // A sold-out size cannot be added; it offers Notify me instead (the Oxford Shirt in white, 3XL).
    await box.getByRole('button', { name: '3XL Sold out' }).click()
    await expect(box.getByRole('group', { name: 'Size: 3XL' })).toBeVisible()
    await expect(box.getByRole('textbox', { name: 'Email address or mobile number' })).toBeVisible()
    await box.getByRole('button', { name: 'Add to bag' }).click()
    await expect(box.getByRole('alert')).toHaveText('Sold out. Please choose another size.')

    await box.getByRole('button', { name: 'S', exact: true }).click()
    await expect(box.getByRole('button', { name: 'S', exact: true })).toHaveAttribute('aria-pressed', 'true')
    // The size in Indian terms: the chest it fits, in inches and centimetres.
    await expect(box.getByText('S (38) fits a chest of 36½ to 38 in (93 to 97 cm).')).toBeVisible()
    await expect(box.getByRole('alert')).toHaveCount(0)
    await box.getByRole('button', { name: 'Add to bag' }).click()
    await expect(box.getByRole('status').filter({ hasText: 'Added to your bag: White, size S.' })).toBeVisible()
  })

  test('the PIN check gives dates for 400050, refuses 12345 and remembers the PIN', async ({ page }) => {
    await open(page)
    const section = page.locator('#pin-check')
    const pin = section.getByLabel('PIN code')
    const check = section.getByRole('button', { name: 'Check' })

    // Until one is checked, the PIN code of a saved address is looked up as the page opens.
    const known = page.locator('#pin-known')
    await expect(known.getByText('Delivering to 110017, New Delhi', { exact: true })).toBeVisible()

    await pin.fill('12345')
    await check.click()
    await expect(section.getByRole('alert')).toHaveText('Enter a 6-digit PIN code, for example 400050.')
    await expect(pin).toBeFocused()
    await expect(pin).toHaveAttribute('aria-invalid', 'true')

    // Only digits are kept, and only six of them.
    await pin.fill('400 0509')
    await expect(pin).toHaveValue('400050')
    await pin.press('Enter')
    await expect(section.getByText('Delivering to 400050, Mumbai', { exact: true })).toBeVisible()
    await expect(section.getByText(/^Arrives (Monday|Tuesday|Wednesday|Thursday|Friday|Saturday) \d{1,2} [A-Z][a-z]+\.$/)).toBeVisible()
    // Express is switched off to start with (STITCHFORD.md §5): the last line states the free-delivery rule instead.
    await expect(section.getByText('Free delivery on orders of ₹999 or more.', { exact: true })).toBeVisible()
    await expect(section).not.toContainText(/express|next[- ]day/i)
    await expect(section.getByRole('button', { name: 'Change the PIN code' })).toBeFocused()
    expect(await page.evaluate(() => window.localStorage.getItem('stitchford_pin'))).toBe('400050')

    // Next time, the remembered PIN code is checked straight away.
    await page.reload()
    await expect(page.locator('#product').getByText('Delivering to 400050, Mumbai', { exact: true })).toBeVisible()

    // Another PIN code: its own date, and the same rule.
    await section.getByRole('button', { name: 'Change the PIN code' }).click()
    await expect(section.getByLabel('PIN code')).toBeFocused()
    await section.getByLabel('PIN code').fill('403001')
    await section.getByRole('button', { name: 'Check' }).click()
    await expect(section.getByText('Delivering to 403001, Panaji', { exact: true })).toBeVisible()
    await expect(section.getByText('Free delivery on orders of ₹999 or more.', { exact: true })).toBeVisible()

    // The one checked last is used everywhere, before that of a saved address.
    await expect(known.getByText('Delivering to 403001, Panaji', { exact: true })).toBeVisible()
  })

  test('changing the PIN code can be abandoned with Esc or Cancel, back on Change', async ({ page }) => {
    await open(page)
    const section = page.locator('#pin-known')
    const change = section.getByRole('button', { name: 'Change the PIN code' })
    await change.click()
    const pin = section.getByLabel('PIN code')
    await expect(pin).toBeFocused()
    await pin.press('Escape')
    await expect(pin).toHaveCount(0)
    await expect(change).toBeFocused()
    await expect(section.getByText('Delivering to 110017, New Delhi', { exact: true })).toBeVisible()

    await change.click()
    await section.getByRole('button', { name: 'Cancel' }).click()
    await expect(change).toBeFocused()
  })

  test('the delivery check keeps its height while a saved PIN code is checked', async ({ browser, page }, testInfo) => {
    // As the server sends it, before the page is interactive: a placeholder for the promise.
    const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, baseURL } = testInfo.project.use
    const still = await browser.newContext({
      viewport,
      userAgent,
      deviceScaleFactor,
      isMobile,
      hasTouch,
      baseURL: baseURL ?? `http://localhost:${process.env.E2E_PORT ?? 3200}`,
      javaScriptEnabled: false,
    })
    const before = await still.newPage()
    await before.goto('/styleguide/commerce')
    const placeholder = await before.locator('#pin-known > *').first().boundingBox()
    await still.close()

    await open(page)
    const known = page.locator('#pin-known')
    await expect(known.getByText('Delivering to 110017, New Delhi', { exact: true })).toBeVisible()
    const promise = await known.locator('> *').first().boundingBox()
    expect(placeholder && promise ? Math.abs(promise.height - placeholder.height) : Infinity).toBeLessThanOrEqual(1)

    // Whatever the hour, and whether express is on or off: the last line's every form at its longest
    // (EXPRESS_LINE_SAMPLES in src/lib/product-display.ts, the longest weekday and month) keeps the
    // promise at the placeholder's height, so the evening's sentence moves nothing either.
    // The line is held by its element, as its words change below.
    const last = (await known.getByText('Free delivery on orders of ₹999 or more.', { exact: true }).elementHandle())!
    for (const sentence of [
      'Next-day delivery for ₹149 if you order by 1 pm.',
      'Delivery by Wednesday 30 September for ₹149.',
      'Monday delivery for ₹149 if you order by 1 pm.',
      'Express delivery is unavailable for this PIN code.',
      'Free delivery on orders of ₹999 or more.',
    ]) {
      await last.evaluate((element, text) => (element.textContent = text), sentence)
      const height = await known.locator('> *').first().evaluate((element) => element.getBoundingClientRect().height)
      expect(placeholder ? Math.abs(height - placeholder.height) : Infinity, sentence).toBeLessThanOrEqual(1)
    }
  })

  test('Notify me takes an email address and confirms in place', async ({ page }) => {
    // A first request for this address, which is confirmed by email (the other project asks too).
    await forgetNotifyRequests('ananya.rao@gmail.com')
    await open(page)
    const section = page.locator('#delivery')
    const field = section.getByRole('textbox', { name: 'Email address or mobile number' })
    await interactive(section.getByRole('button', { name: 'Notify me' }))
    await section.getByRole('button', { name: 'Notify me' }).click()
    await expect(section.getByRole('alert')).toHaveText('Enter your email address or mobile number.')
    await expect(field).toBeFocused()

    // Neither an email address nor a mobile number: the server says so by the field.
    await field.fill('ananya.rao')
    await section.getByRole('button', { name: 'Notify me' }).click()
    await expect(section.getByRole('alert')).toHaveText('Enter an email address or a 10-digit mobile number.')
    await expect(field).toBeFocused()
    await expect(field).toHaveAttribute('aria-invalid', 'true')

    await field.fill('ananya.rao@gmail.com')
    await section.getByRole('button', { name: 'Notify me' }).click()
    await expect(section.locator('p').filter({ hasText: 'Thank you. We will email you when size L is back in stock.' })).toBeFocused()
    await expect(field).toHaveCount(0)
    // The email names the shirt, its colour (the shirt comes in four) and the size, in a sentence,
    // and ends with how to reach customer care.
    const message = await latestMessage('ananya.rao@gmail.com', 'notify-me')
    expect(message.subject).toBe('Your back-in-stock request for the Oxford Shirt in White, size L')
    expect(message.body.split('\n\n')[0]).toBe('Thank you for your request. We will notify you when the Oxford Shirt in White, size L, is back in stock at Stitchford.')
    expect(message.body).toMatch(/\n\nStitchford customer care$/)
  })

  test('the size finder recommends a size in stock and chooses it in the buy box', async ({ page }) => {
    await open(page)
    const box = page.locator('#product')
    await box.getByRole('button', { name: 'Size guide', exact: true }).click()
    const guide = page.getByRole('dialog', { name: 'Size guide' })
    await expect(guide.getByRole('heading', { name: 'Find your size' })).toBeVisible()
    // A shirt ends well above the knee, so the finder does not ask for a height.
    await expect(guide.getByLabel('Your height')).toHaveCount(0)
    const usual = guide.getByRole('group', { name: 'Your usual size' })
    const fit = guide.getByRole('group', { name: 'Preferred fit' })
    // No size chosen and no model: the middle of the six to start.
    await expect(usual.getByRole('button', { name: 'L 42' })).toHaveAttribute('aria-pressed', 'true')
    await expect(fit.getByRole('button', { name: 'Regular' })).toHaveAttribute('aria-pressed', 'true')
    await expect(guide.getByRole('status')).toContainText('We recommend size L.')

    // XXL for a relaxed fit would be 3XL, which is sold out in white.
    await usual.getByRole('button', { name: 'XXL 46' }).click()
    await fit.getByRole('button', { name: 'Relaxed' }).click()
    await expect(guide.getByRole('status')).toContainText('Size 3XL is sold out, so we recommend size XXL for a slightly closer fit.')

    await guide.getByRole('button', { name: 'Choose size XXL' }).click()
    await expect(guide).toBeHidden()
    await expect(box.getByRole('button', { name: /^XXL\b/ })).toHaveAttribute('aria-pressed', 'true')
    await expect(box.getByRole('group', { name: 'Size: XXL' })).toBeVisible()

    // For a slim fit, one size down; the guide opened again keeps the usual size, not the size chosen from it.
    await box.getByRole('button', { name: 'Size guide', exact: true }).click()
    await fit.getByRole('button', { name: 'Slim' }).click()
    await guide.getByRole('button', { name: 'Choose size XL', exact: true }).click()
    await box.getByRole('button', { name: 'Size guide', exact: true }).click()
    await expect(usual.getByRole('button', { name: 'XXL 46' })).toHaveAttribute('aria-pressed', 'true')
    await expect(guide.getByRole('status')).toContainText('We recommend size XL.')

    // One who wears 3XL is told that it is sold out, never sent to a smaller size, and can ask to be notified.
    await usual.getByRole('button', { name: '3XL 48' }).click()
    await fit.getByRole('button', { name: 'Regular' }).click()
    await expect(guide.getByRole('status')).toContainText('We recommend size 3XL, which is currently sold out in this colour.')
    await guide.getByRole('button', { name: 'Choose size 3XL' }).click()
    await expect(guide).toBeHidden()
    await expect(box.getByRole('textbox', { name: 'Email address or mobile number' })).toBeVisible()
  })

  test('a photograph opens enlarged, moves with the arrow keys and closes with Esc', async ({ page }) => {
    await open(page)
    // The Oxford Shirt in white, the colour the page opens in: front, back, collar and cuff.
    const first = page.getByRole('button', { name: /^Enlarge image 1 of 4/ }).first()
    await first.click()

    const dialog = page.getByRole('dialog', { name: 'Images of the Oxford Shirt' })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByText('Image 1 of 4', { exact: true })).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused()
    await expect(dialog.getByRole('img')).toHaveAttribute('alt', /The Oxford Shirt in white, laid flat, seen from the front/)

    await page.keyboard.press('ArrowRight')
    await expect(dialog.getByText('Image 2 of 4', { exact: true })).toBeVisible()
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('ArrowLeft')
    // The last frame is the technical drawing, named as such rather than counted among the images.
    await expect(dialog.getByText('Technical drawing', { exact: true })).toBeVisible()

    // Focus stays inside while it is open.
    for (let i = 0; i < 4; i++) await page.keyboard.press('Tab')
    expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true)

    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('button', { name: /^Enlarge the technical drawing/ }).first()).toBeFocused()
  })

  test('a photograph enlarged with two fingers is moved about with one; back at its size, a swipe brings the next', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone', 'Fingers need the phone')
    await open(page)
    await page.getByRole('button', { name: /^Enlarge image 1 of 4/ }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Images of the Oxford Shirt' })
    await expect(dialog.getByText('Image 1 of 4', { exact: true })).toBeVisible()
    const fingers = await page.context().newCDPSession(page)
    const toTheLeft = async () => {
      await fingers.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 300, y: 400 }] })
      for (const x of [270, 240, 210, 180]) await fingers.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: 400 }] })
      await fingers.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    }
    const view = () => page.evaluate(() => ({ scale: visualViewport!.scale, left: visualViewport!.offsetLeft }))

    await fingers.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2.5 })
    await expect.poll(async () => (await view()).scale).toBeCloseTo(2.5)
    await toTheLeft()
    await expect.poll(async () => (await view()).left).toBeGreaterThan(20)
    await expect(dialog.getByText('Image 1 of 4', { exact: true })).toBeVisible()

    await fingers.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 })
    await expect.poll(async () => (await view()).scale).toBe(1)
    await toTheLeft()
    await expect(dialog.getByText('Image 2 of 4', { exact: true })).toBeVisible()
  })

  test('the photograph swiped to stays as the customer comes back to the shop’s tab', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone', 'One photograph at a time is the phone layout')
    await open(page)
    const gallery = page.getByRole('region', { name: 'Images of the Oxford Shirt', exact: true })
    const first = gallery.getByRole('button', { name: /^Enlarge image 1 of 4/ })
    await first.click()
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
    await expect(first).toBeFocused()
    const onView = () => first.evaluate((frame) => {
      const track = frame.closest('figure')!.parentElement!
      return Math.round(track.scrollLeft / track.clientWidth) + 1
    })
    await first.evaluate((frame) => {
      const track = frame.closest('figure')!.parentElement!
      track.scrollTo({ left: 2 * track.clientWidth, behavior: 'instant' })
    })
    await expect.poll(onView).toBe(3)
    // As a browser does when another tab is opened and closed: the photograph keeps its place in the page and gets the focus again.
    await first.evaluate((frame) => {
      frame.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
      frame.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    })
    await expect(gallery.getByText('3 of 4', { exact: true })).toBeVisible()
    expect(await onView()).toBe(3)
    // Moved to from the keyboard, it is brought into view.
    await page.keyboard.press('Tab')
    await expect.poll(onView).toBe(2)
  })

  test('on a phone, the thumbnails move the photograph and the position is read out', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone', 'The thumbnails are the phone layout')
    await open(page)
    const gallery = page.getByRole('region', { name: 'Images of the Oxford Shirt', exact: true })
    const thumbs = gallery.getByRole('group', { name: 'Images' })
    await expect(thumbs.getByRole('button', { name: 'Image 1 of 4' })).toHaveAttribute('aria-current', 'true')
    // The position sits inside the photograph's lower corner, clear of the caption under it. Both are
    // measured at once: the examples above the gallery may still be settling.
    const position = (await gallery.getByText(/^1\s*of\s*4$/).elementHandle())!
    const inside = await gallery.getByRole('button', { name: /^Enlarge image 1 of 4/ }).evaluate((photo, label) => {
      const [outer, inner] = [photo.getBoundingClientRect(), label.getBoundingClientRect()]
      return { fromTop: inner.top - outer.top, fromBottom: outer.bottom - inner.bottom }
    }, position)
    expect(inside.fromTop).toBeGreaterThan(0)
    expect(inside.fromBottom).toBeGreaterThanOrEqual(4)
    await thumbs.getByRole('button', { name: 'Image 3 of 4' }).click()
    await expect(thumbs.getByRole('button', { name: 'Image 3 of 4' })).toHaveAttribute('aria-current', 'true')
    await expect(gallery.getByText('Image 3 of 4', { exact: true }).last()).toBeAttached()
    await expect(gallery.getByText(/^3\s*of\s*4$/)).toBeVisible()
  })

  test('the size guide shows the chart in inches or centimetres and closes with Esc', async ({ page }) => {
    await open(page)
    const trigger = page.getByRole('button', { name: 'Oxford shirt, size S marked' })
    await interactive(trigger)
    await trigger.click()
    const guide = page.getByRole('dialog', { name: 'Size guide' })
    await expect(guide).toBeVisible()
    await expect(guide.getByText('The Oxford Shirt', { exact: true })).toBeVisible()
    // Inches first, as shirts are sized in India.
    const inches = guide.getByRole('table', { name: 'All measurements in inches' })
    await expect(inches.getByRole('columnheader', { name: 'Indian size' })).toBeVisible()
    await expect(inches.getByRole('row', { name: /^S \(your size\)/ })).toContainText('36½–38')

    await guide.getByRole('button', { name: 'cm', exact: true }).click()
    await expect(guide.getByRole('button', { name: 'cm', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(guide.getByRole('table', { name: 'All measurements in centimetres' }).getByRole('row', { name: /^S \(your size\)/ })).toContainText('93–97')
    await expect(guide.getByRole('heading', { name: 'How to measure' })).toBeVisible()
    await expect(guide.getByRole('img', { name: /Drawing of the shirt laid flat/ })).toBeVisible()

    await page.keyboard.press('Escape')
    await expect(guide).toBeHidden()
    await expect(page.getByRole('button', { name: 'Oxford shirt, size S marked' })).toBeFocused()
  })
})
