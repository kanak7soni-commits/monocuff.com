import { expect, test, type Locator, type Page } from './base'
import { deliveredOrder, newCustomer } from './customers'
import { cutFrames, forgetSignInCodeLimits, interactive, latestCode, listenTo } from './helpers'
import { addToBag, db, fillCheckout, main, openCheckout, openOffice, placeInCash, toast } from './office'

/*
 * The shop and the office used with the keyboard alone. After every step the focus is where the customer or the
 * colleague was (src/ui/keep-focus.ts), never at the top of the page, and what a screen reader has to tell is told:
 * the page that was opened, the results of a search, a refusal that comes after its dialog was closed.
 */

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768
const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { level: 1, name })
/** The focus is on something of the page's own part, so the next Tab goes on from there. */
const hasPlace = (page: Page) => expect.poll(() => page.evaluate(() => document.activeElement?.closest('main') !== null)).toBe(true)

/**
 * A press that waits until the page answers to it. The control is reached with Tab, as somebody reaches it: Enter alone,
 * pressed on after another button, is not meant for this one (src/ui/steady-press.ts).
 */
async function press(control: Locator, key = 'Enter') {
  await interactive(control)
  await control.press('Shift+Tab')
  await control.page().keyboard.press('Tab')
  await expect(control).toBeFocused()
  await control.press(key)
}

/** Enter pressed on, as somebody does who sees no answer yet, or has not seen that it is there. */
async function pressOn(page: Page, times: number, every = 300) {
  for (let i = 0; i < times; i++) {
    await page.keyboard.press('Enter')
    await page.waitForTimeout(every)
  }
}

/** The office takes this long to answer what is sent from this page. */
async function answerAfter(page: Page, time: number) {
  await page.route('**/admin/**', async (route) => {
    if (route.request().method() === 'POST') await new Promise((done) => setTimeout(done, time))
    await route.fallback()
  })
}

