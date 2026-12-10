import AxeBuilder from '@axe-core/playwright'
import { expect, request as requests, test, type APIRequestContext, type Browser, type Page } from '@playwright/test'
import postgres from 'postgres'

/*
 * Women and Men on or off (spec/SIDES.md §17, §18, §19, §20, §23.3), on a production build: the
 * owner turns a side off and on in Catalogue, Women and Men, and the shop's very first request for
 * every route family afterwards (fetched without JavaScript, the office kept from prefetching the
 * shop) answers in the new state, both ways; the addresses of the side that is off answer 404 with
 * the closed-side page in the server HTML, `/` redirects to the side open and the side cookie is
 * deleted; a bag holding the other side's piece counts and charges only what is on sale, a
 * checkout drawn before the change is refused on Pay with the new total, and once the rest is paid
 * the piece stays in the bag, apart; a product page drawn before the change refuses Add to bag, the
 * wishlist and Notify me in place, and is drawn again as the closed-side page; search finds the open
 * side's clothes by its name; a manager and an assistant read the page but cannot change it; every
 * office screen says which side is off; the office page and its dialog pass axe and keep the
 * keyboard inside; turning the side on answers a waiting Notify me request once. Every test leaves both sides on, through the office, so the
 * shop's cache follows and the other specs see the shop as it was.
 */

const db = postgres(process.env.TEST_DATABASE_URL ?? 'postgres://tenter:tenter@127.0.0.1:5432/tenter_test', { max: 1 })
const PASSWORD = 'monocuff-office-2026'
const EMAIL = { owner: 'priya@monocuff.com', manager: 'arjun@monocuff.com', assistant: 'neha@monocuff.com' } as const
type Side = 'women' | 'men'
const NAME: Record<Side, string> = { women: 'Women', men: 'Men' }

test.beforeEach(async () => {
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
})

test.afterEach(async ({ browser }) => {
  await bothOn(browser)
})

test.afterAll(async () => {
  await db.end()
})

async function sides(): Promise<{ women: boolean; men: boolean }> {
  const [row] = await db<{ published: { women: boolean; men: boolean } }[]>`select published from site_documents where key = 'settings.sides'`
  return row?.published ?? { women: true, men: true }
}

async function signIn(page: Page, who: keyof typeof EMAIL, path: string) {
  await page.goto(path)
  await expect(page).toHaveURL(/\/admin\/sign-in/)
  await page.getByLabel('Email address').fill(EMAIL[who])
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).not.toHaveURL(/\/admin\/sign-in/)
}

/**
 * Keeps the office page from loading shop pages (its links to the shop are prefetched), so the
 * shop's first request after the change is the test's own.
 */
async function keepOfficeOffShop(page: Page) {
  await page.route((url) => url.pathname === '/' || /^\/(women|men|journal|products|fabrics|search|help|legal|about|unavailable)(\/|$)/.test(url.pathname), (route) => route.abort())
}

/** axe on the page, or on the part named by `include`, with the paper grain set aside (axe cannot see behind it). */
async function axe(page: Page, include?: string) {
  const plain = await page.addStyleTag({ content: '*, *::before, *::after { background-image: none !important; }' })
  // A title streams in just after a client-side navigation: check the page once it has settled.
  await expect(page).not.toHaveTitle('')
  const builder = new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] })
  const results = await (include ? builder.include(include) : builder).analyze()
  await plain.evaluate((element) => (element as Element).remove())
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
}

/** Turns a side on or off as the owner, through the dialog, with a note for the history. */
async function turnSide(page: Page, side: Side, open: boolean, note = '') {
  await page.goto('/admin/sides')
  const Side = NAME[side]
  const verb = open ? 'on' : 'off'
  await page.getByRole('button', { name: `Turn ${verb} ${Side}`, exact: true }).click()
  const dialog = page.getByRole('dialog', { name: `Turn ${verb} ${Side}?` })
  await expect(dialog).toBeVisible()
  if (note) await dialog.getByLabel(/Note for the history/).fill(note)
  await dialog.getByRole('button', { name: `Turn ${verb} ${Side}`, exact: true }).click()
  const notice = open ? `${Side} is on again. The shop shows Women and Men.` : `${Side} is off. The shop now shows ${NAME[side === 'men' ? 'women' : 'men']} only.`
  await expect(page.getByRole('status').filter({ hasText: notice })).toBeVisible()
  return dialog
}

