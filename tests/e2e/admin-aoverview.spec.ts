import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Browser, type Page } from '@playwright/test'
import postgres from 'postgres'
import { expectProfessionalCopy } from './helpers'

/*
 * The overview, customers and staff screens in the browser, at 1440 px (desktop project) and
 * 390 px (phone project): the overview's lists lead to the filtered Orders, Returns and Stock
 * screens; a customer found by mobile number, with their orders and returns leading to the
 * office's pages; an owner adds a staff member, who signs in with the temporary password and
 * chooses their own, then is deactivated and signed out; a manager cannot open Staff.
 */

const db = postgres(process.env.TEST_DATABASE_URL ?? 'postgres://tenter:tenter@127.0.0.1:5432/tenter_test', { max: 1 })
const PASSWORD = 'stitchford-office-2026'
const STAFF = { owner: 'priya@stitchford.com', manager: 'arjun@stitchford.com', assistant: 'neha@stitchford.com' } as const

test.beforeEach(async () => {
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
})

test.afterAll(async () => {
  await db.end()
})

const main = (page: Page) => page.getByRole('main')

async function axe(page: Page) {
  // The paper grain is a background image, which axe cannot see behind; it is set aside while it runs.
  const plain = await page.addStyleTag({ content: '*, *::before, *::after { background-image: none !important; }' })
  // A title streams in just after a client-side navigation: check the page once it has settled.
  await expect(page).not.toHaveTitle('')
  const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).analyze()
  await plain.evaluate((element) => (element as Element).remove())
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
}

async function check(page: Page) {
  await expectProfessionalCopy(page)
  await axe(page)
}

async function signIn(page: Page, email: string, password = PASSWORD) {
  await page.goto('/admin/sign-in')
  await page.getByLabel('Email address').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).not.toHaveURL(/\/admin\/sign-in/)
}

/** A browser of its own (cookies apart), at this project's size, signed in to the office. */
async function office(browser: Browser, email: string, viewport: { width: number; height: number } | null): Promise<Page> {
  const context = await browser.newContext({ viewport: viewport ?? undefined, locale: 'en-IN', timezoneId: 'Asia/Kolkata' })
  const page = await context.newPage()
  await signIn(page, email)
  return page
}

/* ───────────────────────── Data each test makes ───────────────────────── */

const istDate = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10)

/** A guest's paid order waiting to be packed, placed a minute ago (so it counts today). */
async function orderToPack(): Promise<{ id: string; number: string }> {
  const [next] = await db<{ n: number }[]>`select nextval('order_number_seq')::int as n`
  const number = `SF-${String(next!.n).padStart(4, '0')}`
  // The first moment of today in India, so it is today's oldest order to pack whatever other
  // specs have placed since, and the overview's short, oldest-first list always shows it.
  const placed = new Date(`${istDate(new Date())}T00:00:01+05:30`)
  const address = { fullName: 'Meera Iyer', mobile: '+919900155501', pin: '560001', line1: '22 Lavelle Road', line2: 'Ashok Nagar', landmark: null, city: 'Bengaluru', stateCode: '29', stateName: 'Karnataka' }
  const [order] = await db<{ id: string }[]>`
    insert into orders (number, email, mobile, status, payment_status, payment_method, delivery_method, delivery_fee, fee_gst_rate, delivery_fee_tax, subtotal, tax_total, igst, total,
      place_of_supply, shipping_address, estimated_delivery, placed_at, created_at)
    values (${number}, 'meera.iyer@example.in', '+919900155501', 'confirmed', 'paid', 'card', 'standard', 0, 5, 0, 99900, 4757, 4757, 99900,
      '29', ${db.json(address)}, ${istDate(new Date(Date.now() + 3 * 86_400_000))}, ${placed}, ${placed})
    returning id`
  return { id: order!.id, number }
}