test.describe('The shop', () => {
  test('a page opened from a card or from the footer begins at its heading, and Back returns to the card', async ({ page }) => {
    await page.goto('/men/oxford-shirts')
    const card = main(page).getByRole('link', { name: /The Oxford Shirt in Oxford cotton/ })
    await press(card)
    await expect(heading(page, /^The Oxford Shirt/)).toBeFocused()
    await page.keyboard.press('Tab')
    await hasPlace(page)

    await page.goBack()
    await expect(card).toBeFocused()

    // A link at the foot of the page: the new page is shown from its beginning, and the focus is there too.
    await press(main(page).getByRole('link', { name: /^The Everyday Oxford/ }).last())
    await expect(heading(page, /^The Everyday Oxford/)).toBeFocused()
    const footer = page.getByRole('contentinfo')
    // By touch: Enter so soon after the page has moved the focus is taken for the press that opened the page (steady-press.ts).
    if (isPhone(page)) await footer.locator('summary', { hasText: 'Customer care' }).click()
    await press(footer.getByRole('link', { name: 'Contact us' }).filter({ visible: true }).first())
    await expect(heading(page, 'Contact us')).toBeFocused()
    await expect(heading(page, 'Contact us')).toBeInViewport()
  })

  test('a link of the header names the page it has opened, and a search what it has found', async ({ page }) => {
    const heard = await listenTo(page)
    if (!isPhone(page)) {
      await page.goto('/')
      const link = page.getByRole('banner').getByRole('link', { name: 'Sale', exact: true })
      await press(link)
      await expect.poll(() => heard).toContain('Sale')
      await expect(link).toBeFocused()
    }
    await page.goto('/search?q=linen')
    await expect(heading(page, 'Results for “linen”')).toBeVisible()
    await press(page.getByRole('banner').getByRole('button', { name: /^Search/ }).first())
    const search = page.getByRole('dialog')
    await search.getByRole('searchbox').fill('denim')
    await page.keyboard.press('Enter')
    await expect.poll(() => heard).toContain('Results for “denim”')
    await expect(search).toBeHidden()
  })

  test('an item opened from the bag is named once the bag has gone, and the checkout by its title once', async ({ page }) => {
    await addToBag(page, 'the-linen-shirt', 'M')
    await page.goto('/men/oxford-shirts')
    const heard = await listenTo(page)
    await press(page.getByRole('banner').getByRole('link', { name: /^Bag/ }).filter({ visible: true }).first())
    if (isPhone(page)) {
      // On a phone the header's Bag is the bag's own page.
      await expect(heading(page, 'Bag')).toBeVisible()
      await press(main(page).getByRole('link', { name: 'The Linen Shirt' }).filter({ visible: true }).first())
    } else {
      const bag = page.getByRole('dialog')
      await press(bag.getByRole('link', { name: 'The Linen Shirt' }).first())
      await expect(bag).toBeHidden()
      await expect.poll(() => heard.join('. ')).toContain('The Linen Shirt in')
    }
    await expect(heading(page, /^The Linen Shirt/)).toBeVisible()

    // The checkout is drawn twice, first as a sketch of itself. Its title is read out once.
    await page.goto('/bag')
    await page.evaluate(() => {
      const titles: string[] = []
      document.addEventListener('focusin', ({ target }) => target instanceof HTMLHeadingElement && titles.push(target.innerText))
      Object.assign(window, { titles })
    })
    await press(main(page).getByRole('link', { name: 'Go to checkout' }).filter({ visible: true }).first())
    await expect(heading(page, 'Checkout')).toBeFocused()
    await expect(main(page).getByLabel('Full name')).toBeVisible()
    await page.waitForTimeout(600)
    expect(await page.evaluate(() => (window as unknown as { titles: string[] }).titles)).toEqual(['Checkout'])
  })

  test('Tab goes on from the words that were pressed, and “Skip to content” goes past the header', async ({ page }) => {
    for (const address of ['/journal/how-a-shirt-should-fit', '/about']) {
      await page.goto(address)
      await expect(main(page).getByRole('heading', { level: 1 })).toBeVisible()
      const words = main(page).locator('p').filter({ visible: true, hasText: /.{100,}/ }).nth(1)
      await words.click({ position: { x: 4, y: 8 } })
      await page.keyboard.press('Tab')
      expect(await words.evaluate((p) => Boolean(p.compareDocumentPosition(document.activeElement!) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true)
    }

    await page.reload()
    const skip = page.getByRole('link', { name: 'Skip to content' })
    await interactive(skip)
    await page.keyboard.press('Tab')
    await expect(skip).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(main(page)).toBeFocused()
    await page.keyboard.press('Tab')
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest('main')) && document.activeElement?.tagName !== 'MAIN')).toBe(true)
  })

  test('the frame that shows where one is is whole, in parts that scroll too', async ({ page }) => {
    if (isPhone(page)) {
      // The small photographs beside the large one.
      await page.goto('/products/the-oxford-shirt')
      const strip = main(page).getByRole('group', { name: 'Images' })
      await expect(strip.getByRole('button').nth(4)).toBeAttached()
      expect(await cutFrames(strip)).toEqual([])
      // The table of the photographs' authors.
      await page.goto('/credits')
      const tables = main(page).locator('[role="region"]:has(table)')
      await expect(tables.first()).toBeVisible()
      for (const table of await tables.all()) expect(await cutFrames(table)).toEqual([])
      return
    }
    // The menu beside a help page, the list under Sort, and the columns beside the bag and the checkout.
    await page.goto('/legal/terms')
    await expect(main(page).getByRole('navigation', { name: 'On this page' }).getByRole('link').nth(4)).toBeAttached()
    expect(await cutFrames(main(page).getByRole('navigation', { name: 'On this page' }).locator('xpath=..'))).toEqual([])

    await page.goto('/men/oxford-shirts')
    await main(page).locator('summary').filter({ hasText: /^Sort/ }).click()
    await expect(main(page).getByRole('list', { name: 'Sort by' }).getByRole('link').first()).toBeVisible()
    expect(await cutFrames(main(page).getByRole('list', { name: 'Sort by' }))).toEqual([])

    await addToBag(page, 'the-oxford-shirt', 'M')
    await page.goto('/bag')
    const pay = main(page).getByRole('link', { name: 'Go to checkout' })
    await expect(pay).toBeVisible()
    expect(await cutFrames(pay.locator('xpath=ancestor::div[contains(@class, "secondary")]'))).toEqual([])

    await openCheckout(page)
    const column = page.getByRole('complementary', { name: 'Your order' })
    await expect(column.getByRole('button').first()).toBeVisible()
    expect(await cutFrames(column)).toEqual([])
  })

  test('Back returns to the link that was followed, also where something was done on the page before', async ({ page }) => {
    for (const slug of ['the-linen-shirt', 'the-oxford-shirt', 'the-denim-shirt']) {
      await page.goto(`/products/${slug}`)
      const heart = main(page).getByRole('button', { name: /wishlist/i }).filter({ visible: true }).first()
      await interactive(heart)
      await heart.click()
      await expect(toast(page, 'Added to your wishlist')).toBeVisible()
    }
    await page.goto('/wishlist')
    const remove = main(page).getByRole('button', { name: /^Remove the Oxford Shirt/ }).filter({ visible: true })
    await interactive(remove)
    await remove.click()
    await expect(main(page).locator('p').filter({ hasText: 'has been removed from your wishlist.' })).toBeFocused()
    const card = main(page).getByRole('link', { name: 'The Linen Shirt' }).filter({ visible: true }).first()
    await press(card)
    await expect(heading(page, /^The Linen Shirt/)).toBeFocused()
    await page.goBack()
    await expect(card).toBeFocused()
  })

  test('the search shows products first, and Tab reaches them first', async ({ page }) => {
    await page.goto('/')
    await press(page.getByRole('banner').getByRole('button', { name: /^Search/ }).first())
    const search = page.getByRole('dialog')
    await search.getByRole('searchbox').fill('linen')
    await expect(search.getByRole('link', { name: /^See all \d+ results?$/ })).toBeVisible()
    const order = await search.getByRole('region').getByRole('link').evaluateAll((links) => links.filter((link) => link.getClientRects().length).map((link) => ({ text: link.textContent, top: link.getBoundingClientRect().top })))
    expect(order[0]!.text).toMatch(/^See all/)
    // On a phone everything is one under the other, in the order Tab goes through it.
    if (isPhone(page)) expect(order.map(({ top }) => top)).toEqual(order.map(({ top }) => top).sort((a, b) => a - b))
  })

  test('Enter held down on Add to bag puts one shirt in the bag', async ({ page }) => {
    await page.goto('/products/the-oxford-shirt')
    await press(page.getByRole('group', { name: /^Size/ }).getByRole('button', { name: /^M( |$)/ }))
    await expect(page.getByRole('group', { name: 'Size: M' })).toBeVisible()
    await press(main(page).getByRole('button', { name: 'Add to bag', exact: true }).first(), 'Shift')
    // A key held down is pressed again and again by the keyboard itself, about thirty times a second.
    for (let i = 0; i < 40; i++) await page.keyboard.down('Enter')
    await page.keyboard.up('Enter')
    const drawer = page.getByRole('dialog', { name: 'Added to your bag' })
    await expect(drawer).toBeVisible()
    await page.waitForLoadState('networkidle')
    await page.goto('/bag')
    await expect(main(page).getByText(/^Quantity of the Oxford Shirt in \w+: \d+$/)).toHaveText(/: 1$/)
  })

  test('signing in from the checkout leaves the customer where they were, and says that they are signed in', async ({ page }) => {
    const customer = await newCustomer()
    await addToBag(page, 'the-oxford-shirt', 'M')
    await openCheckout(page)
    await forgetSignInCodeLimits()
    await press(main(page).getByRole('button', { name: /^Sign in/ }))
    const drawer = page.getByRole('dialog', { name: /Sign in/ })
    await drawer.getByLabel('Mobile number').fill(customer.typed)
    await page.keyboard.press('Enter')
    const code = drawer.getByLabel('6-digit code')
    await expect(code).toBeVisible()
    await code.fill(await latestCode(customer.mobile))
    await drawer.getByRole('button', { name: 'Verify and sign in' }).press('Enter')
    await expect(toast(page, 'You are signed in')).toBeAttached()
    await expect(drawer).toBeHidden()
    await hasPlace(page)
  })

  test('an order placed with the keyboard opens at its thanks', async ({ page }) => {
    await addToBag(page, 'the-oxford-shirt', 'M')
    await openCheckout(page)
    await fillCheckout(page, '560001', /Bengaluru/)
    await placeInCash(page)
    await expect(heading(page, 'Thank you, Meera')).toBeFocused()
  })

  test('two sizes of a shirt have names of their own in the bag', async ({ page }) => {
    await addToBag(page, 'the-oxford-shirt', 'M')
    await addToBag(page, 'the-oxford-shirt', 'L')
    await page.goto('/bag')
    const remove = (size: string) => main(page).getByRole('button', { name: new RegExp(`^Remove the Oxford Shirt in \\w+ in size ${size} \\(\\d+\\)$`) })
    await expect(remove('M')).toHaveCount(1)
    const heard = await listenTo(page)
    await press(remove('L'))
    // The focus is on what was done, with Undo the next thing.
    await expect(main(page).locator(':focus')).toHaveText(/^The Oxford Shirt in \w+ in size L \(\d+\) (has been|was) removed from your bag/)
    await page.keyboard.press('Tab')
    await expect(main(page).getByRole('button', { name: /^Undo/ })).toBeFocused()
    // The other size is the only one now, and is called by its colour alone. Its quantity is the same, and is not read out.
    await expect(main(page).getByRole('button', { name: /^Remove the Oxford Shirt in \w+$/ })).toHaveCount(1)
    expect(heard.filter((words) => words.startsWith('Quantity of'))).toEqual([])
  })

  test('Tab passes by what a message offers, and goes on from the heading of the page', async ({ page }) => {
    await page.goto('/men/oxford-shirts')
    await press(main(page).getByRole('button', { name: /^Add the Everyday Oxford 05 .*to your wishlist$/ }))
    const undo = page.getByRole('region', { name: 'Notifications' }).getByRole('button', { name: /^Undo/ })
    await expect(undo).toBeVisible()
    // Not by Tab, which would go to Undo; and not at once, as an Enter meant for the button before would be (src/ui/steady-press.ts).
    await main(page).getByRole('link', { name: /^The Everyday Oxford 05/ }).focus()
    await page.waitForTimeout(600)
    await page.keyboard.press('Enter')
    const title = heading(page, /^The Everyday Oxford 05/)
    await expect(title).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(undo).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(title).toBeFocused()
    await page.keyboard.press('Tab')
    await hasPlace(page)
    await expect(title).not.toBeFocused()
  })

  test('a filter says how many items are left, and its panel closes behind the customer', async ({ page }) => {
    await page.goto('/men/oxford-shirts')
    if (isPhone(page)) {
      await press(main(page).getByRole('button', { name: /^Filter/ }).first())
      const sheet = page.getByRole('dialog')
      await sheet.getByRole('checkbox', { name: 'M', exact: true }).press('Space')
      await expect(sheet.getByRole('status')).toHaveText(/\d+ items?/)
      return
    }
    const panel = main(page).locator('details').filter({ has: page.locator('summary', { hasText: 'Size' }) })
    const size = panel.locator('summary')
    await expect(async () => {
      await size.press('Enter')
      await expect(panel).toHaveAttribute('open', '', { timeout: 500 })
    }).toPass()
    for (let i = 0; i < 20 && (await panel.evaluate((element) => element.contains(document.activeElement))); i++) await page.keyboard.press('Tab')
    await expect(panel).not.toHaveAttribute('open')
  })
})