/** Both sides on, through the office (so the shop's cache follows), whatever a test left. */
async function bothOn(browser: Browser) {
  const now = await sides()
  const closed = (['women', 'men'] as const).find((side) => !now[side])
  if (!closed) return
  const context = await browser.newContext()
  const page = await context.newPage()
  await keepOfficeOffShop(page)
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
  await signIn(page, 'owner', '/admin/sides')
  await turnSide(page, closed, true)
  await context.close()
}

/* ───────────────────────── The shop, fetched without JavaScript ───────────────────────── */

interface Answer {
  status: number
  html: string
  location: string | null
}

async function fetchPage(request: APIRequestContext, path: string, headers: Record<string, string> = {}): Promise<Answer> {
  const response = await request.get(path, { maxRedirects: 0, headers })
  return { status: response.status(), html: await response.text(), location: response.headers()['location'] ?? null }
}

const CLOSED_PAGE = 'This page is not available'
const NOT_FOUND = 'We can’t find that page'

/**
 * Every route family, as the shop should answer it in a state (§17.1). Each address is fetched
 * exactly once here: called right after a change, it is the shop's first request since.
 */
async function expectShop(request: APIRequestContext, state: 'both' | Side) {
  const closed: Side | null = state === 'both' ? null : state === 'women' ? 'men' : 'women'
  const open = (path: string) => fetchPage(request, path)
  const results: Record<string, Answer> = {}
  const paths = [
    '/women',
    '/men',
    '/women/coats-jackets',
    '/men/coats-jackets',
    '/men/accessories',
    '/products/the-reading-coat',
    '/products/the-ink-coat',
    '/products/the-driving-gloves',
    '/journal',
    '/journal/making-the-reading-coat',
    '/journal/packing-for-a-winter-city-break',
    '/journal/wool-that-lasts',
    '/fabrics',
    '/fabrics/loden',
    '/fabrics/double-faced-wool',
    '/fabrics/irish-linen',
    '/search?q=crew',
    '/search?q=women%E2%80%99s%20coats',
    '/help/size-guide',
    '/sitemap.xml',
  ]
  for (const path of paths) results[path] = await open(path)
  const at = (path: string) => results[path]!

  const expectClosedPage = (path: string, side: Side) => {
    expect(at(path).status, path).toBe(404)
    expect(at(path).html, path).toContain(CLOSED_PAGE)
    expect(at(path).html, path).toContain(`We are not selling ${side === 'men' ? 'men’s' : 'women’s'} clothing at present.`)
    expect(at(path).html, path).toMatch(/<meta name="robots" content="noindex/)
  }
  const expectOpen = (path: string) => {
    expect(at(path).status, path).toBe(200)
    expect(at(path).html, path).not.toContain(CLOSED_PAGE)
  }

  // The homes, collections, products, stories and fabrics of each side.
  for (const [path, side] of [
    ['/women', 'women'],
    ['/women/coats-jackets', 'women'],
    ['/products/the-ink-coat', 'women'],
    ['/journal/packing-for-a-winter-city-break', 'women'],
    ['/fabrics/double-faced-wool', 'women'],
    ['/men', 'men'],
    ['/men/coats-jackets', 'men'],
    ['/men/accessories', 'men'],
    ['/products/the-reading-coat', 'men'],
    ['/journal/making-the-reading-coat', 'men'],
    ['/fabrics/loden', 'men'],
  ] as const) {
    if (side === closed) expectClosedPage(path, side)
    else expectOpen(path)
  }
  // For both sides, in every state.
  for (const path of ['/products/the-driving-gloves', '/journal', '/journal/wool-that-lasts', '/fabrics', '/fabrics/irish-linen', '/search?q=crew', '/help/size-guide', '/sitemap.xml']) expectOpen(path)

  const sitemap = at('/sitemap.xml').html
  const search = at('/search?q=crew').html
  const coats = at('/search?q=women%E2%80%99s%20coats').html
  const journal = at('/journal').html
  const fabrics = at('/fabrics').html
  const sizeGuide = at('/help/size-guide').html
  if (state === 'both') {
    expect(sitemap).toContain('/men/coats-jackets')
    expect(sitemap).toContain('/products/the-reading-coat')
    expect(search).toContain('The Moss Crew')
    expect(journal).toContain('/journal/making-the-reading-coat')
    expect(fabrics).toContain('href="/fabrics/loden"')
    expect(sizeGuide).toContain('Men’s coats and tailoring')
    // The breadcrumb names the side while both are open.
    expect(at('/products/the-ink-coat').html).toMatch(/aria-label="Breadcrumb"[\s\S]*?>Women</)
    return
  }
  const own = state
  // Search, the journal, the fabrics, the size guide and the sitemap follow the side open.
  if (closed === 'men') {
    expect(search).not.toContain('The Moss Crew')
    expect(coats).toContain('The Field Trench')
    expect(journal).not.toContain('/journal/making-the-reading-coat')
    expect(fabrics).not.toContain('href="/fabrics/loden"')
    expect(fabrics).toContain('href="/fabrics/double-faced-wool"')
    expect(sizeGuide).not.toContain('Men’s coats and tailoring')
    expect(sizeGuide).toContain('Clothing sizes')
  } else {
    expect(search).toContain('The Moss Crew')
    expect(journal).not.toContain('/journal/packing-for-a-winter-city-break')
    expect(fabrics).not.toContain('href="/fabrics/double-faced-wool"')
    expect(sizeGuide).not.toContain('Women’s clothing')
    expect(sizeGuide).toContain('Coats and tailoring')
  }
  expect(sitemap).not.toMatch(new RegExp(`/${closed}(/|<)`))
  expect(sitemap).toContain(`/${own}<`)
  // "Home" is the first crumb of a shop of one side.
  const product = own === 'women' ? '/products/the-ink-coat' : '/products/the-reading-coat'
  if (results[product]) expect(results[product]!.html).toMatch(/aria-label="Breadcrumb"[\s\S]*?>Home</)
  expect(at('/products/the-driving-gloves').html).toContain(`href="/${own}/accessories"`)
}

/* ───────────────────────── The tests ───────────────────────── */

test.describe('the first request after the change, on every route family', () => {
  test.beforeEach(() => test.skip(test.info().project.name !== 'desktop', 'Fetched without JavaScript: once is enough'))

  test('Men off and on again, then Women off and on again', async ({ page, request }) => {
    test.setTimeout(240_000)
    await keepOfficeOffShop(page)
    // Every page drawn and cached with both sides on.
    await expectShop(request, 'both')
    await expectShop(request, 'both')

    await signIn(page, 'owner', '/admin/sides')
    await turnSide(page, 'men', false, 'Between seasons')
    await expectShop(request, 'women')
    await turnSide(page, 'men', true)
    await expectShop(request, 'both')

    await turnSide(page, 'women', false)
    await expectShop(request, 'men')
    await turnSide(page, 'women', true)
    await expectShop(request, 'both')
  })
})

test.describe('old links and search engines (§17)', () => {
  test.beforeEach(() => test.skip(test.info().project.name !== 'desktop', 'Fetched without JavaScript: once is enough'))

  test('a closed side answers 404 with its own page, / redirects to the side open, and the side cookie goes', async ({ page, request }) => {
    // Both on: / follows the side last browsed, and the cookie is left alone.
    let home = await fetchPage(request, '/?utm_source=letter', { cookie: 'monocuff_side=men' })
    expect(home.status).toBe(307)
    expect(home.location).toMatch(/\/men\?utm_source=letter$/)

    await keepOfficeOffShop(page)
    await signIn(page, 'owner', '/admin/sides')
    await turnSide(page, 'men', false)

    home = await fetchPage(request, '/?utm_source=letter', { cookie: 'monocuff_side=men' })
    expect(home.status).toBe(307)
    expect(home.location).toMatch(/\/women\?utm_source=letter$/)
    const withCookie = await request.get('/women/new-in', { maxRedirects: 0, headers: { cookie: 'monocuff_side=men' } })
    expect(withCookie.status()).toBe(200)
    expect(withCookie.headers()['set-cookie'] ?? '').toMatch(/monocuff_side=;.*Max-Age=0/i)
    // A visitor without the cookie is sent nothing about it.
    const fresh = await requests.newContext({ baseURL: test.info().project.use.baseURL })
    const without = await fresh.get('/women/new-in', { maxRedirects: 0 })
    expect(without.headers()['set-cookie'] ?? '').not.toMatch(/monocuff_side/)
    await fresh.dispose()

    // The whole prefix belongs to the side that is off, even a collection that never existed.
    const kids = await fetchPage(request, '/men/kids')
    expect(kids.status).toBe(404)
    expect(kids.html).toContain(CLOSED_PAGE)
    expect(kids.html).toContain('Shop women’s clothing')
    expect(kids.html).toContain('href="/track"')
    expect(kids.html).toContain('<title>This page is not available | monocuff</title>')
    // An unknown address keeps the ordinary 404, and so does the closed-side page's own address.
    for (const path of ['/products/the-unknown-coat', '/unavailable/men', '/women/kids']) {
      const answer = await fetchPage(request, path)
      expect(answer.status, path).toBe(404)
      expect(answer.html, path).toContain(NOT_FOUND)
      expect(answer.html, path).not.toContain(CLOSED_PAGE)
    }
    // The closed-side page is the proxy's word alone: a visitor who sends its header themselves
    // gets the ordinary 404 for an unknown address, and the page asked for otherwise.
    const forged = await fetchPage(request, '/nothing-here', { 'x-shop-closed-side': 'men' })
    expect(forged.status).toBe(404)
    expect(forged.html).toContain(NOT_FOUND)
    expect(forged.html).not.toContain(CLOSED_PAGE)
    const forgedOpen = await fetchPage(request, '/women/new-in', { 'x-shop-closed-side': 'men' })
    expect(forgedOpen.status).toBe(200)
    expect(forgedOpen.html).not.toContain(CLOSED_PAGE)
    // robots.txt never disallows a side.
    const robots = await (await request.get('/robots.txt')).text()
    expect(robots).not.toMatch(/Disallow: \/(men|women)/)

    // The page in a browser: the words, no flash, the four routes.
    await page.unrouteAll({ behavior: 'ignoreErrors' })
    const response = await page.goto('/products/the-reading-coat')
    expect(response?.status()).toBe(404)
    await expect(page.getByRole('heading', { level: 1, name: CLOSED_PAGE })).toBeVisible()
    await expect(page.getByText('We are not selling men’s clothing at present. Orders already placed are delivered, returned and repaired as usual.')).toBeVisible()
    for (const link of ['Shop women’s clothing', 'Gift cards', 'Track an order', 'Contact client services']) await expect(page.getByRole('main').getByRole('link', { name: link })).toBeVisible()
  })
})

/** The Ink Coat in M, every colour: the order below holds one while it waits for payment. */
async function inkCoatM(): Promise<number> {
  const [row] = await db<{ n: number }[]>`
    select coalesce(sum(v.stock), 0)::int as n from variants v join products p on p.id = v.product_id where p.slug = 'the-ink-coat' and v.size = 'M'`
  return row!.n
}

/**
 * The shopper never pays. Their payment page is open and checking, the order's time to pay runs
 * out, and on its next check the shop cancels the order and puts the piece back on the shelf (its
 * own expiry, src/server/orders.ts), so the specs after this one find the stock they started with.
 */
async function releaseUnpaid(page: Page, paymentId: string) {
  await page.goto(`/checkout/pay/${paymentId}`)
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible()
  await db`
    update orders set payment_due_by = now() - interval '1 minute'
    where status = 'pending_payment' and id = (select order_id from payments where id = ${paymentId})`
  await expect(page.getByRole('heading', { name: 'The time to pay for this order has run out' })).toBeVisible({ timeout: 20_000 })
  const [order] = await db<{ status: string }[]>`select o.status::text from orders o join payments p on p.order_id = o.id where p.id = ${paymentId}`
  expect(order!.status).toBe('cancelled')
}

/**
 * The order paid below, taken out again with its pieces put back on the shelf, so the specs after
 * this one find the shop, its stock and the office's queues as they started.
 */
async function forgetOrder(number: string) {
  await db.begin(async (tx) => {
    const [order] = await tx<{ id: string }[]>`select id from orders where number = ${number}`
    if (!order) return
    await tx`update variants v set stock = v.stock + l.quantity from order_lines l where l.order_id = ${order.id} and l.variant_id = v.id`
    await tx`delete from stock_movements where order_id = ${order.id}`
    await tx`delete from orders where id = ${order.id}`
  })
}

test.describe('a bag holding the other side’s piece (§13)', () => {
  /** The order placed below while it waits for payment (its payment's id), then once paid (its number). */
  let unpaid: string | null = null
  let paid: string | null = null

  test.afterEach(async ({ page }) => {
    // A test stopped halfway releases or forgets its order here, so later specs keep their stock.
    if (unpaid) await releaseUnpaid(page, unpaid)
    unpaid = null
    if (paid) await forgetOrder(paid)
    paid = null
  })

  test('counts and charges only what is on sale, refuses a checkout drawn before the change, and keeps the line', async ({ page, browser }) => {
    test.setTimeout(180_000)
    const inkBefore = await inkCoatM()
    const office = await browser.newContext()
    const owner = await office.newPage()
    await keepOfficeOffShop(owner)
    await signIn(owner, 'owner', '/admin/sides')

    // The Reading Coat and the Ink Coat in the bag, with both sides on.
    for (const [slug, size] of [
      ['the-reading-coat', '40'],
      ['the-ink-coat', 'M'],
    ] as const) {
      await page.goto(`/products/${slug}`)
      const sizes = page.getByRole('group', { name: /^Size(: \S+)?$/ })
      await expect(async () => {
        await sizes.getByRole('button', { name: new RegExp(`^${size}( |$)`) }).click()
        await expect(page.getByRole('group', { name: `Size: ${size}` })).toBeVisible({ timeout: 1000 })
      }).toPass({ timeout: 30_000 })
      await page.getByRole('main').getByRole('button', { name: 'Add to bag', exact: true }).first().click()
      await expect(page.getByRole('dialog', { name: 'Added to your bag' })).toBeVisible()
      await page.keyboard.press('Escape')
    }
    await page.goto('/checkout')
    await expect(page.getByRole('heading', { level: 1, name: 'Checkout' })).toBeVisible()
    const m = page.getByRole('main')
    await m.getByLabel('Mobile number').fill('99000 12345')
    await m.getByLabel('Email address').fill('meera.iyer@example.in')
    await m.getByLabel('Full name').fill('Meera Iyer')
    await m.getByLabel('PIN code').fill('400050')
    await expect(m.getByLabel('City')).toHaveValue('Mumbai')
    await m.getByLabel('Flat, house no., building').fill('Flat 12B, Sea Breeze Apartments')
    await m.getByLabel('Street, area, locality').fill('Carter Road, Bandra West')
    await page.getByRole('radio', { name: 'Credit or debit card' }).check()
    const pay = page.getByRole('button', { name: /^Pay ₹/ })
    const before = (await pay.textContent())!
    const ordersBefore = Number((await db<{ n: number }[]>`select count(*)::int as n from orders`)[0]!.n)

    // Men goes off while the shopper is paying.
    await turnSide(owner, 'men', false)
    await pay.click()
    const alert = page.getByRole('alert').filter({ hasText: 'The Reading Coat is no longer available, so it is not part of this order.' })
    await expect(alert).toBeVisible()
    await expect(alert).toContainText(/Your total is now ₹[\d,]+\. No money has been taken\./)
    // The button carries the new total, and nothing was ordered or reserved.
    const total = /Your total is now (₹[\d,]+)\./.exec((await alert.textContent())!)![1]!
    await expect(pay).toHaveText(`Pay ${total}`)
    expect(`Pay ${total}`).not.toBe(before.trim())
    expect(Number((await db<{ n: number }[]>`select count(*)::int as n from orders`)[0]!.n)).toBe(ordersBefore)

    // A second press places the order for the Ink Coat; the Reading Coat stays in the bag.
    await page.getByRole('radio', { name: 'Credit or debit card' }).check()
    await expect(page.getByRole('button', { name: /^Pay ₹/ })).toHaveText(`Pay ${total}`)
    await pay.click()
    await expect(page).toHaveURL(/\/pay\//, { timeout: 30_000 })
    unpaid = new URL(page.url()).pathname.split('/').pop()!
    expect(await inkCoatM()).toBe(inkBefore - 1)

    // Paid on the gateway's page: the Ink Coat is ordered, and the Reading Coat stays in the bag,
    // apart, until the customer removes it (§13.4).
    await expect(page.getByRole('heading', { level: 1, name: 'Test payment gateway' })).toBeVisible()
    const gateway = page.getByRole('main')
    await gateway.getByLabel('Card number').fill('4111 1111 1111 1111')
    await gateway.getByLabel('Expiry date (MM/YY)').fill('0829')
    await gateway.getByLabel('CVV').fill('123')
    await page.getByRole('button', { name: `Pay ${total}` }).click()
    await gateway.getByLabel('One-time password').fill('123456')
    await page.getByRole('button', { name: 'Submit' }).click()
    await expect(page).toHaveURL(/\/order\/MC-\d+$/, { timeout: 30_000 })
    paid = page.url().split('/').pop()!
    unpaid = null
    await expect(page.getByRole('heading', { level: 1, name: 'Thank you, Meera' })).toBeVisible()
    await page.goto('/bag')
    const bag = page.getByRole('main')
    await expect(bag.getByText('Your bag is empty.')).toBeVisible()
    const group = bag.getByRole('region', { name: 'No longer available' })
    await expect(group).toContainText('The Reading Coat')
    await expect(page.getByRole('banner').getByRole('link', { name: /^Bag/ }).first()).toHaveAccessibleName('Bag, empty')

    // Men on again: the line is an ordinary line.
    await turnSide(owner, 'men', true)
    await page.goto('/bag')
    await expect(bag.getByRole('heading', { level: 1 })).toHaveText('Your bag (1)')
    await expect(bag.getByText('The Reading Coat').first()).toBeVisible()
    await expect(group).toHaveCount(0)
    await office.close()

    // The paid order is taken out again and the Ink Coat put back, for the specs after this one.
    await forgetOrder(paid)
    paid = null
    expect(await inkCoatM()).toBe(inkBefore)
  })
})

test.describe('a page drawn before the change (§18.4)', () => {
  test('refuses Add to bag, the wishlist and Notify me in place, and the page drawn again or the next visit is the closed-side page', async ({ page, browser }) => {
    test.setTimeout(180_000)
    const started = new Date()
    const contact = `drawn.before.${test.info().project.name}@example.in`
    // Size 44 of the Reading Coat is sold out for this test, so Notify me is offered.
    const [size44] = await db<{ id: number; stock: number }[]>`
      select v.id, v.stock from variants v join products p on p.id = v.product_id where p.slug = 'the-reading-coat' and v.size = '44' order by v.colour_id limit 1`
    await db`update variants set stock = 0 where id = ${size44!.id}`
    // From 768 px the header's Bag opens the drawer over the page; on phones it opens the bag page,
    // so the change made from the page itself (below) is made at 1440 px only.
    const drawerOverPage = test.info().project.name === 'desktop'
    const sizes = page.getByRole('group', { name: /^Size(: \S+)?$/ })
    try {
      if (drawerOverPage) {
        // The gloves in the bag, for a change made from the page later on.
        await page.goto('/products/the-driving-gloves')
        await expect(async () => {
          await sizes.getByRole('button', { name: /^8( |$)/ }).click()
          await expect(page.getByRole('group', { name: 'Size: 8' })).toBeVisible({ timeout: 1000 })
        }).toPass({ timeout: 30_000 })
        await page.getByRole('main').getByRole('button', { name: 'Add to bag', exact: true }).first().click()
        await expect(page.getByRole('dialog', { name: 'Added to your bag' })).toBeVisible()
        await page.keyboard.press('Escape')
      }

      await page.goto('/products/the-reading-coat')
      await expect(async () => {
        await sizes.getByRole('button', { name: /^40( |$)/ }).click()
        await expect(page.getByRole('group', { name: 'Size: 40' })).toBeVisible({ timeout: 1000 })
      }).toPass({ timeout: 30_000 })

      // Men goes off in the office while the page is open.
      const office = await browser.newContext()
      const owner = await office.newPage()
      await keepOfficeOffShop(owner)
      await signIn(owner, 'owner', '/admin/sides')
      await turnSide(owner, 'men', false)
      await office.close()

      const main = page.getByRole('main')
      await main.getByRole('button', { name: 'Add to bag', exact: true }).first().click()
      await expect(main.getByRole('alert').filter({ hasText: 'This item is no longer available.' })).toBeVisible()
      // The heart says so too, and the page stays as it is: it is not drawn again as a missing page.
      await main.getByRole('button', { name: 'Add to wishlist' }).first().click()
      await expect(page.getByRole('region', { name: 'Notifications' })).toContainText('This item is no longer available.')
      await expect(page.getByRole('heading', { level: 1, name: /The Reading Coat/ })).toBeVisible()
      // Notify me for the sold-out size.
      await sizes.getByRole('button', { name: /^44( |$)/ }).click()
      const field = main.getByRole('textbox', { name: 'Email address or mobile number' })
      await field.fill(contact)
      await field.press('Enter')
      await expect(main.getByText('This item is no longer available.').last()).toBeVisible()

      if (drawerOverPage) {
        // An action that does change something draws the page again: as the closed-side page a fresh
        // visit gets, not the ordinary 404. Here, the gloves taken out of the bag in the drawer.
        await page.getByRole('banner').getByRole('link', { name: /^Bag/ }).first().click()
        const drawer = page.getByRole('dialog', { name: 'Your bag' })
        await drawer.getByRole('button', { name: 'Remove the Driving Gloves' }).click()
        await expect(page.getByRole('heading', { level: 1, name: CLOSED_PAGE })).toBeVisible()
        await expect(page.getByRole('heading', { level: 1, name: /find that page/ })).toHaveCount(0)
        await page.keyboard.press('Escape')
      }

      // Nothing was kept of any of it.
      const kept = await db<{ n: number }[]>`
        select ((select count(*) from cart_lines l join variants v on v.id = l.variant_id join products p on p.id = v.product_id
                  where p.slug = 'the-reading-coat' and l.added_at >= ${started})
              + (select count(*) from wishlist_items w join products p on p.id = w.product_id
                  where p.slug = 'the-reading-coat' and w.created_at >= ${started})
              + (select count(*) from notify_requests where contact = ${contact}))::int as n`
      expect(kept[0]!.n).toBe(0)

      // The next visit reaches the server and gets the closed-side page.
      const response = await page.goto('/products/the-reading-coat')
      expect(response?.status()).toBe(404)
      await expect(page.getByRole('heading', { level: 1, name: CLOSED_PAGE })).toBeVisible()
    } finally {
      await db`update variants set stock = ${size44!.stock} where id = ${size44!.id}`
    }
  })
})

test.describe('search names the side open (§8.1)', () => {
  test.beforeEach(() => test.skip(test.info().project.name !== 'desktop', 'Fetched without JavaScript: once is enough'))

  test('“women’s coats” finds the women’s coats, “men’s coats” finds nothing and does not name the side that is off', async ({ page, request }) => {
    await keepOfficeOffShop(page)
    await signIn(page, 'owner', '/admin/sides')
    await turnSide(page, 'men', false)
    const women = await fetchPage(request, '/search?q=women%E2%80%99s%20coats')
    for (const name of ['The Ink Coat', 'The Field Trench', 'The Check Overcoat', 'The Ecru Trench', 'The Swing Trench']) expect(women.html).toContain(name)
    const men = await fetchPage(request, '/search?q=men%E2%80%99s%20coats')
    expect(men.status).toBe(200)
    expect(men.html).not.toContain('The Reading Coat')
    expect(men.html).not.toContain('not selling')
  })
})

test.describe('the office (§20)', () => {
  test('the owner turns Men off with the numbers read, everyone sees the state, and only the owner can change it', async ({ page, browser }) => {
    test.setTimeout(180_000)
    await keepOfficeOffShop(page)
    await signIn(page, 'owner', '/admin/sides')
    await expect(page.getByRole('heading', { level: 1, name: 'Women and Men' })).toBeVisible()
    // The last change, or none since the shop opened.
    await expect(page.getByText(/^(Both sides have been on since the shop opened\.|\w+ was turned (on again|off) by Priya Nair on .+\.)/)).toBeVisible()
    await expect(page.getByRole('navigation').getByRole('link', { name: 'Women and Men' }).first()).toBeAttached()

    await page.getByRole('button', { name: 'Turn off Men', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Turn off Men?' })
    await expect(dialog).toBeVisible()
    // The numbers are the database's (the specs' catalogue adds men's pieces to the seed's).
    const count = async (side: string) => Number((await db<{ n: number }[]>`select count(*)::int as n from products where side = ${side} and status = 'active'`)[0]!.n)
    const [men, women, unisex] = [await count('men'), await count('women'), await count('unisex')]
    const withItems = Number(
      (
        await db<{ n: number }[]>`
          select count(*)::int as n from categories c where c.side = 'women' and not c.hidden and exists (
            select 1 from products p join categories c2 on c2.id = p.category_id where c2.slug = c.slug and p.status = 'active' and p.side in ('women', 'unisex'))`
      )[0]!.n,
    )
    const onShop = dialog.getByRole('region', { name: 'On the shop' })
    await expect(onShop).toContainText(men > 4 ? `${men} products are no longer sold. The Driving Gloves, for women and men, stay on sale.` : `${men} products are no longer sold: the Reading Coat`)
    if (men > 4) await expect(onShop.getByRole('link', { name: 'See them in Products' })).toHaveAttribute('href', '/admin/products?side=men')
    expect(unisex).toBe(1)
    await expect(onShop).toContainText(`The shop will then sell ${women + unisex} products: ${women} women’s and the Driving Gloves, in ${withItems} categories with items.`)
    await expect(onShop).toContainText('2 fabrics, Loden and Lambswool, leave the fabric pages: only men’s products use them.')
    await expect(dialog.getByRole('region', { name: 'Worth reading again' })).toContainText('Shirts & blouses and Trousers & skirts have no items')
    await expect(dialog.getByRole('link', { name: /Preview the shop with Men off/ })).toHaveAttribute('href', '/admin/preview/sides/women?off=men')
    // Esc closes it, and nothing changes.
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    expect((await sides()).men).toBe(true)

    await turnSide(page, 'men', false, 'Between seasons, until March')
    await expect(page.getByText('Men was turned off by Priya Nair on')).toBeVisible()
    const history = page.getByRole('region', { name: 'History' })
    await expect(history).toContainText('Men turned off by Priya Nair')
    await expect(history).toContainText('“Between seasons, until March”')
    // The only side on keeps no button.
    await expect(page.getByRole('button', { name: 'Turn off Women' })).toHaveCount(0)
    await expect(page.getByText('One side stays on. Turn Men on before turning Women off.')).toBeVisible()
    await axe(page)

    // Every office screen says so.
    const viewport = page.viewportSize()!
    for (const path of ['/admin', '/admin/products', '/admin/orders', '/admin/categories', '/admin/site/home']) {
      await page.goto(path)
      if (viewport.width < 768) await expect(page.getByText('Men is off. The shop shows Women only.')).toBeVisible()
      else await expect(page.getByRole('banner').getByRole('link', { name: 'Men is off', exact: true })).toBeVisible()
    }
    await page.goto('/admin/products')
    await expect(page.getByText('Not on sale while Men is off').first()).toBeVisible()

    // A manager and an assistant read the page but cannot change it.
    for (const who of ['manager', 'assistant'] as const) {
      const context = await browser.newContext({ viewport })
      const other = await context.newPage()
      await keepOfficeOffShop(other)
      await signIn(other, who, '/admin/sides')
      await expect(other.getByRole('heading', { level: 1, name: 'Women and Men' })).toBeVisible()
      await expect(other.getByText('Only owners can turn a side on or off.')).toBeVisible()
      await expect(other.getByRole('button', { name: /^Turn (on|off) / })).toHaveCount(0)
      await context.close()
    }

    // A customer asked to hear about a men's size, and it came back in stock while Men was off: the
    // request waits, and turning Men on answers it once, in the same change (§16, §19).
    const contact = `waiting.${test.info().project.name}@example.in`
    const [waiting] = await db<{ id: number }[]>`
      select v.id from variants v join products p on p.id = v.product_id where p.slug = 'the-reading-coat' and v.stock > 0 order by v.id limit 1`
    await db`delete from outbox where recipient = ${contact}`
    await db`delete from notify_requests where contact = ${contact}`
    await db`insert into notify_requests (variant_id, contact) values (${waiting!.id}, ${contact})`

    // The staff preview of Men on again.
    await page.goto('/admin/sides')
    const turnOn = page.getByRole('button', { name: 'Turn on Men', exact: true })
    await turnOn.click()
    const on = page.getByRole('dialog', { name: 'Turn on Men?' })
    await expect(on).toContainText(`${men} products go back on sale, with the prices and stock they have now.`)
    await expect(on).toContainText(/\d+ customers? asked to hear when a size is back, and it is in stock now\. (They are|Each is) sent one message, as promised\./)
    // The dialog in a one-side state: nothing for axe, and the keyboard stays inside it both ways.
    await axe(page, 'dialog[open]')
    for (const key of ['Tab', 'Shift+Tab']) {
      for (let i = 0; i < 12; i++) {
        await page.keyboard.press(key)
        expect(await on.evaluate((element) => element.contains(document.activeElement)), `${key} ${i + 1}`).toBe(true)
      }
    }
    const preview = on.getByRole('link', { name: /Preview the shop with Men on again/ })
    await expect(preview).toHaveAttribute('href', '/admin/preview/sides/men?on=men')
    await on.getByRole('button', { name: 'Go back' }).click()
    await expect(on).toBeHidden()

    await turnSide(page, 'men', true)
    // The waiting request was answered with one message, and is not answered again.
    const sent = await db<{ body: string }[]>`select body from outbox where template = 'back-in-stock' and recipient = ${contact}`
    expect(sent).toHaveLength(1)
    expect(sent[0]!.body).toContain('/products/the-reading-coat')
    const [answered] = await db<{ notified: boolean }[]>`select notified_at is not null as notified from notify_requests where contact = ${contact}`
    expect(answered!.notified).toBe(true)
    await db`delete from outbox where recipient = ${contact}`
    await db`delete from notify_requests where contact = ${contact}`
    await page.goto('/admin')
    await expect(page.getByRole('link', { name: 'Men is off', exact: true })).toHaveCount(0)
    await expect(page.getByText('Men is off. The shop shows Women only.')).toHaveCount(0)
  })
})
