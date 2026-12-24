import { expect, test, type Page } from '@playwright/test'
import { addToBag, db, fillCheckout, main, openCheckout, openOffice, placeInCash } from './office'
import { readBack, translatePage, written, type Translating, type WordOrder } from './translator'

/*
 * A customer who reads the shop in another language through the browser's own translation. The translator puts
 * its words in place of those React wrote, and in another order; src/ui/translated-page.ts keeps the page
 * working all the same. After every step the translated bag must say what the same bag says untranslated.
 */

/** Every letter and figure of the page, in the order of the alphabet: the other language has an order of its own. */
const letters = (text: string) => [...readBack(text).replace(/\s+/g, '').toLowerCase()].sort().join('')
const amounts = (text: string) => (text.match(/₹[\d,]+/g) ?? []).sort()

const oneMore = (page: Page) => main(page).getByRole('button', { name: /^Increase quantity/ })

/** What the bag says, without the line on what was done last ("The Oxford Shirt has been removed from your bag. Undo"), which takes the focus. */
const wordsOf = (page: Page) =>
  main(page).evaluate((element: HTMLElement) => [...element.querySelectorAll<HTMLElement>('div[tabindex="-1"]')].reduce((words, { innerText }) => words.replace(innerText, ''), element.innerText))

/** The bag as another tab of the same customer has it, untranslated. */
async function bagIn(plain: Page): Promise<string> {
  await plain.goto('/bag')
  // It is read once it has arrived: until then the page has neither the button nor the words of an empty bag.
  await expect(oneMore(plain).or(main(plain).getByRole('link', { name: 'View your wishlist' }))).toBeVisible()
  return wordsOf(plain)
}

const BROWSERS: [Translating, string][] = [
  ['chrome', 'Chrome'],
  ['chrome-next', 'Chrome’s next translator'],
  ['safari', 'Safari'],
  ['firefox', 'Firefox'],
]

for (const [browser, name] of BROWSERS) {
  for (const order of ['turned', 'merged'] satisfies WordOrder[]) {
    test(`${name} translates the page, the words ${order === 'turned' ? 'in another order' : 'of a sentence in one place'}: a shirt is chosen, added, counted, removed and brought back`, async ({ page }) => {
      const errors: string[] = []
      page.on('pageerror', ({ message }) => {
        // A part translated before React has taken it over is drawn anew, which React reports (418) and which harms nothing.
        if (!message.includes('#418')) errors.push(message)
      })

      await page.goto('/products/the-oxford-shirt')
      await expect(main(page).getByRole('group', { name: 'Size' })).toBeVisible()
      await translatePage(page, browser, order)
      const large = main(page).getByRole('group', { name: written('Size') }).getByRole('button', { name: written('L'), exact: true })
      // A press before the page is interactive does nothing.
      await expect(async () => {
        await large.click()
        await expect(large).toHaveAttribute('aria-pressed', 'true', { timeout: 500 })
      }).toPass()
      await main(page).getByRole('button', { name: written('Add to bag'), exact: true }).first().click()
      const drawer = page.getByRole('dialog', { name: written('Added to your bag') })
      await expect(drawer).toBeVisible()
      await expect(drawer.getByText('₹').first()).toBeVisible()

      await page.goto('/bag')
      await expect(oneMore(page)).toBeVisible()
      const translation = await translatePage(page, browser, order)
      const plain = await page.context().newPage()
      const steps: [string, () => Promise<void>][] = [
        ['translated', async () => {}],
        ['one more', () => oneMore(page).click()],
        ['one more again', () => oneMore(page).click()],
        ['one fewer', () => main(page).getByRole('button', { name: /^Decrease quantity/ }).click()],
        ['removed', () => main(page).getByRole('button', { name: /^Remove the/ }).click()],
        ['brought back', () => main(page).getByRole('button', { name: /^Undo: add/ }).click()],
      ]
      for (const [step, take] of steps) {
        await take()
        await expect(async () => {
          const [shown, right] = [await wordsOf(page), await bagIn(plain)]
          expect(amounts(shown), step).toEqual(amounts(right))
          expect(letters(shown), step).toBe(letters(right))
        }).toPass({ timeout: 15_000 })
      }

      if (browser.startsWith('chrome')) {
        await translation.original()
        const right = await bagIn(plain)
        await expect.poll(async () => (await wordsOf(page)).replace(/\s+/g, ' ')).toBe(right.replace(/\s+/g, ' '))
      }
      expect(errors).toEqual([])
    })
  }
}

