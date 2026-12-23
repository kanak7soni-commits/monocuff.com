import { readdir, rm, rmdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, tick, type Page } from './base'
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
const PASSWORD = 'stitchford-office-2026'
const EMAIL = { owner: 'priya@stitchford.com', manager: 'arjun@stitchford.com', assistant: 'neha@stitchford.com' } as const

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

/** Gives a shirt in the shop a record of one price for the last 90 days (src/lib/prior-price.ts), at which it sells now. */
async function onlyOfferedAt(slug: string, price: number) {
  await db.begin(async (tx) => {
    const [row] = await tx<{ id: number }[]>`
      update products set price = ${price}, compare_at_price = null, prior_price = null, reduced_since = null where slug = ${slug} returning id`
    await tx`delete from product_prices where product_id = ${row!.id}`
    await tx`insert into product_prices (product_id, price, starts_at) values (${row!.id}, ${price}, now() - interval '90 days')`
  })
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
    await signIn(page, 'manager', '/admin/products/the-striped-oxford')
    await expect(page.getByRole('heading', { level: 1, name: 'The Striped Oxford' })).toBeVisible()
    await savePrice(page, '1,099', '')
    await expect(page.getByText('Price saved. The Striped Oxford is now ₹1,099.').first()).toBeVisible()
    await shopShows(page, '/products/the-striped-oxford', '₹1,099')
    await expect(page.getByRole('main')).toContainText('Inclusive of all taxes')

    // A price that is not whole rupees is explained beside the field, and nothing changes.
    await page.goto('/admin/products/the-striped-oxford')
    await savePrice(page, '1,099.50', '')
    const price = page.getByRole('form', { name: 'Price' }).getByLabel('Price', { exact: true })
    await expect(price).toBeFocused()
    await expect(price).toHaveAttribute('aria-invalid', 'true')
    await expect(page.getByText('Enter a whole number of rupees, for example 1,199.')).toBeVisible()

    // Put back as seeded.
    await savePrice(page, '1,049', '')
    await expect(page.getByText('Price saved. The Striped Oxford is now ₹1,049.').first()).toBeVisible()
    await shopShows(page, '/products/the-striped-oxford', '₹1,049')
  })

  test('a sale price must be lower, shows the price it was cut from, and puts the product in Sale until it is taken off', async ({ page }) => {
    // Offered at ₹1,049 alone for the last 90 days, whatever an earlier run tried.
    await onlyOfferedAt('the-striped-oxford', 1_049_00)
    await signIn(page, 'owner', '/admin/products/the-striped-oxford')
    await savePrice(page, '1,049', '1,199')
    const sale = page.getByRole('form', { name: 'Price' }).getByLabel('Sale price')
    await expect(sale).toBeFocused()
    await expect(page.getByText('The sale price must be lower than the price.').first()).toBeVisible()

    // The form says what customers will see before it is saved: the regular price raised with the cut is no "was" price.
    const priceForm = page.getByRole('form', { name: 'Price' })
    await priceForm.getByRole('textbox', { name: 'Price', exact: true }).fill('1,299')
    await sale.fill('849')
    await expect(priceForm).toContainText('Customers pay ₹849, was ₹1,049 (19% off). The Striped Oxford appears in Sale.')
    await sale.fill('1,099')
    await expect(priceForm).toContainText('Customers pay ₹1,099. No “was” price is shown and the product does not appear in Sale, because its lowest price in the last 30 days was ₹1,049.')

    await savePrice(page, '1,049', '849')
    await expect(page.getByText('Price saved. The Striped Oxford is now ₹849, was ₹1,049, and appears in Sale.').first()).toBeVisible()
    const record = page.getByRole('region', { name: 'Price history' })
    await expect(record.getByRole('row').nth(1)).toContainText('₹849, was ₹1,049')
    await expect(record.getByRole('row').nth(1)).toContainText('Current')
    await axe(page)
    await shopShows(page, '/men/sale', 'The Striped Oxford')
    const card = page.getByRole('listitem').filter({ hasText: 'The Striped Oxford' })
    await expect(card).toContainText('₹849')
    await expect(card).toContainText('was ₹1,049')
    await shopShows(page, '/products/the-striped-oxford', '₹849')
    await expect(page.getByRole('main')).toContainText('was ₹1,049')

    // A higher sale price within the 30 days shows no "was" price, and the shirt leaves Sale.
    await page.goto('/admin/products/the-striped-oxford')
    await savePrice(page, '1,049', '949')
    await expect(page.getByText('Price saved. The Striped Oxford is now ₹949, with no “was” price.').first()).toBeVisible()
    await page.goto('/men/sale')
    await expect(page.getByRole('main').getByText('The Striped Oxford')).toHaveCount(0)
    await shopShows(page, '/products/the-striped-oxford', '₹949')
    await expect(page.getByRole('main')).not.toContainText('was ₹')

    // Taken off sale, it costs its regular price again.
    await page.goto('/admin/products/the-striped-oxford')
    await savePrice(page, '1,049', '')
    await expect(page.getByText('Price saved. The Striped Oxford is now ₹1,049.').first()).toBeVisible()
    await page.goto('/men/sale')
    await expect(page.getByRole('main').getByText('The Striped Oxford')).toHaveCount(0)
    await onlyOfferedAt('the-striped-oxford', 1_049_00)
  })
})

