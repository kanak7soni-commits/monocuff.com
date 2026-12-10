import { readdir, rm, rmdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import postgres from 'postgres'
import sharp from 'sharp'

/*
 * Products, photographs and stock in the office (ADMIN.md, screens 5 and 6), in the browser at
 * 1440 px (desktop project) and 390 px (phone project): a price and a sale price changed in the
 * office and shown by the shop at once; a product added, photographed, stocked, published and
 * opened in the shop without a rebuild; a sold-out size adjusted back into stock, and the Notify me
 * request answered; what an assistant may not do. Each test puts back what it changed, so the
 * other specs find the catalogue as seeded.
 */

const db = postgres(process.env.TEST_DATABASE_URL ?? 'postgres://tenter:tenter@127.0.0.1:5432/tenter_test', { max: 1 })
const PASSWORD = 'monocuff-office-2026'
const EMAIL = { owner: 'priya@monocuff.com', manager: 'arjun@monocuff.com', assistant: 'neha@monocuff.com' } as const

test.beforeEach(async () => {
  // Every test browser shares this machine's address: start each test with clean sign-in and Notify me counts.
  await db`delete from rate_limit_hits where bucket like 'staff-%' or bucket like 'notify:%'`
})

test.afterAll(async () => {
  await db.end()
})

async function signIn(page: Page, who: keyof typeof EMAIL, path: string) {
  await page.goto(path)
  await expect(page).toHaveURL(/\/admin\/sign-in/)
  await page.getByLabel('Email address').fill(EMAIL[who])
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).not.toHaveURL(/\/admin\/sign-in/)
}

async function axe(page: Page) {
  // The paper grain is a background image, which axe cannot see behind; it is set aside while it runs.
  const plain = await page.addStyleTag({ content: '*, *::before, *::after { background-image: none !important; }' })
  // A title streams in just after a client-side navigation: check the page once it has settled.
  await expect(page).not.toHaveTitle('')
  const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).analyze()
  await plain.evaluate((element) => (element as Element).remove())
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
}

/**
 * Removes a product a test added, with the photographs it uploaded: the server under test writes
 * them under public/uploads (src/server/storage), and nothing else would take them away again.
 */
async function removeProduct(slug: string) {
  const photos = await db<{ src: string }[]>`select i.src from product_images i join products p on p.id = i.product_id where p.slug = ${slug}`
  for (const { src } of photos) {
    if (!/^\/uploads\/products\/\d+\/[a-z0-9-]+\.jpg$/.test(src)) continue
    const file = join(process.cwd(), 'public', src)
    await rm(file, { force: true })
    if (!(await readdir(dirname(file)).catch(() => ['?'])).length) await rmdir(dirname(file)).catch(() => {})
  }
  await db`delete from products where slug = ${slug}`
}

/** Saves the price form on a product's office page. */
async function savePrice(page: Page, price: string, sale: string) {
  const form = page.getByRole('form', { name: 'Price' })
  await form.getByRole('textbox', { name: 'Price', exact: true }).fill(price)
  await form.getByLabel('Sale price').fill(sale)
  await form.getByRole('button', { name: 'Save price' }).click()
}

/**
 * Opens a shop page once and expects `text` on it: the catalogue is expired at once
 * ({ expire: 0 }), so the first load after a change renders afresh rather than serving the old page.
 */
async function shopShows(page: Page, path: string, text: string | RegExp) {
  await page.goto(path)
  await expect(page.getByRole('main')).toContainText(text)
}