test.describe('The office', () => {
  const position = (page: Page, name: string) => main(page).getByRole('button', { name })

  test('the frame round a field of a size chart or of the measurements is whole', async ({ page }) => {
    await openOffice(page, '/admin/size-guide')
    if (!isPhone(page)) {
      const chart = main(page).locator('table').first().locator('xpath=..')
      await expect(chart.getByRole('textbox').first()).toBeVisible()
      expect(await cutFrames(chart)).toEqual([])
    }
    await page.goto('/admin/products/the-oxford-shirt/details')
    const measurements = main(page).locator('table').filter({ has: page.locator('input[name^="measurements."]') }).locator('xpath=..')
    await expect(measurements.locator('input').first()).toBeVisible()
    expect(await cutFrames(measurements)).toEqual([])
  })

  test('a step finished leaves the colleague in the order, and a dialog left by Esc keeps what was typed', async ({ page }) => {
    await addToBag(page, 'the-oxford-shirt', 'M')
    await openCheckout(page)
    await fillCheckout(page, '560001', /Bengaluru/)
    const number = await placeInCash(page)
    await openOffice(page, `/admin/orders/${number}`)
    await press(position(page, 'Mark as packed'))
    await expect(toast(page, new RegExp(`${number} marked as packed`))).toBeVisible()
    await hasPlace(page)

    const cancel = position(page, 'Cancel order')
    const open = page.getByRole('dialog', { name: `Cancel order ${number}?` })
    const note = open.getByLabel(/^Note/)
    await press(cancel)
    await note.fill('The customer called.')
    await page.keyboard.press('Escape')
    await expect(open).toBeHidden()
    await expect(cancel).toBeFocused()
    await cancel.press('Enter')
    await expect(note).toHaveValue('The customer called.')
    // Left by its button, nothing is kept.
    await press(open.getByRole('button', { name: /^Keep/ }))
    await expect(open).toBeHidden()
    await press(cancel)
    await expect(note).toHaveValue('')
    await page.keyboard.press('Escape')
  })

  test('a refusal that comes after its dialog was closed is told all the same', async ({ page }) => {
    const order = await deliveredOrder(await newCustomer(), [{ slug: 'the-oxford-shirt', colour: 'White', size: 'M' }])
    await db`update orders set status = 'confirmed', payment_status = 'paid' where id = ${order.id}`
    await db`delete from shipments where order_id = ${order.id}`
    await openOffice(page, `/admin/orders/${order.number}`)
    await press(position(page, 'Put on hold'))
    const hold = page.getByRole('dialog', { name: /hold/ })
    await hold.getByRole('textbox').first().fill('The customer called.')
    await db`update orders set held_at = now(), hold_reason = 'Address to be confirmed' where id = ${order.id}`
    await page.route('**/admin/orders/**', async (route) => {
      if (route.request().method() === 'POST') await new Promise((done) => setTimeout(done, 1200))
      await route.continue()
    })
    await press(hold.locator('button[type=submit]'))
    await page.keyboard.press('Escape')
    await expect(hold).toBeHidden()
    await expect(toast(page, /hold/).last()).toBeVisible()
  })

  test('an AWB typed before the address is corrected does not stand in the way of the dispatch', async ({ page }) => {
    const { id, number } = await deliveredOrder(await newCustomer(), [{ slug: 'the-oxford-shirt', colour: 'White', size: 'M' }])
    await db`update orders set status = 'packed' where id = ${id}`
    await db`delete from shipments where order_id = ${id}`
    await openOffice(page, `/admin/orders/${number}`)
    const dispatch = position(page, 'Mark as dispatched')
    const parcel = page.getByRole('dialog', { name: 'Mark as dispatched' })
    const awb = parcel.getByLabel('AWB')
    await press(dispatch)
    await expect(awb).toBeVisible()
    await awb.fill('7731000001')
    await page.keyboard.press('Escape')
    await expect(parcel).toBeHidden()

    await press(position(page, 'Edit details'))
    const details = page.getByRole('dialog', { name: `Edit details of order ${number}` })
    await details.getByLabel('Flat, house no., building').fill('24 Lavelle Road')
    await page.keyboard.press('Enter')
    await expect(details).toBeHidden()
    await expect(main(page).getByText('24 Lavelle Road').first()).toBeVisible()

    // The label is written for the address as it is now, so the form begins again with it.
    await press(dispatch)
    await expect(awb).toHaveValue('')
    await awb.fill('7731000002')
    await page.keyboard.press('Enter')
    await expect(parcel).toBeHidden()
    expect(await db<{ status: string; awb: string }[]>`select o.status, s.awb from orders o join shipments s on s.order_id = o.id where o.id = ${id}`).toEqual([{ status: 'shipped', awb: '7731000002' }])
  })

  test('a row that is moved keeps the button pressed, and a row removed is brought back by the next Tab', async ({ page }) => {
    await openOffice(page, '/admin/categories')
    const down = position(page, 'Move Oxford shirts down')
    await press(down)
    await expect(toast(page, /^Oxford shirts moved to position 2 of \d+\.$/)).toBeVisible()
    await expect(down).toBeFocused()
    await expect(down).not.toHaveAttribute('aria-disabled')
    await press(position(page, 'Move Oxford shirts up'))
    await expect(toast(page, /^Oxford shirts moved to position 1 of \d+\.$/)).toBeVisible()
    // At the top there is no way further up: the row itself has the focus, and the next Tab goes on from it.
    await expect(position(page, 'Move Oxford shirts up')).toBeDisabled()
    await expect(main(page).getByRole('row', { name: /^Oxford shirts/ })).toBeFocused()

    await openOffice(page, '/admin/site/menus')
    const remove = position(page, 'Remove New in').first()
    await press(remove)
    await expect(toast(page, /New in removed/)).toBeVisible()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('region', { name: 'Notifications' }).getByRole('button', { name: /^Undo/ })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(remove).toBeVisible()
    await hasPlace(page)
  })

  test('a form that opens in its row has the keyboard, and gives it back to its button', async ({ page }) => {
    await openOffice(page, '/admin/products/the-oxford-shirt')
    await expect(page).toHaveTitle(/^The Oxford Shirt \|/)
    for (const name of [/^Edit White$/, /^Rename size S$/, /^Change the SKU of the Oxford Shirt in White, size S$/, /^Edit photograph 1$/]) {
      const opener = main(page).getByRole('button', { name }).first()
      await press(opener)
      await expect(opener).toBeHidden()
      expect(await page.evaluate(() => document.activeElement?.matches('input, select')), String(name)).toBe(true)
      await press(main(page).getByRole('button', { name: 'Cancel', exact: true }))
      await expect(opener).toBeFocused()
    }
  })

  test('the next page of a list begins at the list', async ({ page }) => {
    await openOffice(page, '/admin/stock')
    const heard = await listenTo(page)
    const pages = main(page).getByRole('navigation', { name: 'Pages' })
    await press(pages.getByRole('link', { name: 'Next' }))
    await expect.poll(() => heard.join('. ')).toMatch(/Page 2 of \d+/)
    await expect(main(page).locator('[data-list]')).toBeFocused()
  })

  test('a list searched or filtered says how many it has found', async ({ page }) => {
    await openOffice(page, '/admin/orders')
    const heard = await listenTo(page)
    const search = main(page).getByRole('searchbox', { name: /^Search/ })
    await interactive(search)
    await search.fill('SF-0396')
    await search.press('Enter')
    await expect(page).toHaveURL(/q=SF-0396/)
    await expect.poll(() => heard).toEqual(['1 order'])
    // Found by the same number of orders, another search is told all the same, and one that finds nothing.
    await search.fill('SF-0287')
    await search.press('Enter')
    await expect.poll(() => heard).toEqual(['1 order', '1 order'])
    await search.fill('no such order')
    await search.press('Enter')
    await expect.poll(() => heard.at(-1)).toBe('No orders found.')

    // The figures of another period, on a page without such a list.
    await openOffice(page, '/admin/sales')
    await press(main(page).getByRole('link', { name: 'Last month' }))
    await expect(page).toHaveURL(/from=/)
    await expect.poll(() => heard.at(-1)).toMatch(/^1 to \d+ \w+ \d{4}$/)
  })

  test('changes discarded at the foot of a long editor lead to its beginning, in view', async ({ page }) => {
    await openOffice(page, '/admin/site/pages/2')
    const words = main(page).getByLabel('Description for search engines', { exact: true })
    await interactive(words)
    await words.press('End')
    await page.keyboard.type(' A new sentence.')
    await press(main(page).getByRole('button', { name: 'Save draft' }))
    await expect(toast(page, /draft/).last()).toBeVisible()
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
    await press(main(page).getByRole('button', { name: 'Discard changes' }))
    await press(page.getByRole('dialog', { name: 'Discard changes?' }).getByRole('button', { name: 'Discard changes' }))
    await expect(main(page).getByRole('button', { name: 'Discard changes' })).toHaveCount(0)
    await hasPlace(page)
    await expect
      .poll(() =>
        page.evaluate(() => {
          const { top, bottom } = document.activeElement!.getBoundingClientRect()
          return top >= 0 && bottom <= innerHeight
        }),
      )
      .toBe(true)
  })

  test('a date typed without its time is asked for, and never saved as if it had been left blank', async ({ page }) => {
    await openOffice(page, '/admin/settings/status')
    await main(page).getByRole('radio', { name: /^Closed/ }).evaluate((radio: HTMLInputElement) => radio.click())
    const from = main(page).getByLabel(/^From/)
    await from.focus()
    await page.keyboard.type('28122030')
    await main(page).getByRole('button', { name: 'Save changes', exact: true }).press('Enter')
    await expect(main(page).getByRole('alert').filter({ hasText: 'Enter a valid date and time in full, or leave the field blank.' })).toBeVisible()
    await expect(from).toBeFocused()
    const [status] = await db<{ mode: string }[]>`select published ->> 'mode' as mode from site_documents where key = 'settings.status'`
    expect(status!.mode).toBe('open')
  })

  test('a row that is added is ready to be typed in', async ({ page }) => {
    await openOffice(page, '/admin/settings/delivery')
    await press(position(page, 'Add a holiday'))
    await page.keyboard.type('New Year')
    expect(await page.evaluate(() => (document.activeElement as HTMLInputElement).value)).toBe('New Year')
  })
})

