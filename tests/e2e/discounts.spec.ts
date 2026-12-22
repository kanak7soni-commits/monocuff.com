import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test'
import postgres from 'postgres'
import { closeDb, expectProfessionalCopy } from './helpers'

/*
 * Discounts (STITCHFORD.md §6) at 1440 px (desktop project) and 390 px (phone project): the offer
 * on two shirts, told on the product page and applied by itself; a code entered in the bag, refused
 * with the reason, carried to checkout and onto the order; a first-order code refused for a customer
 * who has ordered; and the office's Discounts section, whose changes the shop follows at once.
 */

const db = postgres(process.env.TEST_DATABASE_URL ?? 'postgres://tenter:tenter@127.0.0.1:5432/tenter_test', { max: 1 })
const PASSWORD = 'stitchford-office-2026'

test.beforeEach(async () => {
  await db`delete from rate_limit_hits where bucket like 'discount:%' or bucket like 'staff-%'`
})

test.afterAll(async () => {
  await db.end()
  await closeDb()
})

const main = (page: Page) => page.getByRole('main')

async function check(page: Page) {
  await expectProfessionalCopy(page)
  const plain = await page.addStyleTag({ content: '*, *::before, *::after { background-image: none !important; }' })
  await expect(page).not.toHaveTitle('')
  const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).analyze()
  await plain.evaluate((element) => (element as Element).remove())
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
}

/** Adds a size of a product; returns the bag's drawer. */
async function addToBag(page: Page, slug: string, size: string): Promise<Locator> {
  await page.goto(`/products/${slug}`)
  await expect(async () => {
    await page.getByRole('group', { name: /^Size(: \S+)?$/ }).getByRole('button', { name: size, exact: true }).click()
    await expect(page.getByRole('group', { name: `Size: ${size}` })).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 30_000 })
  await main(page).getByRole('button', { name: 'Add to bag', exact: true }).first().click()
  const drawer = page.getByRole('dialog', { name: /^(Added to your bag|Your bag)/ })
  await expect(drawer).toBeVisible()
  return drawer
}

async function enterCode(scope: Page | Locator, code: string) {
  const add = scope.getByRole('button', { name: 'Add a discount code' })
  if (await add.isVisible()) await add.click()
  const field = scope.getByRole('textbox', { name: 'Discount code' })
  await expect(field).toBeFocused()
  await field.fill(code)
  await scope.getByRole('button', { name: 'Apply', exact: true }).click()
}

async function fillAddress(page: Page, mobile: string) {
  const m = main(page)
  await m.getByLabel('Mobile number').fill(mobile)
  await m.getByLabel('Email address').fill('meera.iyer@example.in')
  await m.getByLabel('Full name').fill('Meera Iyer')
  await m.getByLabel('PIN code').fill('400050')
  await expect(m.getByLabel('City')).toHaveValue('Mumbai')
  await m.getByLabel('Flat, house no., building').fill('Flat 12, Sea View')
  await m.getByLabel('Street, area, locality').fill('Carter Road, Bandra West')
  await page.getByRole('radio', { name: 'Cash on delivery' }).check()
}

const placeButton = (page: Page) => page.getByRole('button', { name: /^(Pay ₹|Place order)/ })

/** A mobile number for this project's guest, so the two projects' orders never meet. */
const guestMobile = (project: string, last: number) => `99003 ${project === 'phone' ? 2 : 1}000${last}`

