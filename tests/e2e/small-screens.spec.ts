import { expect, test, type Locator, type Page } from './base'
import { deliveredOrder, newCustomer } from './customers'
import { expectNoOverflow, interactive, refusedCopy } from './helpers'
import { tellShop } from './db'
import { addToBag, db, main, openOffice, toast } from './office'

/*
 * The shop and the office under a finger, and on small and low screens: the middle of every control answers to a tap,
 * as nothing lies over it or cuts it off, and in a dialog the control that has the focus is in sight, however low the
 * window. (That a control is large enough is checked in a11y.spec.)
 */

test.beforeEach(() => test.skip(test.info().project.name !== 'phone', 'A touch screen: once is enough'))
const CONTROLS = 'a[href], button, input:not([type=hidden]), select, textarea, summary'

/** The controls whose middle something else takes, or that cannot be brought into the window at all. */
async function outOfReach(page: Page, where: string): Promise<string[]> {
  await page.waitForLoadState('networkidle')
  return page.evaluate(
    async ([controls, where]) => {
      const covered: string[] = []
      for (const control of document.querySelectorAll<HTMLElement>(controls!)) {
        if (control.matches(':disabled, .skip-link') || control.closest('dialog:not([open]), [inert]') || !control.checkVisibility({ visibilityProperty: true })) continue
        // An open dialog has the window to itself.
        const dialog = document.querySelector('dialog[open]')
        if (dialog && !dialog.contains(control)) continue
        control.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
        const label = control.closest('label') ?? (control as HTMLInputElement).labels?.[0]
        /** What lies over it, if anything. */
        const over = () => {
          // A link in a sentence may run on over the end of a line: its longest piece is pressed.
          const box = [...control.getClientRects()].sort((a, b) => b.width * b.height - a.width * a.height)[0]
          if (!box || box.width * box.height === 0) return null
          const at = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
          if (at && (control.contains(at) || label?.contains(at))) return null
          return at ? `${at.tagName.toLowerCase()} "${(at.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40)}" ${at.className}` : 'the edge of the window'
        }
        // A bar that steps aside as the page is scrolled takes a moment to.
        if (over()) await new Promise((done) => setTimeout(done, 600))
        const thing = over()
        const name = (control.getAttribute('aria-label') ?? label?.innerText ?? control.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)
        if (thing) covered.push(`${where}: ${control.tagName.toLowerCase()} "${name}" lies under ${thing}`)
      }
      return covered
    },
    [CONTROLS, where],
  )
}

/**
 * Tab goes through every control of the dialog, and each is in sight as it has the focus: whole, or from its top where it
 * is higher than one line (the box for a message, whose first line is typed in; a choice with its explanation).
 */
async function expectFocusInSight(dialog: Locator, where: string) {
  const page = dialog.page()
  const count = await dialog.evaluate((element, controls) => [...element.querySelectorAll<HTMLElement>(controls)].filter((control) => control.checkVisibility() && !control.matches(':disabled')).length, CONTROLS)
  expect(count, where).toBeGreaterThan(1)
  for (let i = 0; i < Math.min(count, 40); i++) {
    await page.keyboard.press('Tab')
    const hidden = await page.evaluate(() => {
      const control = document.activeElement as HTMLElement
      const shown = control.closest<HTMLElement>('label') ?? control
      const box = shown.getBoundingClientRect()
      const line = Math.min(box.height, 44)
      const inside = box.top >= -1 && box.top + line <= innerHeight + 1 && box.left >= -1 && box.right <= innerWidth + 1
      // A link may run on over the end of a line.
      const seen = [...shown.getClientRects()].some((piece) => {
        const at = document.elementFromPoint(piece.left + piece.width / 2, piece.top + Math.min(piece.height, line) / 2)
        return at && (shown.contains(at) || (control as HTMLInputElement).labels?.[0]?.contains(at))
      })
      if (inside && seen) return null
      return `${control.tagName.toLowerCase()} "${(control.getAttribute('aria-label') ?? shown.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 50)}" at ${Math.round(box.top)} to ${Math.round(box.bottom)} of ${innerHeight}`
    })
    expect.soft(hidden, `${where}, Tab ${i + 1}`).toBeNull()
  }
}