/*
 * A step confirmed with Enter gives the focus back to the button that opened its dialog. Whoever presses on opened the
 * dialog again, and refunded all that was left (src/ui/steady-press.ts).
 */
test.describe('A press too many', () => {
  const position = (page: Page, name: string | RegExp) => main(page).getByRole('button', { name })

  test('Enter pressed on and on refunds once, with a quick answer and with a slow one', async ({ page }) => {
    const { id, number } = await deliveredOrder(await newCustomer({ guest: true }), [{ slug: 'the-poplin-shirt', colour: 'White', size: 'M' }])
    const refunds = () => db<{ amount: number }[]>`select amount from refunds where order_id = ${id}`
    await openOffice(page, `/admin/orders/${number}`)
    const dialog = page.getByRole('dialog', { name: 'Issue refund' })
    const refund = position(page, 'Issue refund')
    await press(refund)
    await dialog.getByLabel('Amount', { exact: true }).fill('100')
    await pressOn(page, 4)
    await expect(dialog).toBeHidden()
    expect(await refunds()).toEqual([{ amount: 100_00 }])

    // The answer comes after a while: Enter once more, as the dialog closes at last.
    await answerAfter(page, 1500)
    await press(refund)
    await dialog.getByLabel('Amount', { exact: true }).fill('200')
    await page.keyboard.press('Enter')
    await expect(dialog).toBeHidden()
    await pressOn(page, 4)
    await expect(dialog).toBeHidden()
    expect(await refunds()).toEqual([{ amount: 100_00 }, { amount: 200_00 }])

    // After a moment the button works as before.
    await page.waitForTimeout(1000)
    await page.keyboard.press('Enter')
    await expect(dialog).toBeVisible()
  })

  test('Enter pressed on and on cancels one item of three', async ({ page }) => {
    const { id, number } = await deliveredOrder(await newCustomer({ guest: true }), [{ slug: 'the-poplin-shirt', colour: 'White', size: 'M' }])
    await db`update order_lines set quantity = 3, taxable = taxable * 3, tax = tax * 3 where order_id = ${id}`
    await db`update orders set status = 'confirmed', subtotal = subtotal * 3, tax_total = tax_total * 3, igst = igst * 3, total = total * 3 where id = ${id}`
    await db`update payments set amount = amount * 3 where order_id = ${id}`
    await db`delete from shipments where order_id = ${id}`
    await openOffice(page, `/admin/orders/${number}`)
    const dialog = page.getByRole('dialog', { name: /^Cancel the Poplin Shirt/ })
    await press(position(page, /^Cancel item/))
    await expect(dialog.getByLabel('Quantity to cancel')).toBeFocused()
    // Longer than the moment in which a press belongs to the button that opened the dialog.
    await page.waitForTimeout(600)
    await pressOn(page, 4)
    await expect(dialog).toBeHidden()
    expect(await db`select quantity from order_lines where order_id = ${id}`).toEqual([{ quantity: 2 }])
  })

  test('Enter pressed on and on records a delivery attempt once, also as its dialog slides away, and tells the customer once', async ({ page }) => {
    const customer = await newCustomer()
    const { id, number } = await deliveredOrder(customer, [{ slug: 'the-poplin-shirt', colour: 'White', size: 'M' }])
    await db`update orders set status = 'shipped' where id = ${id}`
    await db`update shipments set events = events - 1 where order_id = ${id}`
    await openOffice(page, `/admin/orders/${number}`)
    const heard = await listenTo(page)
    const dialog = page.getByRole('dialog', { name: 'Record a failed delivery attempt' })
    await press(position(page, 'Record failed delivery'))
    await dialog.getByLabel(/^New delivery date/).focus()
    // The answer has come and the dialog slides away, for a quarter of a second: Enter in just that moment sends its form again.
    await dialog.evaluate((drawer) =>
      new MutationObserver((_, watching) => {
        if (drawer.dataset.state !== 'closing') return
        watching.disconnect()
        setTimeout(() => drawer.querySelector('form')!.requestSubmit(), 50)
      }).observe(drawer, { attributeFilter: ['data-state'] }),
    )
    await page.waitForTimeout(600)
    await pressOn(page, 6, 200)
    await expect(dialog).toBeHidden()
    // Read out once the dialog has gone, which silences the page behind it until then.
    await expect.poll(() => heard.join('. ')).toMatch(/Delivery attempt recorded for order SF-\d+/)
    await page.waitForLoadState('networkidle')
    const events = async () => (await db<{ events: { label: string }[] }[]>`select events from shipments where order_id = ${id}`)[0]!.events.map(({ label }) => label)
    expect(await events()).toHaveLength(2)
    expect(await db`select count(distinct template)::int as kinds, count(*)::int as sent from outbox where recipient = ${customer.email}`).toEqual([{ kinds: 1, sent: 1 }])
  })

  test('a double click opens a dialog and leaves it open, and closes one without pressing what lies behind it', async ({ page }) => {
    const { id, number } = await deliveredOrder(await newCustomer({ guest: true }), [{ slug: 'the-poplin-shirt', colour: 'White', size: 'M' }])
    await db`update orders set status = 'packed' where id = ${id}`
    await db`delete from shipments where order_id = ${id}`
    await openOffice(page, `/admin/orders/${number}`)
    const doubleClick = async (control: Locator) => {
      await control.scrollIntoViewIfNeeded()
      const box = (await control.boundingBox())!
      await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2, { delay: 50 })
      // Longer than a dialog takes to slide in or away.
      await page.waitForTimeout(600)
    }
    const dialog = page.getByRole('dialog')
    for (const name of ['Mark as dispatched', 'Put on hold', /^Change size/, 'Write to the customer', 'Edit details']) {
      await doubleClick(position(page, name).first())
      await expect(dialog, String(name)).toBeVisible()
      // Ready to be typed in, as after one click.
      expect(await dialog.evaluate((drawer) => drawer.contains(document.activeElement)), String(name)).toBe(true)
      await doubleClick(dialog.getByRole('button', { name: /^(Cancel|Keep item|Close)$/ }).last())
      await expect(dialog, String(name)).toBeHidden()
      expect(new URL(page.url()).pathname).toBe(`/admin/orders/${number}`)
    }
  })
})