test.describe('on the shop', () => {
  test('two shirts get the offer, told on the product page and kept on the order', async ({ page }, info) => {
    // A shirt on Sale is not part of the offer, so its page does not mention it.
    await page.goto('/products/the-chambray-shirt')
    await expect(main(page).getByText('Inclusive of all taxes').first()).toBeVisible()
    await expect(main(page).getByText('Any 2 shirts for ₹1,799')).toHaveCount(0)

    const drawer = await addToBag(page, 'the-oxford-shirt', 'M')
    await expect(main(page).getByText('Any 2 shirts for ₹1,799', { exact: true })).toBeAttached()
    await expect(main(page).getByText('Applied automatically in your bag.')).toBeAttached()
    const summary = drawer.getByRole('region', { name: 'Order summary' })
    await expect(summary).toContainText('Add 1 more to get any 2 shirts for ₹1,799.')
    await drawer.getByRole('button', { name: 'Increase quantity of the Oxford Shirt' }).click()
    await expect(summary).toContainText('Any 2 shirts for ₹1,799')
    await expect(summary).toContainText('−₹199')
    await expect(summary).toContainText('Total₹1,799')
    await check(page)

    await drawer.getByRole('link', { name: 'Go to checkout' }).click()
    await page.waitForURL(/\/checkout(\?|$)/)
    await fillAddress(page, guestMobile(info.project.name, 1))
    await placeButton(page).click()
    await page.waitForURL(/\/order\/SF-\d+$/)
    await expect(page.getByRole('heading', { level: 1, name: /^Thank you/ })).toBeVisible()
    const total = page.getByRole('region', { name: 'Order summary' }).filter({ visible: true }).first()
    await expect(total).toContainText('Any 2 shirts for ₹1,799')
    await expect(total).toContainText('−₹199')
    await check(page)
  })

  test('a code is refused with the reason, then applied, and can be removed at checkout', async ({ page }) => {
    const drawer = await addToBag(page, 'the-linen-shirt', 'M')
    await enterCode(drawer, 'nosuchcode')
    const field = drawer.getByRole('textbox', { name: 'Discount code' })
    await expect(drawer.getByText('This code is not recognised. Please check it and try again.')).toBeVisible()
    await expect(field).toHaveAttribute('aria-invalid', 'true')
    await expect(field).toBeFocused()
    await check(page)

    // Typed in small letters: 10% off ₹1,199.
    await enterCode(drawer, 'welcome10')
    await expect(drawer.getByText('WELCOME10 applied')).toBeVisible()
    const summary = drawer.getByRole('region', { name: 'Order summary' })
    await expect(summary).toContainText('Code WELCOME10−₹120')
    await expect(summary).toContainText('Total₹1,079')

    // The bag's page and checkout hold the same code and total.
    await page.goto('/bag')
    await expect(main(page).getByText('WELCOME10 applied')).toBeVisible()
    await check(page)
    await page.goto('/checkout')
    await expect(placeButton(page)).toHaveText('Pay ₹1,079')
    const phone = (page.viewportSize()?.width ?? 1440) < 1080
    if (phone) await page.getByRole('button', { name: /Show order summary/ }).click()
    await check(page)
    await page.getByRole('button', { name: 'Remove code WELCOME10' }).filter({ visible: true }).click()
    await expect(placeButton(page)).toHaveText('Pay ₹1,199')
    await expect(page.getByRole('button', { name: 'Add a discount code' }).filter({ visible: true })).toBeFocused()
  })

  test('the offer is used when it saves more than the code, and the bag says so', async ({ page }) => {
    const drawer = await addToBag(page, 'the-linen-shirt', 'L')
    await enterCode(drawer, 'WELCOME10')
    await expect(drawer.getByText('WELCOME10 applied')).toBeVisible()
    await drawer.getByRole('button', { name: 'Increase quantity of the Linen Shirt' }).click()
    await expect(drawer.getByText('Any 2 shirts for ₹1,799 saves you more, so WELCOME10 was not used.')).toBeVisible()
    await expect(drawer.getByRole('region', { name: 'Order summary' })).toContainText('Total₹1,799')
  })

  test('a code for a first order is refused for a customer who has ordered, before anything is placed', async ({ page }) => {
    const drawer = await addToBag(page, 'the-poplin-shirt', 'M')
    await enterCode(drawer, 'WELCOME10')
    await expect(drawer.getByText('WELCOME10 applied')).toBeVisible()
    await drawer.getByRole('link', { name: 'Go to checkout' }).click()
    await page.waitForURL(/\/checkout(\?|$)/)
    // The sample customer's number: known only once it is given.
    await fillAddress(page, '98200 41873')
    await placeButton(page).click()
    await expect(main(page).getByRole('alert').filter({ hasText: 'This code is valid on your first order only.' })).toBeVisible()
    await expect(page).toHaveURL(/\/checkout/)
    // The bag's drawer stays in the page, closed, as it was; it reads the bag again when it opens.
    await expect(page.getByText('WELCOME10 applied').filter({ visible: true })).toHaveCount(0)
    await check(page)
  })
})

/* ───────────────────────── The office ───────────────────────── */

async function office(browser: Browser, page: Page, email: string): Promise<Page> {
  const context = await browser.newContext({ viewport: page.viewportSize() ?? undefined, locale: 'en-IN', timezoneId: 'Asia/Kolkata' })
  const own = await context.newPage()
  await own.goto('/admin/sign-in')
  await own.getByLabel('Email address').fill(email)
  await own.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await own.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(own).not.toHaveURL(/\/admin\/sign-in/)
  return own
}