test.describe('a new product', () => {
  test('is added as a draft, photographed, stocked, published and opens in the shop', async ({ page }, testInfo) => {
    const suffix = testInfo.project.name
    const name = `The Dobby Shirt ${suffix === 'phone' ? 'Two' : 'One'}`
    const slug = name.toLowerCase().replace(/\s+/g, '-')
    await removeProduct(slug)

    await signIn(page, 'manager', '/admin/products')
    await page.getByRole('link', { name: 'Add product' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Add product' })).toBeVisible()
    const form = page.getByRole('form', { name: 'New product' })
    await form.getByRole('textbox', { name: 'Name', exact: true }).fill(name)
    await expect(form.getByLabel('Web address')).toHaveValue(slug)
    await form.getByRole('combobox', { name: 'Category' }).selectOption({ label: 'Formal shirts' })
    await form.getByRole('textbox', { name: 'Colour (optional)', exact: true }).fill('White')
    // A new shirt starts with the live size chart's sizes.
    await expect(form.getByRole('textbox', { name: 'Sizes', exact: true })).toHaveValue('S, M, L, XL, XXL, 3XL')
    await form.getByRole('textbox', { name: 'Price' }).fill('949')
    await form.getByRole('textbox', { name: 'Sizes', exact: true }).fill('S, M, L')
    await form.getByRole('textbox', { name: 'Style code' }).fill(`FM-49${suffix === 'phone' ? 2 : 1}`)
    await form.getByRole('button', { name: 'Save draft' }).click()

    await expect(page).toHaveURL(`/admin/products/${slug}`)
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
    await expect(page.getByRole('main').getByText('Draft', { exact: true }).first()).toBeVisible()
    // What it still needs is listed, each a link to where it is added.
    await expect(page.getByText('Before you publish this product, add:')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Publish' })).toBeDisabled()
    await expect(page.getByRole('main').getByRole('link', { name: 'Main photograph', exact: true })).toBeVisible()
    await page.getByRole('main').getByRole('link', { name: 'Summary', exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`/admin/products/${slug}/details#product-summary$`))
    const details = page.getByRole('form', { name: 'Product details' })
    await expect(details.getByRole('textbox', { name: 'HSN code' })).toHaveValue('62052000')
    await details.getByRole('textbox', { name: 'Fabric line' }).fill('in cotton dobby')
    await details.getByRole('textbox', { name: 'Summary' }).fill('A formal shirt in a cotton dobby with a small woven dot, a spread collar and a curved hem.')
    await details.getByRole('textbox', { name: 'Description', exact: true }).fill('A formal shirt in cotton dobby.\n\nIt has a spread collar and a curved hem.')
    await details.getByRole('textbox', { name: 'Composition' }).fill('100% cotton')
    // The measurements start from the size chart, for the sizes it has, and can be corrected.
    await details.getByRole('button', { name: 'Fill from the size chart' }).click()
    await expect(details.getByLabel('Measurement 1', { exact: true })).toHaveValue('Chest, laid flat')
    await expect(details.getByLabel('Measurement 1 in size M, in centimetres')).toHaveValue(/^\d+(\.5)?$/)
    await details.getByLabel('Measurement 1 in size M, in centimetres').fill('54')
    await details.getByRole('button', { name: 'Save changes' }).click()
    await expect(page).toHaveURL(`/admin/products/${slug}`)

    // A photograph: processed, stored and shown.
    const photo = await sharp({ create: { width: 1600, height: 2400, channels: 3, background: '#2b3248' } }).jpeg({ quality: 90 }).toBuffer()
    const upload = page.getByRole('form', { name: 'Upload photographs' })
    await upload.getByLabel('Photographs', { exact: true }).setInputFiles({ name: 'dobby-front.jpg', mimeType: 'image/jpeg', buffer: photo })
    await expect(upload.getByText(/1,600 by 2,400 pixels/)).toBeVisible()
    await expect(upload.getByLabel('Used as')).toHaveValue('main')
    await upload.getByRole('button', { name: 'Upload photograph' }).click()
    await expect(upload.getByLabel('Description')).toBeFocused()
    await upload.getByLabel('Description').fill(`${name} in white, laid flat, seen from the front`)
    await upload.getByRole('button', { name: 'Upload photograph' }).click()
    await expect(page.getByText('Photograph uploaded.').first()).toBeVisible()
    const listed = page.getByRole('list', { name: `Photographs of ${name}` }).getByRole('img')
    await expect(listed).toHaveCount(1)
    await expect.poll(() => listed.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
    const [stored] = await db<{ src: string; width: number; height: number }[]>`
      select i.src, i.width, i.height from product_images i join products p on p.id = i.product_id where p.slug = ${slug}`
    expect(stored).toMatchObject({ width: 1600, height: 2400, src: expect.stringMatching(/^\/uploads\/products\//) })

    // Staff see the draft as customers will, and cannot buy it; the shop does not open it.
    await page.goto(`/admin/preview/products/${slug}`)
    await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toContainText(name)
    await expect(page.getByRole('main').getByRole('button', { name: 'Add to bag' }).first()).toBeDisabled()
    expect((await page.goto(`/products/${slug}`))?.status()).toBe(404)
    await page.goto(`/admin/products/${slug}`)

    // Stock for size M, then publish.
    await page.locator('summary', { hasText: `the stock of ${name}, size M` }).click()
    const adjust = page.getByRole('form', { name: `Adjust the stock of ${name}, size M` })
    await adjust.getByLabel('Quantity received').fill('3')
    await expect(adjust.getByText('Stock will change from 0 to 3.')).toBeVisible()
    await adjust.getByRole('button', { name: /Save adjustment/ }).click()
    await expect(page.getByText(`Stock updated. ${name}, size M, now has 3 in stock.`).first()).toBeVisible()
    await expect(page.getByRole('button', { name: 'Publish' })).toBeEnabled()
    await page.getByRole('button', { name: 'Publish' }).click()
    const dialog = page.getByRole('dialog', { name: `Publish ${name}?` })
    await expect(dialog).toContainText('Customers will be able to view and buy it immediately, at ₹949.')
    await dialog.getByRole('button', { name: `Publish ${name}` }).click()
    await expect(page.getByText(`${name} published.`).first()).toBeVisible()
    await expect(page.getByRole('link', { name: /View product page/ })).toBeVisible()

    // The shop opens it at once, without a rebuild, with its photograph.
    const opened = await page.goto(`/products/${slug}`)
    expect(opened?.status()).toBe(200)
    await expect(page.getByRole('main')).toContainText(name)
    await expect(page.getByRole('heading', { level: 1 })).toContainText(name)
    await expect(page.getByRole('main')).toContainText('₹949')
    const shopPhoto = page.getByRole('main').getByRole('img', { name: `${name} in white, laid flat, seen from the front` }).first()
    await expect.poll(() => shopPhoto.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)

    // Archived, it leaves the shop at once.
    await page.goto(`/admin/products/${slug}`)
    await page.getByRole('button', { name: 'Archive' }).click()
    await page.getByRole('dialog', { name: `Archive ${name}?` }).getByRole('button', { name: `Archive ${name}` }).click()
    await expect(page.getByText(`${name} archived. It is no longer visible to customers.`).first()).toBeVisible()
    await expect(page.getByRole('heading', { level: 2, name: 'History', exact: true })).toBeVisible()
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

test.describe('what the product page says', () => {
  test('a badge, more details, the rule on returns and the products shown with it reach the shop, and leave it again', async ({ page }) => {
    const slug = 'the-poplin-shirt'
    const [seeded] = await db<{ label: string | null; details: Record<string, unknown> }[]>`select label, details from products where slug = ${slug}`
    const restore = () => db`update products set label = ${seeded!.label}, details = ${db.json(seeded!.details as never)}, version = version + 1 where slug = ${slug}`
    try {
      await signIn(page, 'manager', `/admin/products/${slug}/details`)
      const form = page.getByRole('form', { name: 'Product details' })
      await form.getByLabel('Badge').fill('Limited edition')
      await form.getByRole('button', { name: 'Add a detail' }).click()
      await form.getByLabel('Name', { exact: true }).last().fill('Buttons')
      await form.getByLabel('Detail', { exact: true }).last().fill('Corozo nut')
      await form.getByLabel('Returns', { exact: true }).selectOption('none')
      const also = form.getByRole('group', { name: 'You may also like' })
      await form.getByRole('button', { name: 'Add products' }).last().click()
      const picker = page.getByRole('dialog', { name: 'Add products' })
      for (const name of ['The Denim Shirt', 'The Linen Shirt']) {
        await picker.getByLabel('Search products').fill(name)
        await tick(picker.getByRole('checkbox', { name: new RegExp(`^${name}`) }))
      }
      await axe(page)
      await picker.getByRole('button', { name: 'Add 2 products' }).click()
      await expect(picker).toBeHidden()
      await also.getByRole('button', { name: /^Move The Linen Shirt.* up$/ }).click()
      await axe(page)
      await form.getByRole('button', { name: 'Save changes' }).click()
      await expect(page).toHaveURL(`/admin/products/${slug}`)
      await expect(page.getByRole('main')).toContainText('Badge, You may also like, more details and whether it can be returned')

      await shopShows(page, `/products/${slug}`, 'This item cannot be returned or exchanged, unless it is faulty, delivered late or not what you ordered.')
      const details = page.getByRole('main').getByRole('button', { name: 'Product details' }).or(page.locator('summary', { hasText: 'Product details' })).first()
      // On a computer two panels above it open as the page finishes loading, which moves this one while it is pressed.
      await expect(async () => {
        if (!(await page.getByText('Corozo nut').isVisible())) await details.click()
        await expect(page.getByText('Corozo nut')).toBeVisible({ timeout: 1000 })
      }).toPass()
      await expect(page.getByRole('region', { name: 'You may also like' }).getByRole('link', { name: /The (Linen|Denim) Shirt/ }).first()).toContainText('The Linen Shirt')
      // Said again in the bag, before it is paid for.
      await page.getByRole('main').getByRole('button', { name: 'M', exact: true }).click()
      await page.getByRole('main').getByRole('button', { name: 'Add to bag' }).first().click()
      await expect(page.getByRole('dialog').getByText('Not returnable unless faulty, delivered late or not what you ordered.')).toBeVisible()
      await shopShows(page, '/men/formal-shirts', 'Limited edition')

      // Taken off in the office, the shop says what it said before.
      await page.goto(`/admin/products/${slug}/details`)
      await form.getByLabel('Badge').fill(seeded!.label ?? '')
      await form.getByLabel('Returns', { exact: true }).selectOption('policy')
      for (const name of ['Buttons', 'The Linen Shirt', 'The Denim Shirt']) await form.getByRole('button', { name: `Remove ${name}`, exact: true }).click()
      await form.getByRole('button', { name: 'Save changes' }).click()
      await expect(page).toHaveURL(`/admin/products/${slug}`)
      await shopShows(page, `/products/${slug}`, 'Free returns within 15 days, with doorstep pickup.')
      await expect(page.getByRole('main')).not.toContainText('cannot be returned')
    } finally {
      await restore()
    }
  })
})

test.describe('the composition', () => {
  test('is corrected with Fabric details, never against it, and is read in the shop', async ({ page }) => {
    const slug = 'the-poplin-shirt'
    const [seeded] = await db<{ details: Record<string, unknown> }[]>`select details from products where slug = ${slug}`
    try {
      await signIn(page, 'manager', `/admin/products/${slug}/details`)
      const form = page.getByRole('form', { name: 'Product details' })
      const outer = form.getByRole('textbox', { name: 'Fabric details' })
      await form.getByRole('textbox', { name: 'Composition' }).fill('98% cotton, 2% elastane, 110 g per square metre')
      await form.getByRole('button', { name: 'Save changes' }).click()
      await expect(form.getByText('Fabric details says 100% cotton poplin, but Composition says 98% cotton, 2% elastane. Please correct one of them.')).toBeVisible()
      await expect(outer).toBeFocused()
      await outer.fill('Cotton poplin, woven in Coimbatore, Tamil Nadu')
      await form.getByRole('button', { name: 'Save changes' }).click()
      await expect(page).toHaveURL(`/admin/products/${slug}`)
      await expect(page.getByRole('main')).toContainText('Composition and fabric details')

      await page.goto(`/products/${slug}`)
      const fabric = page.locator('details', { has: page.locator('summary', { hasText: 'Fabric & care' }) })
      await expect(fabric).toContainText('98% cotton, 2% elastane, 110\u00a0g per square metre')
      await expect(fabric).toContainText('Cotton poplin, woven in Coimbatore, Tamil Nadu')
      await expect(fabric).not.toContainText('100%')
    } finally {
      await db`update products set details = ${db.json(seeded!.details as never)}, version = version + 1 where slug = ${slug}`
    }
  })
})

test.describe('the care instructions', () => {
  // The page once failed at the second or third tick: each was read after React had finished with it.
  const LABELS = ['Machine wash at 40 °C', 'Hand wash cold', 'Do not tumble dry', 'Dry flat', 'Iron at low heat', 'Dry clean only']

  test('take several symbols one after another, on a product and on a category, and are read on the product page', async ({ page }) => {
    const slug = 'the-poplin-shirt'
    const [seeded] = await db<{ details: Record<string, unknown> }[]>`select details from products where slug = ${slug}`
    const failures: string[] = []
    page.on('pageerror', (error) => failures.push(error.message))
    try {
      await signIn(page, 'manager', `/admin/products/${slug}/details`)
      const form = page.getByRole('form', { name: 'Product details' })
      const care = form.getByRole('group', { name: 'Care instructions' })
      const ticked = care.getByRole('checkbox', { checked: true })
      await expect(ticked).not.toHaveCount(0)
      while (await ticked.count()) await tick(ticked.first(), false)
      for (const label of LABELS) await tick(care.getByRole('checkbox', { name: label, exact: true }))
      await expect(ticked).toHaveCount(LABELS.length)
      // Two that cannot both be true are named, and do not stop the save.
      await expect(care.getByText('Hand wash cold and Machine wash at 40 °C contradict each other. Please keep one of them.')).toBeVisible()
      await expect(care.getByText('Dry clean only, Hand wash cold and Machine wash at 40 °C contradict each other. Please keep one of them.')).toBeVisible()
      await care.getByRole('textbox', { name: 'Instruction for Dry flat' }).fill('Dry flat, away from direct sun')
      await form.getByRole('button', { name: 'Save changes' }).click()
      await expect(page).toHaveURL(`/admin/products/${slug}`)
      const [saved] = await db<{ details: { care: { symbol: string; label: string }[] } }[]>`select details from products where slug = ${slug}`
      expect(saved!.details.care.map((line) => line.label)).toEqual(LABELS.map((label) => (label === 'Dry flat' ? 'Dry flat, away from direct sun' : label)))

      const [category] = await db<{ id: number }[]>`select id from categories where slug = 'oxford-shirts'`
      await page.goto(`/admin/categories/${category!.id}`)
      const starting = page.getByRole('main').getByRole('group', { name: 'Care instructions' })
      for (const label of LABELS) await tick(starting.getByRole('checkbox', { name: label, exact: true }))
      for (const label of LABELS) await expect(starting.getByRole('textbox', { name: `Instruction for ${label}` })).toHaveValue(label)
      expect(failures).toEqual([])
    } finally {
      await db`update products set details = ${db.json(seeded!.details as never)}, version = version + 1 where slug = ${slug}`
    }
  })
})

test.describe('colours and sizes offered', () => {
  test('a colour hidden in the office is nowhere on the product page, and comes back as it was', async ({ page }) => {
    await signIn(page, 'manager', '/admin/products/the-denim-shirt')
    const colours = page.getByRole('main').getByRole('list', { name: 'Colours', exact: true })
    try {
      await colours.getByRole('button', { name: 'Hide Light wash' }).click()
      await expect(page.getByText('Light wash is now hidden from the shop.').first()).toBeVisible()
      await shopShows(page, '/products/the-denim-shirt', 'Indigo')
      await expect(page.getByRole('main').getByText('Light wash')).toHaveCount(0)
      await page.goto('/admin/products/the-denim-shirt')
      await colours.getByRole('button', { name: 'Show Light wash' }).click()
      await expect(page.getByText('Light wash is now shown in the shop.').first()).toBeVisible()
      await shopShows(page, '/products/the-denim-shirt', 'Light wash')
    } finally {
      await db`update product_colours set hidden = false where name = 'Light wash'`
    }
  })
})

test.describe('stock', () => {
  test('a delivery in several sizes is received at once, listed, and counted back', async ({ page }) => {
    const slug = 'the-chambray-shirt'
    const sizes = await db<{ id: number; size: string; stock: number }[]>`
      select v.id, v.size, v.stock from variants v join products p on p.id = v.product_id where p.slug = ${slug} and v.size in ('M', 'L') order by v.colour_id, v.sort limit 2`
    await signIn(page, 'assistant', `/admin/products/${slug}/stock`)
    const form = page.getByRole('form', { name: 'Update stock' })
    try {
      await expect(form.getByLabel('Reason')).toHaveValue('received')
      const note = `Challan ${Date.now()}`
      await form.getByLabel('Note').fill(note)
      for (const size of sizes) await form.locator(`input[name="quantity.${size.id}"]`).fill('2')
      await axe(page)
      await form.getByRole('button', { name: 'Save 2 sizes' }).click()
      await expect(page.getByText('Stock of The Chambray Shirt updated in 2 sizes.').first()).toBeVisible()
      for (const size of sizes) expect((await db<{ stock: number }[]>`select stock from variants where id = ${size.id}`)[0]!.stock).toBe(size.stock + 2)
      await page.goto('/admin/stock/movements?reason=received')
      await expect(page.getByRole('table', { name: 'Stock changes' }).getByText(note)).toHaveCount(2)
      await axe(page)
    } finally {
      for (const size of sizes) {
        await db`update variants set stock = ${size.stock} where id = ${size.id}`
        await db`delete from stock_movements where variant_id = ${size.id} and note like 'Challan %'`
      }
    }
  })

  test('a sold-out size adjusted back into stock answers the customer waiting with Notify me', async ({ page, browser }, testInfo) => {
    const contact = `waiting.${testInfo.project.name}.${Date.now()}@example.in`
    // The Oxford Shirt in white, size 3XL: the seeded sold-out size.
    const [size] = await db<{ id: number; stock: number }[]>`
      select v.id, v.stock from variants v join products p on p.id = v.product_id join product_colours c on c.id = v.colour_id
      where p.slug = 'the-oxford-shirt' and c.name = 'White' and v.size = '3XL'`
    expect(size!.stock).toBe(0)
    // No one else is waiting for it (the product page's own spec asks for it too).
    await db`delete from notify_requests where variant_id = ${size!.id} and notified_at is null`

    // A customer asks to be told.
    const shopper = await browser.newPage()
    await shopper.goto('/products/the-oxford-shirt')
    await shopper.getByRole('group', { name: /^Size/ }).getByRole('button', { name: '3XL Sold out' }).click()
    await shopper.getByRole('textbox', { name: 'Email address or mobile number' }).fill(contact)
    await shopper.getByRole('main').getByRole('button', { name: 'Notify me', exact: true }).click()
    await expect(shopper.getByText('Thank you. We will email you when size 3XL is back in stock.')).toBeVisible()
    await shopper.close()

    // An assistant finds the size among those customers are waiting for, and receives two.
    const label = 'The Oxford Shirt in White, size 3XL'
    await signIn(page, 'assistant', '/admin/stock?state=waiting')
    await expect(page.getByRole('link', { name: /With Notify me requests/ })).toHaveAttribute('aria-current', 'page')
    const row = page.getByRole('row').filter({ hasText: 'The Oxford Shirt' }).filter({ hasText: 'OX-101-01-3XL' })
    await expect(row).toContainText('1 request')
    await row.locator('summary').click()
    const adjust = page.getByRole('form', { name: `Adjust the stock of ${label}` })
    await expect(adjust.getByLabel('Reason')).toHaveValue('received')
    await adjust.getByLabel('Quantity received').fill('2')
    await expect(adjust.getByText('Stock will change from 0 to 2. A message will be queued for 1 customer.')).toBeVisible()
    await adjust.getByLabel('Note').fill('Delivery from the workshop in Bengaluru')
    await adjust.getByRole('button', { name: /Save adjustment/ }).click()
    await expect(page.getByText(`Stock updated. ${label}, now has 2 in stock. 1 message has been queued for a customer.`).first()).toBeVisible()

    // The customer who follows the link can buy size 3XL at once.
    const shop = await browser.newPage()
    await shop.goto('/products/the-oxford-shirt')
    const sizes = shop.getByRole('group', { name: /^Size/ })
    await expect(sizes.getByRole('button', { name: /^3XL\b/ })).toBeVisible()
    await expect(sizes.getByRole('button', { name: '3XL Sold out' })).toHaveCount(0)
    await shop.close()

    // The message is in the outbox, once, and the request is answered.
    const sent = await db<{ channel: string; subject: string; body: string }[]>`select channel, subject, body from outbox where recipient = ${contact} and template = 'back-in-stock'`
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ channel: 'email', subject: `${label}, is back in stock` })
    expect(sent[0]!.body).toContain('/products/the-oxford-shirt')
    const [request] = await db<{ notified_at: Date | null }[]>`select notified_at from notify_requests where contact = ${contact}`
    expect(request!.notified_at).not.toBeNull()

    // Staff can read what the customer was sent in Messages.
    await page.goto(`/admin/messages?q=${encodeURIComponent(contact)}`)
    // Two messages in all: the request confirmed when it was made, and this one, told apart by its words.
    const message = page.getByRole('main').getByRole('row').filter({ hasText: `${label}, is back in stock` }).filter({ hasText: 'You can now order it at' })
    await expect(message).toHaveCount(1)
    await expect(message).toContainText(contact)

    // The size's history shows the delivery, by whom and why.
    await page.goto(`/admin/stock/${size!.id}`)
    await expect(page.getByRole('heading', { level: 1, name: label })).toBeVisible()
    const latest = page.getByRole('table', { name: `Stock history of ${label}` }).getByRole('row').nth(1)
    await expect(latest).toContainText('+2')
    await expect(latest).toContainText('Received')
    await expect(latest).toContainText('Neha Kulkarni')
    await expect(latest).toContainText('Delivery from the workshop in Bengaluru')

    // Counted back to none, as seeded.
    const count = page.getByRole('form', { name: `Adjust the stock of ${label}` })
    await count.getByLabel('Reason').selectOption('count')
    await count.getByLabel('Quantity on the shelf').fill('0')
    await count.getByRole('button', { name: /Save adjustment/ }).click()
    await expect(page.getByText(`Stock updated. ${label}, now has 0 in stock.`).first()).toBeVisible()
    const [after] = await db<{ stock: number }[]>`select stock from variants where id = ${size!.id}`
    expect(after!.stock).toBe(0)
  })
})

test.describe('what an assistant may do', () => {
  test('an assistant sees prices and status but cannot change them, and cannot add products', async ({ page }) => {
    await signIn(page, 'assistant', '/admin/products/the-linen-shirt')
    await expect(page.getByRole('heading', { level: 1, name: 'The Linen Shirt' })).toBeVisible()
    await expect(page.getByText('Only managers and owners can change prices.')).toBeVisible()
    await expect(page.getByText('Only managers and owners can publish or archive products.')).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Price', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Save price' })).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Edit details' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^(Publish|Archive|Move to draft)$/ })).toHaveCount(0)
    await expect(page.getByRole('form', { name: 'Upload photographs' })).toHaveCount(0)
    // Stock is theirs to adjust.
    await expect(page.locator('summary', { hasText: 'the stock of The Linen Shirt in White, size M' })).toBeVisible()

    await page.goto('/admin/products')
    await expect(page.getByRole('link', { name: 'Add product' })).toHaveCount(0)
    await page.goto('/admin/products/new')
    await expect(page).toHaveURL(/\/admin\/no-access/)
    await page.goto('/admin/products/the-linen-shirt/details')
    await expect(page).toHaveURL(/\/admin\/no-access/)
  })

  test('the products, product and stock pages pass an accessibility check', async ({ page }) => {
    await signIn(page, 'owner', '/admin/products')
    await expect(page.getByRole('table', { name: 'Products' })).toBeVisible()
    await axe(page)
    await page.goto('/admin/products/the-chambray-shirt')
    await expect(page.getByRole('heading', { level: 1, name: 'The Chambray Shirt' })).toBeVisible()
    await axe(page)
    await page.goto('/admin/stock?state=low')
    await expect(page.getByRole('table', { name: 'Sizes with low stock' })).toBeVisible()
    await axe(page)
    await page.goto('/admin/products/new')
    await expect(page.getByRole('form', { name: 'New product' })).toBeVisible()
    await axe(page)
  })
})