test.describe('prices', () => {
  test('a manager changes a price and the product page shows it', async ({ page }) => {
    await signIn(page, 'manager', '/admin/products/the-check-overcoat')
    await expect(page.getByRole('heading', { level: 1, name: 'The Check Overcoat' })).toBeVisible()
    await savePrice(page, '56,500', '')
    await expect(page.getByText('The Check Overcoat now costs ₹56,500.').first()).toBeVisible()
    await shopShows(page, '/products/the-check-overcoat', '₹56,500')
    await expect(page.getByRole('main')).toContainText('Inclusive of all taxes')

    // A price that is not whole rupees is explained beside the field, and nothing changes.
    await page.goto('/admin/products/the-check-overcoat')
    await savePrice(page, '56,500.50', '')
    const price = page.getByRole('form', { name: 'Price' }).getByLabel('Price', { exact: true })
    await expect(price).toBeFocused()
    await expect(price).toHaveAttribute('aria-invalid', 'true')
    await expect(page.getByText('Enter whole rupees in figures, for example 68,500.')).toBeVisible()

    // Put back as seeded.
    await savePrice(page, '54,000', '')
    await expect(page.getByText('The Check Overcoat now costs ₹54,000.').first()).toBeVisible()
    await shopShows(page, '/products/the-check-overcoat', '₹54,000')
  })

  test('a sale price must be lower, and puts the product in Sale until it is taken off', async ({ page }) => {
    await signIn(page, 'owner', '/admin/products/the-check-overcoat')
    await savePrice(page, '54,000', '60,000')
    const sale = page.getByRole('form', { name: 'Price' }).getByLabel('Sale price')
    await expect(sale).toBeFocused()
    await expect(page.getByText('The sale price must be lower than the price.').first()).toBeVisible()

    await savePrice(page, '54,000', '43,200')
    await expect(page.getByText('The Check Overcoat now costs ₹43,200, reduced from ₹54,000.').first()).toBeVisible()
    await shopShows(page, '/women/sale', 'The Check Overcoat')
    const card = page.getByRole('listitem').filter({ hasText: 'The Check Overcoat' })
    await expect(card).toContainText('₹43,200')
    await expect(card).toContainText('₹54,000')
    await shopShows(page, '/products/the-check-overcoat', '₹43,200')

    // Taken off sale, it leaves Sale.
    await page.goto('/admin/products/the-check-overcoat')
    await savePrice(page, '54,000', '')
    await expect(page.getByText('The Check Overcoat now costs ₹54,000.').first()).toBeVisible()
    await page.goto('/women/sale')
    await expect(page.getByRole('main').getByText('The Check Overcoat')).toHaveCount(0)
  })
})