/** A return with a pickup booked for tomorrow, on a delivered guest order. */
async function returnToPickUp(): Promise<string> {
  const order = await orderToPack()
  await db`update orders set status = 'delivered' where id = ${order.id}`
  const [line] = await db<{ id: number }[]>`
    insert into order_lines (order_id, product_slug, name, fabric_line, colour_name, size, size_label, image_src, image_alt, unit_price, quantity, gst_rate, taxable, tax, hsn)
    values (${order.id}, 'the-oxford-shirt', 'The Oxford Shirt', 'in Oxford cotton', 'White', 'M', 'Size M (40)', '/images/products/the-oxford-shirt/white-front.jpg', 'The Oxford Shirt in white, laid flat, seen from the front', 99900, 1, 5, 95143, 4757, '62052000')
    returning id`
  const [next] = await db<{ n: number }[]>`select nextval('return_number_seq')::int as n`
  const number = `RT-${String(next!.n).padStart(4, '0')}`
  const [ret] = await db<{ id: string }[]>`
    insert into returns (number, order_id, status, resolution, refund_to, refund_amount, pickup_date, pickup_address)
    select ${number}, ${order.id}, 'pickup_scheduled', 'refund', 'original', 99900, ${istDate(new Date(Date.now() + 86_400_000))}, shipping_address from orders where id = ${order.id}
    returning id`
  await db`insert into return_lines (return_id, order_line_id, quantity, reason, paid) values (${ret!.id}, ${line!.id}, 1, 'Too big', 99900)`
  return number
}

/** Sizes whose stock a test lowered, put back afterwards so the shop's own specs see the seed. */
const lowered: { id: number; stock: number }[] = []

/** A size of a product in the shop left with 2 pieces, through the stock ledger (restored after the test). */
async function lowSize(): Promise<number> {
  const [v] = await db<{ id: number; stock: number }[]>`
    select v.id, v.stock from variants v join products p on p.id = v.product_id
    where p.status = 'active' and v.stock > 3 order by v.id limit 1`
  await db`update variants set stock = 2 where id = ${v!.id}`
  await db`insert into stock_movements (variant_id, delta, stock_after, reason, note) values (${v!.id}, ${2 - v!.stock}, 2, 'correction', 'Count')`
  lowered.push({ id: v!.id, stock: v!.stock })
  return v!.id
}

test.afterEach(async () => {
  for (const { id, stock } of lowered.splice(0)) {
    const [now] = await db<{ stock: number }[]>`select stock from variants where id = ${id}`
    await db`update variants set stock = ${stock} where id = ${id}`
    await db`insert into stock_movements (variant_id, delta, stock_after, reason, note) values (${id}, ${stock - now!.stock}, ${stock}, 'correction', 'Count restored')`
  }
})

/* ───────────────────────── Journeys ───────────────────────── */