/** The controls out of reach on each of these pages, whose words are read on the way (the office's nowhere else on every page). */
async function outOfReachOn(page: Page, paths: string[]): Promise<string[]> {
  const words: string[] = []
  const found: string[] = []
  for (const path of paths) {
    await page.goto(path)
    found.push(...(await outOfReach(page, path)))
    words.push(...(await refusedCopy(page, { office: path.startsWith('/admin') })).map((problem) => `${path}: ${problem}`))
  }
  expect(words).toEqual([])
  return found
}

test('a sheet stays in its place as its words are read out one after the other', async ({ page }) => {
  await page.goto('/men/new-in')
  const filters = main(page).getByRole('button', { name: /^Filter and sort/ })
  await interactive(filters)
  await filters.click()
  const sheet = page.getByRole('dialog', { name: 'Filter and sort' })
  // It slides in, and is read once it has come to rest.
  await expect.poll(() => sheet.evaluate((dialog) => dialog.scrollHeight - dialog.clientHeight)).toBe(0)
  // A screen reader brings into view what it reads, the words only it has among them.
  const moved = await sheet.evaluate((dialog) => {
    const words = [...dialog.querySelectorAll<HTMLElement>('.visually-hidden')]
    return words.map((word) => {
      word.scrollIntoView({ block: 'nearest', behavior: 'instant' })
      return dialog.scrollTop
    })
  })
  expect(moved.length).toBeGreaterThan(10)
  expect(Math.max(...moved)).toBe(0)
  await expect(sheet.getByRole('button', { name: 'Close' })).toBeInViewport({ ratio: 1 })
})

test('a product with a very long name, no longer available, does not widen the bag or the wishlist', async ({ page }) => {
  await addToBag(page, 'the-chambray-shirt', 'M')
  await page.goto('/products/the-chambray-shirt')
  const heart = main(page).getByRole('button', { name: /wishlist/i }).filter({ visible: true }).first()
  await interactive(heart)
  await heart.click()
  await expect(toast(page, 'Added to your wishlist')).toBeVisible()
  const [before] = await db`select name, fabric_line from products where slug = 'the-chambray-shirt'`
  try {
    await db`update products set status = 'archived', name = 'The Srivilliputturhandloomcottoncuttingmasterpiece Shirt', fabric_line = 'in cotton' where slug = 'the-chambray-shirt'`
    for (const path of ['/bag', '/wishlist']) {
      await page.goto(path)
      await expect(main(page).getByText('No longer available').first()).toBeVisible()
      await expect(main(page).getByText('Srivilliputtur').first()).toBeVisible()
      await expectNoOverflow(page, path)
    }
  } finally {
    await db`update products set status = 'active', name = ${before!.name as string}, fabric_line = ${before!.fabric_line as string} where slug = 'the-chambray-shirt'`
  }
})

test('sizes with long names fit their buttons in the wishlist, and a colour of one long word does not widen it', async ({ page }) => {
  await page.goto('/products/the-chambray-shirt')
  const heart = main(page).getByRole('button', { name: /wishlist/i }).filter({ visible: true }).first()
  await interactive(heart)
  await heart.click()
  await expect(toast(page, 'Added to your wishlist')).toBeVisible()
  const LONG = { S: 'M Tall', M: '42 Regular', L: '44 Long Slim' }
  const [shirt] = await db`select id from products where slug = 'the-chambray-shirt'`
  const colours = await db`select id, name from product_colours where product_id = ${shirt!.id as string}`
  const sizes = main(page).getByRole('group', { name: /^Size/ }).first()
  try {
    for (const [size, name] of Object.entries(LONG)) await db`update variants set size = ${name} where product_id = ${shirt!.id as string} and size = ${size}`
    await db`update product_colours set name = 'Srivilliputturhandloomindigoblue' where product_id = ${shirt!.id as string}`
    await tellShop('catalog')
    await expect(async () => {
      await page.goto('/wishlist')
      await expect(sizes.getByRole('button', { name: LONG.L })).toBeVisible({ timeout: 2000 })
    }).toPass()
    for (const width of [320, 390, 768, 1080]) {
      await page.setViewportSize({ width, height: 844 })
      await page.goto('/wishlist')
      await expect(sizes.getByRole('button', { name: LONG.L })).toBeVisible()
      const out = await sizes.evaluate((group) => {
        const card = group.closest('article')!.getBoundingClientRect()
        return [...group.querySelectorAll('button')].flatMap((button) => {
          const words = document.createRange()
          words.selectNodeContents(button)
          const [box, name] = [button.getBoundingClientRect(), words.getBoundingClientRect()]
          return name.left >= box.left && name.right <= box.right && name.top >= box.top && name.bottom <= box.bottom && box.right <= card.right + 1 ? [] : [button.textContent]
        })
      })
      expect(out, `${width} px: names that leave their button`).toEqual([])
      await expectNoOverflow(page, `the wishlist at ${width} px`)
    }
  } finally {
    for (const [size, name] of Object.entries(LONG)) await db`update variants set size = ${size} where product_id = ${shirt!.id as string} and size = ${name}`
    for (const colour of colours) await db`update product_colours set name = ${colour.name as string} where id = ${colour.id as number}`
    await tellShop('catalog')
  }
})