/* Staff may read the office in their own language too: an order goes through its steps, and what is typed is saved as it was typed. */
for (const [browser, name, order] of [
  ['chrome', 'Chrome', 'merged'],
  ['safari', 'Safari', 'turned'],
] satisfies [Translating, string, WordOrder][]) {
  test(`${name} translates the office: an order is packed and dispatched, and a note is added`, async ({ page, browser: window }) => {
    test.setTimeout(120_000)
    await addToBag(page, 'the-poplin-shirt', 'M')
    await openCheckout(page)
    await fillCheckout(page, '400050', /Mumbai/)
    const number = await placeInCash(page)

    const context = await window.newContext()
    const office = await context.newPage()
    const errors: string[] = []
    office.on('pageerror', ({ message }) => {
      if (!message.includes('#418')) errors.push(message)
    })
    await openOffice(office, `/admin/orders/${number}`, 'manager')
    await translatePage(office, browser, order)
    const button = (words: string) => main(office).getByRole('button', { name: written(words), exact: true })
    const says = (words: string) => expect(main(office).locator('header').first()).toContainText(written(words))
    await expect(button('Mark as packed')).toBeVisible()
    await says('To pack')
    await button('Mark as packed').click()
    await says('Packed')

    await button('Mark as dispatched').click()
    const ship = office.getByRole('dialog', { name: written('Mark as dispatched') })
    const send = ship.getByRole('button', { name: written('Mark order'), exact: false })
    // Refused beside the field first: the words of the refusal are drawn into a translated page.
    await send.click()
    await expect(ship.getByRole('alert').first()).toContainText(written('Enter the AWB'))
    const awb = `7731${String(Date.now()).slice(-7)}`
    await ship.getByLabel('AWB').or(ship.getByLabel(written('AWB'))).first().fill(awb)
    await send.click()
    await expect(ship).toBeHidden()
    await says('Dispatched')
    const [sent] = await db`select o.status, s.awb from orders o join shipments s on s.order_id = o.id where o.number = ${number}`
    expect(sent).toEqual({ status: 'shipped', awb })

    const words = 'Please deliver in the evening. (English words, typed by staff)'
    const notes = main(office).getByRole('region', { name: written('Internal notes') })
    await notes.getByRole('textbox').fill(words)
    await notes.getByRole('button', { name: written('Add note') }).click()
    await expect(notes.getByRole('textbox')).toHaveValue('')
    expect(await db`select body from order_notes where order_id = (select id from orders where number = ${number})`).toMatchObject([{ body: words }])
    expect(errors).toEqual([])
    await context.close()
  })
}

test('without a translation the page is left as it is, through a whole visit to the bag', async ({ page }) => {
  /** The browser's own functions, and not those that keep React's changes apart from a translator's. */
  const leftAlone = () => page.evaluate(() => [Node.prototype.insertBefore, Node.prototype.removeChild, Node.prototype.appendChild].every((own) => String(own).includes('[native code]')))
  await page.goto('/products/the-oxford-shirt')
  const large = main(page).getByRole('group', { name: /^Size/ }).getByRole('button', { name: 'L', exact: true })
  await expect(async () => {
    await large.click()
    await expect(large).toHaveAttribute('aria-pressed', 'true', { timeout: 500 })
  }).toPass()
  await main(page).getByRole('button', { name: 'Add to bag', exact: true }).first().click()
  await expect(page.getByRole('dialog', { name: 'Added to your bag' })).toBeVisible()
  await page.keyboard.press('Escape')
  expect(await leftAlone()).toBe(true)
  await page.goto('/bag')
  await oneMore(page).click()
  await main(page).getByRole('button', { name: /^Remove the/ }).click()
  await expect(main(page).getByRole('link', { name: 'View your wishlist' })).toBeVisible()
  expect(await leftAlone()).toBe(true)
})