test.describe('a new product', () => {
  test('is added as a draft, photographed, stocked, published and opens in the shop', async ({ page }, testInfo) => {
    const suffix = testInfo.project.name
    const name = `The Atelier Cape ${suffix === 'phone' ? 'Two' : 'One'}`
    const slug = name.toLowerCase().replace(/\s+/g, '-')
    await removeProduct(slug)

    await signIn(page, 'manager', '/admin/products')
    await page.getByRole('link', { name: 'Add a product' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Add a product' })).toBeVisible()
    const form = page.getByRole('form', { name: 'New product' })
    await form.getByRole('textbox', { name: 'Name', exact: true }).fill(name)
    await expect(form.getByLabel('Web address')).toHaveValue(slug)
    await form.getByRole('textbox', { name: 'Fabric line' }).fill('in boiled wool')
    await form.getByLabel('Category').selectOption({ label: 'Coats & jackets' })
    await form.getByRole('textbox', { name: 'Price', exact: true }).fill('38,500')
    await form.getByRole('textbox', { name: 'Colour', exact: true }).fill('Ink')
    await form.getByRole('textbox', { name: 'Sizes', exact: true }).fill('S, M, L')
    await form.getByRole('textbox', { name: 'Summary' }).fill('A short cape in boiled wool that fastens with two horn toggles at the throat.')
    await form.getByRole('textbox', { name: 'Description', exact: true }).fill('A short cape in boiled wool.\n\nIt fastens with two horn toggles.')
    await form.getByRole('textbox', { name: 'Composition' }).fill('100% boiled wool')
    await form.getByRole('textbox', { name: 'Style code' }).fill(`0778-0${suffix === 'phone' ? 2 : 1}`)

    // A missing HSN code is explained beside its field, and focus goes there.
    await form.getByRole('button', { name: 'Save as draft' }).click()
    const hsn = form.getByRole('textbox', { name: 'HSN code' })
    await expect(hsn).toBeFocused()
    await expect(form.getByText('Enter the 4, 6 or 8-figure HSN code, for example 6202.')).toBeVisible()
    await expect(form.getByRole('textbox', { name: 'Summary' })).toHaveValue(/horn toggles/)
    await hsn.fill('6202')
    await form.getByRole('button', { name: 'Save as draft' }).click()

    await expect(page).toHaveURL(`/admin/products/${slug}`)
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
    await expect(page.getByRole('main').getByText('Draft', { exact: true }).first()).toBeVisible()
    await expect(page.getByText('Add a main photograph.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Publish' })).toBeDisabled()

    // A photograph: processed, stored and shown.
    const photo = await sharp({ create: { width: 1600, height: 2400, channels: 3, background: '#2b3248' } }).jpeg({ quality: 90 }).toBuffer()
    const upload = page.getByRole('form', { name: 'Upload a photograph' })
    await upload.getByLabel('Photograph', { exact: true }).setInputFiles({ name: 'cape-front.jpg', mimeType: 'image/jpeg', buffer: photo })
    await expect(upload.getByText(/1,600 by 2,400 pixels/)).toBeVisible()
    await expect(upload.getByLabel('Used as')).toHaveValue('main')
    await upload.getByRole('button', { name: 'Upload photograph' }).click()
    await expect(upload.getByLabel('Description')).toBeFocused()
    await upload.getByLabel('Description').fill(`A woman in the ${name} in ink, seen from the front against a pale wall`)
    await upload.getByRole('button', { name: 'Upload photograph' }).click()
    await expect(page.getByText('The photograph is added as the main photograph, first in the gallery.').first()).toBeVisible()
    const listed = page.getByRole('list', { name: `Photographs of ${name}` }).getByRole('img')
    await expect(listed).toHaveCount(1)
    await expect.poll(() => listed.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
    const [stored] = await db<{ src: string; width: number; height: number }[]>`
      select i.src, i.width, i.height from product_images i join products p on p.id = i.product_id where p.slug = ${slug}`
    expect(stored).toMatchObject({ width: 1600, height: 2400, src: expect.stringMatching(/^\/uploads\/products\//) })

    // Stock for size M, then publish.
    await page.locator('summary', { hasText: `the stock of ${name}, size M` }).click()
    const adjust = page.getByRole('form', { name: `Adjust the stock of ${name}, size M` })
    await adjust.getByLabel('Pieces received').fill('3')
    await expect(adjust.getByText('Stock goes from 0 to 3.')).toBeVisible()
    await adjust.getByRole('button', { name: /Save adjustment/ }).click()
    await expect(page.getByText(`Received: ${name}, size M now has 3 in stock.`).first()).toBeVisible()
    await expect(page.getByRole('button', { name: 'Publish' })).toBeEnabled()
    await page.getByRole('button', { name: 'Publish' }).click()
    const dialog = page.getByRole('dialog', { name: `Put ${name} in the shop?` })
    await expect(dialog).toContainText('Customers can find and buy it at once, at ₹38,500.')
    await dialog.getByRole('button', { name: `Publish ${name}` }).click()
    await expect(page.getByText(`${name} is in the shop.`).first()).toBeVisible()
    await expect(page.getByRole('link', { name: /View in the shop/ })).toBeVisible()

    // The shop opens it at once, without a rebuild, with its photograph.
    const opened = await page.goto(`/products/${slug}`)
    expect(opened?.status()).toBe(200)
    await expect(page.getByRole('main')).toContainText(name)
    await expect(page.getByRole('heading', { level: 1 })).toContainText(name)
    await expect(page.getByRole('main')).toContainText('₹38,500')
    const shopPhoto = page.getByRole('main').getByRole('img', { name: `A woman in the ${name} in ink, seen from the front against a pale wall` }).first()
    await expect.poll(() => shopPhoto.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)

    // Archived, it leaves the shop at once.
    await page.goto(`/admin/products/${slug}`)
    await page.getByRole('button', { name: 'Archive' }).click()
    await page.getByRole('dialog', { name: `Archive ${name}?` }).getByRole('button', { name: `Archive ${name}` }).click()
    await expect(page.getByText(`${name} is archived and no longer in the shop.`).first()).toBeVisible()
    await expect(page.getByRole('heading', { level: 2, name: 'History' })).toBeVisible()
    await expect(page.getByRole('main')).toContainText('Archived')
    // At once and with a real 404 (search engines drop it): the proxy reads the product list again
    // after a change in the office, rather than keeping it for its minute.
    const gone = await page.goto(`/products/${slug}`)
    expect(gone?.status()).toBe(404)
    await expect(page.getByRole('heading', { level: 1 })).not.toContainText(name)
    await expect(page.getByRole('button', { name: /Add to bag/ })).toHaveCount(0)

    // Taken away, with its photograph, so the other specs find the catalogue as seeded.
    await removeProduct(slug)
  })
})

test.describe('stock', () => {
  test('a sold-out size adjusted back into stock answers the customer waiting with Notify me', async ({ page, browser }, testInfo) => {
    const contact = `waiting.${testInfo.project.name}.${Date.now()}@example.in`
    const [l] = await db<{ id: number; stock: number }[]>`
      select v.id, v.stock from variants v join products p on p.id = v.product_id where p.slug = 'the-check-overcoat' and v.size = 'L'`
    expect(l!.stock).toBe(0)

    // A customer asks to be told.
    const shopper = await browser.newPage()
    await shopper.goto('/products/the-check-overcoat')
    await shopper.getByRole('group', { name: /^Size/ }).getByRole('button', { name: 'L Sold out' }).click()
    await shopper.getByRole('textbox', { name: 'Email address or mobile number' }).fill(contact)
    await shopper.getByRole('main').getByRole('button', { name: 'Notify me', exact: true }).click()
    await expect(shopper.getByText('Thank you. We will email you when size L is back in stock.')).toBeVisible()
    await shopper.close()

    // An assistant finds the size among those customers are waiting for, and receives two.
    await signIn(page, 'assistant', '/admin/stock?state=waiting')
    await expect(page.getByRole('link', { name: /With Notify me requests/ })).toHaveAttribute('aria-current', 'page')
    const row = page.getByRole('row').filter({ hasText: 'The Check Overcoat' }).filter({ hasText: '0391-14-01-L' })
    await expect(row).toContainText('1 request')
    await row.locator('summary').click()
    const adjust = page.getByRole('form', { name: 'Adjust the stock of The Check Overcoat, size L' })
    await expect(adjust.getByLabel('Why')).toHaveValue('received')
    await adjust.getByLabel('Pieces received').fill('2')
    await expect(adjust.getByText('Stock goes from 0 to 2. The customer who asked will be told it is back.')).toBeVisible()
    await adjust.getByLabel('Note').fill('Delivery from Guimarães')
    await adjust.getByRole('button', { name: /Save adjustment/ }).click()
    await expect(page.getByText('Received: The Check Overcoat, size L now has 2 in stock. One customer who asked has been told it is back.').first()).toBeVisible()

    // The customer who follows the link can buy size L at once.
    const shop = await browser.newPage()
    await shop.goto('/products/the-check-overcoat')
    const sizes = shop.getByRole('group', { name: /^Size/ })
    await expect(sizes.getByRole('button', { name: /^L\b/ })).toBeVisible()
    await expect(sizes.getByRole('button', { name: 'L Sold out' })).toHaveCount(0)
    await shop.close()

    // The message is in the outbox, once, and the request is answered.
    const sent = await db<{ channel: string; subject: string; body: string }[]>`select channel, subject, body from outbox where recipient = ${contact} and template = 'back-in-stock'`
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ channel: 'email', subject: 'The Check Overcoat, size L, is back in stock' })
    expect(sent[0]!.body).toContain('/products/the-check-overcoat')
    const [request] = await db<{ notified_at: Date | null }[]>`select notified_at from notify_requests where contact = ${contact}`
    expect(request!.notified_at).not.toBeNull()

    // Staff can read what the customer was sent in Messages.
    await page.goto(`/admin/messages?q=${encodeURIComponent(contact)}`)
    const message = page.getByRole('main').getByRole('row').filter({ hasText: 'The Check Overcoat, size L, is back in stock' })
    await expect(message).toHaveCount(1)
    await expect(message).toContainText(contact)

    // The size's history shows the delivery, by whom and why.
    await page.goto(`/admin/stock/${l!.id}`)
    await expect(page.getByRole('heading', { level: 1, name: 'The Check Overcoat, size L' })).toBeVisible()
    const latest = page.getByRole('table', { name: 'Stock history of The Check Overcoat, size L' }).getByRole('row').nth(1)
    await expect(latest).toContainText('+2')
    await expect(latest).toContainText('Received')
    await expect(latest).toContainText('Neha Kulkarni')
    await expect(latest).toContainText('Delivery from Guimarães')

    // Counted back to none, as seeded.
    const count = page.getByRole('form', { name: 'Adjust the stock of The Check Overcoat, size L' })
    await count.getByLabel('Why').selectOption('count')
    await count.getByLabel('Pieces counted on the shelf').fill('0')
    await count.getByRole('button', { name: /Save adjustment/ }).click()
    await expect(page.getByText('Stock count: The Check Overcoat, size L now has 0 in stock.').first()).toBeVisible()
    const [after] = await db<{ stock: number }[]>`select stock from variants where id = ${l!.id}`
    expect(after!.stock).toBe(0)
  })
})

test.describe('what an assistant may do', () => {
  test('an assistant sees prices and status but cannot change them, and cannot add products', async ({ page }) => {
    await signIn(page, 'assistant', '/admin/products/the-ink-coat')
    await expect(page.getByRole('heading', { level: 1, name: 'The Ink Coat' })).toBeVisible()
    await expect(page.getByText('Only managers and owners can change prices.')).toBeVisible()
    await expect(page.getByText('Only managers and owners can publish or archive products.')).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Price', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Save price' })).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Edit details' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^(Publish|Archive|Move to draft)$/ })).toHaveCount(0)
    await expect(page.getByRole('form', { name: 'Upload a photograph' })).toHaveCount(0)
    // Stock is theirs to adjust.
    await expect(page.locator('summary', { hasText: 'the stock of The Ink Coat in Ink, size M' })).toBeVisible()

    await page.goto('/admin/products')
    await expect(page.getByRole('link', { name: 'Add a product' })).toHaveCount(0)
    await page.goto('/admin/products/new')
    await expect(page).toHaveURL(/\/admin\/no-access/)
    await page.goto('/admin/products/the-ink-coat/details')
    await expect(page).toHaveURL(/\/admin\/no-access/)
  })

  test('the products, product and stock pages pass an accessibility check', async ({ page }) => {
    await signIn(page, 'owner', '/admin/products')
    await expect(page.getByRole('table', { name: 'Products' })).toBeVisible()
    await axe(page)
    await page.goto('/admin/products/the-driving-gloves')
    await expect(page.getByRole('heading', { level: 1, name: 'The Driving Gloves' })).toBeVisible()
    await axe(page)
    await page.goto('/admin/stock?state=low')
    await expect(page.getByRole('table', { name: 'Sizes with low stock' })).toBeVisible()
    await axe(page)
    await page.goto('/admin/products/new')
    await expect(page.getByRole('form', { name: 'New product' })).toBeVisible()
    await axe(page)
  })
})