test('nothing of the shop lies over a control', async ({ page }) => {
  test.slow()
  await addToBag(page, 'the-oxford-shirt', 'M')
  expect(await outOfReach(page, 'the bag beside the page')).toEqual([])
  const shop = ['/', '/men/oxford-shirts', '/products/the-oxford-shirt', '/fabrics', '/journal', '/journal/how-a-shirt-should-fit', '/help/faqs', '/help/size-guide', '/help/contact']
  const own = ['/search?q=linen', '/bag', '/wishlist', '/checkout', '/sign-in', '/track', '/about', '/legal/terms', '/no-such-page']
  expect(await outOfReachOn(page, [...shop, ...own])).toEqual([])
})

/** The first row's key, for the address of a screen that shows one of many. */
const one = async (rows: Promise<{ key: string | number }[]>) => (await rows)[0]!.key

const SCREENS: Record<string, () => Promise<string[]>> = {
  'orders, returns and customers': async () => [
    ...['', '/orders', '/orders/dispatch', '/orders/cash', '/orders/gst', '/orders/new', '/returns', '/complaints', '/customers', '/reviews', '/newsletter', '/sales'],
    ...['SF-0419', 'SF-0396'].map((number) => `/orders/${number}`),
    `/orders/${await one(db`select number as key from orders where status = 'delivered' order by number desc limit 1`)}/return`,
    ...(await db<{ key: string }[]>`select number as key from returns order by number desc limit 2`).map(({ key }) => `/returns/${key}`),
    `/customers/${await one(db`select id as key from users order by created_at limit 1`)}`,
    `/reviews/${await one(db`select id as key from reviews order by id limit 1`)}`,
  ],
  'products, stock and prices': async () => [
    ...['/products', '/products/new', '/products/price', '/products/sale', '/products/spreadsheet', '/products/the-oxford-shirt', '/products/the-oxford-shirt/details', '/products/the-oxford-shirt/stock'],
    ...['/categories', '/categories/new', '/categories/new-collection', '/fabrics', '/fabrics/new', '/discounts', '/discounts/new', '/size-guide', '/stock', '/stock/movements'],
    `/categories/${await one(db`select id as key from categories order by id limit 1`)}`,
    `/fabrics/${await one(db`select id as key from fabrics order by id limit 1`)}`,
    `/discounts/${await one(db`select id as key from discounts order by id limit 1`)}`,
    `/stock/${await one(db`select id as key from variants order by id limit 1`)}`,
  ],
  'the site': async () => [
    ...['', '/home', '/home/men', '/home/bands', '/menus', '/announcement', '/collections', '/collections/men/oxford-shirts', '/collections/shared', '/fabrics', '/journal', '/journal/new', '/journal/intro', '/pages', '/pages/new', '/photographs', '/wording', '/addresses'].map((path) => `/site${path}`),
    `/site/journal/${await one(db`select id as key from journal_stories order by id limit 1`)}`,
    `/site/pages/${await one(db`select id as key from content_pages order by id limit 1`)}`,
  ],
  'settings, messages and staff': async () => [
    ...['', '/store', '/appearance', '/contact', '/delivery', '/policies', '/notices', '/status'].map((path) => `/settings${path}`),
    ...['/messages', '/messages/wording', '/messages/wording/sender', '/messages/wording/order-confirmed', '/messages/providers', '/staff', '/history'],
    `/staff/${await one(db`select id as key from staff where email = 'neha@stitchford.com'`)}`,
  ],
}