test.describe('in the office', () => {
  test('a manager adds a code; the shop accepts it at once, and stops when it is paused', async ({ page, browser }, info) => {
    const code = info.project.name === 'phone' ? 'PHONE20' : 'DESKTOP20'
    await db`delete from discounts where code = ${code}`
    const manager = await office(browser, page, 'arjun@stitchford.com')
    await manager.goto('/admin/discounts')
    await expect(manager.getByRole('heading', { level: 1, name: 'Discounts' })).toBeVisible()
    await expect(main(manager).getByRole('link', { name: 'Any 2 shirts for ₹1,799' })).toBeVisible()
    await expect(main(manager).getByRole('link', { name: 'WELCOME10' })).toBeVisible()
    await check(manager)

    await main(manager).getByRole('link', { name: 'Add discount' }).click()
    await expect(manager.getByRole('heading', { level: 1, name: 'Add discount' })).toBeVisible()
    const outcome = manager.getByRole('region', { name: 'What customers see' })
    await expect(outcome).toContainText('Complete the details above')
    // Nothing typed: every field says what it needs.
    await manager.getByRole('button', { name: 'Add discount' }).click()
    await expect(manager.getByText('Enter a code of 3 to 20 letters and numbers, for example WELCOME10.')).toBeVisible()
    await expect(manager.getByText('Enter a whole percentage from 1 to 90.')).toBeVisible()
    await check(manager)

    await manager.getByLabel('Code', { exact: true }).fill(code.toLowerCase())
    await expect(manager.getByLabel('Code', { exact: true })).toHaveValue(code)
    await manager.getByLabel('Percentage off').fill('20')
    await manager.getByLabel('Maximum discount').fill('150')
    await expect(outcome).toContainText('20% off your order, up to ₹150')
    await expect(outcome).toContainText(/1 × The [A-Z][\w ]+: ₹[\d,]+ instead of ₹[\d,]+, a saving of ₹150\./)
    await manager.getByRole('button', { name: 'Add discount' }).click()
    await manager.waitForURL(/\/admin\/discounts\/\d+$/)
    await expect(manager.getByRole('heading', { level: 1, name: code })).toBeVisible()
    await expect(main(manager).getByText('Customers can use this code now. No end date.')).toBeVisible()
    await check(manager)

    const drawer = await addToBag(page, 'the-linen-shirt', 'S')
    await enterCode(drawer, code)
    await expect(drawer.getByText(`${code} applied`)).toBeVisible()
    await expect(drawer.getByRole('region', { name: 'Order summary' })).toContainText(`Code ${code}−₹150`)

    await main(manager).getByRole('button', { name: 'Pause' }).click()
    await expect(main(manager).getByText('Paused. Customers who enter this code are told that it is currently unavailable.')).toBeVisible()
    await page.goto('/bag')
    await expect(main(page).getByText('This code is currently unavailable.')).toBeVisible()
    await expect(main(page).getByRole('region', { name: 'Order summary' })).toContainText('Total₹1,199')

    // No order used it, so it can be removed.
    await main(manager).getByRole('button', { name: 'Remove discount' }).click()
    await manager.getByRole('dialog').getByRole('button', { name: `Remove ${code}` }).click()
    await manager.waitForURL(/\/admin\/discounts$/)
    await expect(main(manager).getByRole('link', { name: code })).toHaveCount(0)
    await manager.context().close()
  })

  test('an assistant sees the discounts and changes nothing', async ({ page, browser }) => {
    const assistant = await office(browser, page, 'neha@stitchford.com')
    await assistant.goto('/admin/discounts')
    await expect(main(assistant).getByText('Only managers and owners can change them.')).toBeVisible()
    await expect(main(assistant).getByRole('link', { name: 'Add discount' })).toHaveCount(0)
    await main(assistant).getByRole('link', { name: 'WELCOME10' }).click()
    await expect(assistant.getByRole('heading', { level: 1, name: 'WELCOME10' })).toBeVisible()
    await expect(assistant.getByLabel('Percentage off')).toBeDisabled()
    await expect(main(assistant).getByRole('button', { name: /^(Pause|Remove discount|Save)/ })).toHaveCount(0)
    await check(assistant)
    await assistant.goto('/admin/discounts/new')
    await expect(assistant).toHaveURL(/\/admin\/no-access/)
    await assistant.context().close()
  })
})