test.describe('the overview', () => {
  test('its figures and lists lead to the filtered Orders, Returns and Stock screens', async ({ browser, viewport }) => {
    const order = await orderToPack()
    const ret = await returnToPickUp()
    await lowSize()
    const arjun = await office(browser, STAFF.manager, viewport)
    await arjun.goto('/admin')
    await expect(arjun.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible()
    await expect(arjun).toHaveTitle('Overview | Stitchford office')
    await check(arjun)

    // Today's figures count the order placed a minute ago; their link lists today's orders.
    const today = main(arjun).getByRole('region', { name: 'Today', exact: true })
    await expect(today.getByText('Sales, including GST')).toBeVisible()
    await today.getByRole('link', { name: 'View today’s orders' }).click()
    const day = istDate(new Date())
    await expect(arjun).toHaveURL(`/admin/orders?from=${day}&to=${day}`)
    await expect(main(arjun).getByRole('link', { name: order.number, exact: true })).toBeVisible()

    // Orders to pack: the order itself, and the whole list oldest first.
    await arjun.goto('/admin')
    const toPack = main(arjun).getByRole('region', { name: 'Orders to pack' })
    await expect(toPack.getByRole('link', { name: order.number })).toHaveAttribute('href', `/admin/orders/${order.number}`)
    await toPack.getByRole('link', { name: /^View (all \d+ )?orders to pack$/ }).click()
    await expect(arjun).toHaveURL('/admin/orders?status=confirmed&sort=placed&dir=asc')
    await expect(arjun.getByRole('navigation', { name: 'Orders by status' }).getByRole('link', { name: /^To pack/ })).toHaveAttribute('aria-current', 'page')
    await expect(main(arjun).getByRole('link', { name: order.number, exact: true })).toBeVisible()

    // Returns to pick up: the return, and the list of pickups booked, earliest first.
    await arjun.goto('/admin')
    const pickups = main(arjun).getByRole('region', { name: 'Returns to pick up' })
    await pickups.getByRole('link', { name: `Return ${ret}` }).click()
    await expect(arjun).toHaveURL(`/admin/returns/${ret}`)
    await arjun.goBack()
    await main(arjun)
      .getByRole('region', { name: 'Returns to pick up' })
      .getByRole('link', { name: /^View (all \d+ )?returns? to pick up$/ })
      .click()
    await expect(arjun).toHaveURL('/admin/returns?status=pickup_scheduled&sort=pickup&dir=asc')
    await expect(main(arjun).getByRole('link', { name: ret, exact: true })).toBeVisible()

    // Low stock: the sizes with 3 or fewer left, fewest first.
    await arjun.goto('/admin')
    await main(arjun)
      .getByRole('region', { name: 'Low stock', exact: true })
      .getByRole('link', { name: /^View (all \d+ )?low-stock sizes$/ })
      .click()
    await expect(arjun).toHaveURL('/admin/stock?state=low&sort=stock&dir=asc')
    await expect(main(arjun).getByRole('table')).toContainText('Low stock')
    await arjun.context().close()
  })

  test('an assistant’s starts at what needs attention: the takings are for managers and owners', async ({ browser, viewport }) => {
    const neha = await office(browser, STAFF.assistant, viewport)
    await neha.goto('/admin')
    await expect(main(neha).getByRole('heading', { level: 2 }).first()).toHaveText('Needs attention')
    await expect(main(neha).getByRole('region', { name: 'Orders to pack' })).toBeVisible()
    await expect(main(neha)).not.toContainText(/Sales|Average order value/)
    await check(neha)
    await neha.goto('/admin/customers')
    await expect(main(neha).getByRole('columnheader', { name: 'Orders', exact: true })).toBeAttached()
    await expect(main(neha)).not.toContainText(/spent/i)
    await neha.goto('/admin/sales')
    await expect(neha).toHaveURL('/admin/no-access?section=sales')
    await neha.context().close()
  })
})

test.describe('customers', () => {
  test('a customer is found by mobile number, and their orders and returns lead to the office’s pages', async ({ browser, viewport }) => {
    const arjun = await office(browser, STAFF.manager, viewport)
    await arjun.goto('/admin/customers')
    await expect(arjun.getByRole('heading', { level: 1, name: 'Customers' })).toBeVisible()
    await check(arjun)

    const search = main(arjun).getByRole('search', { name: 'Find customers' })
    await search.getByLabel('Search').fill('98200 41873')
    await search.getByRole('button', { name: 'Apply filters' }).click()
    await expect(arjun).toHaveURL(/\/admin\/customers\?q=98200(\+|%20)41873/)
    const table = main(arjun).getByRole('table', { name: /Customers matching/ })
    await expect(table.getByRole('row')).toHaveCount(2)
    await table.getByRole('link', { name: 'Ananya Rao' }).click()

    await expect(arjun.getByRole('heading', { level: 1, name: 'Ananya Rao' })).toBeVisible()
    // On a phone, how to reach her comes before her orders; on a wide screen it is in the side column.
    const call = main(arjun).getByRole('link', { name: 'Call +91 98200 41873' })
    if ((viewport?.width ?? 1440) < 1280) await expect(call).toHaveAttribute('href', 'tel:+919820041873')
    else await expect(call).toHaveCount(0)
    await expect(main(arjun).getByRole('region', { name: 'Contact' })).toContainText('+91 98200 41873')
    await expect(main(arjun).getByRole('region', { name: 'Message preferences' })).toContainText('Order updates on WhatsApp')
    await expect(main(arjun).getByRole('region', { name: 'Saved addresses' })).toContainText('Carter Road, Bandra West')
    await check(arjun)
    await expect(main(arjun).getByRole('link', { name: 'RT-0119', exact: true })).toHaveAttribute('href', '/admin/returns/RT-0119')
    await main(arjun).getByRole('region', { name: 'Orders', exact: true }).getByRole('link', { name: 'SF-0396', exact: true }).click()
    await expect(arjun).toHaveURL('/admin/orders/SF-0396')
    await expect(arjun.getByRole('heading', { level: 1, name: 'Order SF-0396' })).toBeVisible()

    // Nobody, among customers with an account and guests alike.
    await arjun.goto('/admin/customers?q=no-such-person')
    await expect(main(arjun)).toContainText('No customers match these filters.')
    await expect(main(arjun).getByRole('link', { name: 'Show all customers' })).toHaveAttribute('href', '/admin/customers')
    await arjun.context().close()
  })
})

test.describe('staff', () => {
  test('an owner adds a staff member, who signs in with the temporary password, chooses their own, and is later deactivated', async ({ browser, viewport }) => {
    const email = `ravi.${Date.now().toString(36)}@example.in`
    const priya = await office(browser, STAFF.owner, viewport)
    await priya.goto('/admin/staff')
    await expect(priya.getByRole('heading', { level: 1, name: 'Staff' })).toBeVisible()
    await check(priya)

    await main(priya).getByRole('button', { name: 'Add staff member' }).click()
    const dialog = priya.getByRole('dialog', { name: 'Add staff member' })
    await expect(dialog.getByLabel('Full name')).toBeFocused()
    // A missing name is said beside the field, and focus goes there.
    await dialog.getByLabel('Email address').fill(email)
    await dialog.getByRole('button', { name: 'Add staff member' }).click()
    await expect(dialog.getByLabel('Full name')).toBeFocused()
    await expect(dialog.getByLabel('Full name')).toHaveAttribute('aria-invalid', 'true')
    await dialog.getByLabel('Full name').fill('Ravi Menon')
    // An assistant unless chosen otherwise.
    await expect(dialog.getByRole('radio', { name: /Assistant/ })).toBeChecked()
    await dialog.getByRole('radio', { name: /Manager/ }).check()
    await dialog.getByRole('button', { name: 'Add staff member' }).click()

    // Once added, the dialog no longer asks: it shows the password, once.
    const added = priya.getByRole('dialog', { name: 'Staff member added' })
    await expect(added.getByRole('heading', { name: 'Ravi Menon added as a manager.' })).toBeFocused()
    await expect(added).toContainText('Temporary password for Ravi Menon')
    await expect(added).toContainText('This password will not be shown again.')
    await axe(priya)
    const password = (await added.locator('p[translate="no"]').innerText()).trim()
    expect(password).toMatch(/^[a-z2-9]{4}(-[a-z2-9]{4}){3}$/)
    await added.getByRole('button', { name: 'Done' }).click()
    await expect(added).toBeHidden()
    const row = main(priya).getByRole('row').filter({ hasText: email })
    await expect(row).toContainText('Manager')
    await expect(row).toContainText('Temporary password')

    // Ravi signs in with it and must choose his own before anything else.
    const ravi = await (await browser.newContext({ viewport: viewport ?? undefined, locale: 'en-IN', timezoneId: 'Asia/Kolkata' })).newPage()
    await ravi.goto('/admin/sign-in')
    await ravi.getByLabel('Email address').fill(email)
    await ravi.getByLabel('Password', { exact: true }).fill(password)
    await ravi.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(ravi).toHaveURL(/\/admin\/password/)
    await expect(ravi.getByRole('heading', { level: 1, name: 'Set a new password' })).toBeVisible()
    await ravi.getByLabel('Temporary password').fill(password)
    await ravi.getByLabel('New password').fill('a quiet morning in the cutting room')
    await ravi.getByRole('button', { name: 'Save new password' }).click()
    await ravi.getByRole('link', { name: 'Continue to the office' }).click()
    await expect(ravi.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible()
    const nav = ravi.getByRole('navigation', { name: 'Stitchford office' })
    await expect(nav.getByRole('link', { name: 'Orders' })).toBeVisible()
    await expect(nav.getByRole('link', { name: 'Staff' })).toHaveCount(0)

    // Priya deactivates him: asked first, then he is signed out at once.
    await priya.reload()
    await main(priya).getByRole('row').filter({ hasText: email }).getByRole('link', { name: 'Ravi Menon' }).click()
    await expect(priya.getByRole('heading', { level: 1, name: 'Ravi Menon' })).toBeVisible()
    await expect(main(priya).getByRole('region', { name: 'Changes to this account' })).toContainText('Staff member added')
    await check(priya)
    await main(priya).getByRole('button', { name: 'Deactivate' }).click()
    const confirm = priya.getByRole('dialog', { name: 'Deactivate Ravi Menon?' })
    await expect(confirm).toContainText('is signed in on 1 device')
    await confirm.getByRole('button', { name: 'Deactivate Ravi Menon' }).click()
    await expect(priya.getByRole('status').filter({ hasText: 'Ravi Menon is deactivated and signed out.' })).toBeVisible()
    await expect(main(priya).locator('header').first()).toContainText('Deactivated')
    await expect(main(priya).getByRole('button', { name: 'Reactivate' })).toBeVisible()

    await ravi.goto('/admin/orders')
    await expect(ravi).toHaveURL(/\/admin\/sign-in/)

    // Reactivated: the new temporary password stays on screen while the page behind turns active.
    await main(priya).getByRole('button', { name: 'Reactivate' }).click()
    const again = priya.getByRole('dialog', { name: 'Reactivate Ravi Menon?' })
    await expect(again).toContainText('can sign in again as a manager')
    await again.getByRole('button', { name: 'Reactivate Ravi Menon' }).click()
    const reactivated = priya.getByRole('dialog', { name: 'Staff member reactivated' })
    await expect(reactivated.getByRole('heading', { name: 'Ravi Menon is active again.' })).toBeFocused()
    await expect(main(priya).locator('header').first()).toContainText('Active')
    await expect(main(priya).getByRole('button', { name: 'Reactivate' })).toHaveCount(0)
    const temporary = (await reactivated.locator('p[translate="no"]').innerText()).trim()
    expect(temporary).toMatch(/^[a-z2-9]{4}(-[a-z2-9]{4}){3}$/)
    expect(temporary).not.toBe(password)
    await reactivated.getByRole('button', { name: 'Done' }).click()
    await expect(reactivated).toBeHidden()
    await expect(main(priya).getByRole('button', { name: 'Reset password' })).toBeVisible()

    await ravi.getByLabel('Email address').fill(email)
    await ravi.getByLabel('Password', { exact: true }).fill(temporary)
    await ravi.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(ravi).toHaveURL(/\/admin\/password/)
    await ravi.context().close()
    await priya.context().close()
  })

  test('an owner cannot change their own role or deactivate themselves', async ({ browser, viewport }) => {
    const priya = await office(browser, STAFF.owner, viewport)
    const [me] = await db<{ id: string }[]>`select id from staff where email = ${STAFF.owner}`
    await priya.goto(`/admin/staff/${me!.id}`)
    await expect(priya.getByRole('heading', { level: 1, name: 'Priya Nair' })).toBeVisible()
    await expect(main(priya)).toContainText('This is your own account.')
    await expect(main(priya).getByRole('button', { name: 'Change role' })).toHaveCount(0)
    await expect(main(priya).getByRole('button', { name: 'Deactivate' })).toHaveCount(0)
    await priya.context().close()
  })

  test('a manager cannot open Staff', async ({ browser, viewport }) => {
    const arjun = await office(browser, STAFF.manager, viewport)
    await expect(arjun.getByRole('navigation', { name: 'Stitchford office' }).getByRole('link', { name: 'Staff' })).toHaveCount(0)
    await arjun.goto('/admin/staff')
    await expect(arjun).toHaveURL('/admin/no-access?section=staff')
    await expect(main(arjun)).toContainText('Staff is not included in the manager role.')
    const [priya] = await db<{ id: string }[]>`select id from staff where email = ${STAFF.owner}`
    await arjun.goto(`/admin/staff/${priya!.id}`)
    await expect(arjun).toHaveURL('/admin/no-access?section=staff')
    await expect(main(arjun)).not.toContainText('priya@stitchford.com')
    await arjun.context().close()
  })
})