for (const [name, screens] of Object.entries(SCREENS))
  test(`nothing of the office lies over a control: ${name}`, async ({ page }) => {
    test.slow()
    await openOffice(page, '/admin')
    expect(await outOfReachOn(page, (await screens()).map((path) => `/admin${path}`))).toEqual([])
  })

/* A small phone, and a tablet on its side with the keyboard up, or a page enlarged: little is seen at a time. */
for (const [width, height] of [
  [320, 568],
  [768, 400],
] as const)
  test.describe(`a window of ${width} by ${height}`, () => {
    test.use({ viewport: { width, height } })

    /** Opens each dialog with `open`, goes through it with Tab, and closes it. */
    async function through(page: Page, dialogs: Record<string, () => Promise<void>>) {
      for (const [name, open] of Object.entries(dialogs)) {
        await open()
        const dialog = page.getByRole('dialog').last()
        await expect(dialog, name).toBeVisible()
        // As soon as it stands still.
        await dialog.evaluate((element) => Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished)))
        await expectNoOverflow(page, name)
        const wider = await dialog.evaluate((element) => [...element.querySelectorAll<HTMLElement>('*')].filter((part) => part.scrollWidth > part.clientWidth + 1 && ['auto', 'scroll'].includes(getComputedStyle(part).overflowX) && !part.matches('[role=region][tabindex]')).map((part) => part.className))
        // A table on its own may, and says so.
        expect.soft(wider, `${name} scrolls sideways`).toEqual([])
        await expectFocusInSight(dialog, name)
        expect.soft(await outOfReach(page, name), name).toEqual([])
        await page.keyboard.press('Escape')
        await expect(page.getByRole('dialog'), name).toHaveCount(0)
      }
    }

    test('the dialogs of the shop show each control as the keyboard reaches it', async ({ page }) => {
      test.slow()
      await page.goto('/products/the-oxford-shirt')
      const header = page.getByRole('banner')
      await interactive(header.getByRole('button', { name: 'Menu' }))
      await through(page, {
        Menu: () => header.getByRole('button', { name: 'Menu' }).click(),
        Search: () => header.getByRole('button', { name: 'Search' }).click(),
        'Size guide': () => main(page).getByRole('button', { name: /size guide/i }).first().click(),
        Bag: async () => void (await addToBag(page, 'the-oxford-shirt', 'M')),
      })
      // From 768 px the filters stand above the items, each with a panel of its own.
      if (width >= 768) return
      await page.goto('/men/oxford-shirts')
      const filter = main(page).getByRole('button', { name: 'Filter and sort' })
      await interactive(filter)
      await through(page, { Filter: () => filter.click() })
    })

    test('the dialogs of the office show each control as the keyboard reaches it', async ({ page }) => {
      test.slow()
      // One of two items can be cancelled on its own.
      const { id, number } = await deliveredOrder(await newCustomer({ guest: true }), [{ slug: 'the-poplin-shirt', colour: 'White', size: 'M' }, { slug: 'the-oxford-shirt', colour: 'White', size: 'M' }])
      await openOffice(page, `/admin/orders/${number}`)
      const step = (name: string | RegExp) => () => main(page).getByRole('button', { name }).first().click()
      await through(page, { 'Find a setting': () => page.getByRole('button', { name: 'Find a setting' }).click(), 'Issue refund': step('Issue refund'), 'Write to the customer': step('Write to the customer') })
      await db`update orders set status = 'packed' where id = ${id}`
      await db`delete from shipments where order_id = ${id}`
      await page.reload()
      await through(page, { 'Mark as dispatched': step('Mark as dispatched'), 'Cancel item': step(/^Cancel item/), 'Cancel order': step('Cancel order'), 'Edit details': step('Edit details'), 'Change size': step(/^Change size/) })
      await page.goto('/admin/staff')
      await through(page, { 'Add staff member': step('Add staff member') })
    })
  })
