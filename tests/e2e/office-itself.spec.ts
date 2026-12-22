import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { look } from './customers'
import { db, main, openOffice } from './office'

/*
 * The office itself, at 1440 px and 390 px: Shop, Sales figures (from Overview, by dates and by
 * product, with its downloads); Before you open (confirming a line, a link to the very field, hiding
 * the list and showing it again).
 */

test.beforeEach(async () => {
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
})

test.afterAll(() => db.end())

test.describe('Sales figures', () => {
  let order: string | null = null

  /** Two white Oxford shirts sold for cash on delivery on 14 February 2025, a month no other test sells in; taken away afterwards. */
  test.beforeEach(async () => {
    const [size] = await db<{ id: number; product_id: number }[]>`
      select v.id, v.product_id from variants v join products p on p.id = v.product_id join product_colours c on c.id = v.colour_id
      where p.slug = 'the-oxford-shirt' and c.name = 'White' and v.size = 'M'`
    const [next] = await db<{ n: number }[]>`select nextval('order_number_seq')::int as n`
    const address = { fullName: 'Meera Iyer', mobile: '+919900155502', pin: '560001', line1: '22 Lavelle Road', line2: 'Ashok Nagar', landmark: null, city: 'Bengaluru', stateCode: '29', stateName: 'Karnataka' }
    const placed = new Date('2025-02-14T12:00:00+05:30')
    const [made] = await db<{ id: string }[]>`
      insert into orders (number, email, mobile, status, payment_status, payment_method, delivery_method, delivery_fee, cod_fee, fee_gst_rate, delivery_fee_tax, subtotal, tax_total, igst, total,
        place_of_supply, shipping_address, estimated_delivery, placed_at, created_at)
      values (${`SF-${String(next!.n).padStart(4, '0')}`}, 'meera.iyer@example.in', '+919900155502', 'delivered', 'paid', 'cod', 'standard', 0, 0, 5, 0, 199800, 9514, 9514, 199800,
        '29', ${db.json(address)}, '2025-02-18', ${placed}, ${placed})
      returning id`
    order = made!.id
    await db`
      insert into order_lines (order_id, variant_id, product_id, product_slug, name, fabric_line, colour_name, size, size_label, image_src, image_alt, unit_price, quantity, gst_rate, taxable, tax, hsn)
      values (${order}, ${size!.id}, ${size!.product_id}, 'the-oxford-shirt', 'The Oxford Shirt', 'in Oxford cotton', 'White', 'M', 'Size M (40)', '/images/products/the-oxford-shirt/white-front.jpg',
        'The Oxford Shirt in white, laid flat, seen from the front', 99900, 2, 5, 190286, 9514, '62052000')`
  })

  test.afterEach(async () => {
    if (order) await db`delete from orders where id = ${order}`
  })

  test('a manager opens them from Overview, chooses the dates, sees what each size sold and downloads it', async ({ page }) => {
    await openOffice(page, '/admin', 'manager')
    await main(page).getByRole('link', { name: 'Sales figures', exact: true }).click()
    await expect(page).toHaveURL('/admin/sales')
    await expect(page.getByRole('navigation', { name: 'Usual dates' }).getByRole('link', { name: 'This month' })).toHaveAttribute('aria-current', 'page')

    const dates = main(page).getByRole('search', { name: 'Choose the dates' })
    await dates.getByLabel('From').fill('2025-02-01')
    await dates.getByLabel('To').fill('2025-02-28')
    await dates.getByRole('button', { name: 'View figures' }).click()
    await expect(page).toHaveURL('/admin/sales?from=2025-02-01&to=2025-02-28')
    const figures = main(page).getByRole('region', { name: '1 to 28 February 2025' })
    await expect(figures).toContainText('Sales, including GST₹1,998')
    await expect(figures).toContainText('Items sold2')

    const products = main(page).getByRole('region', { name: 'By product' })
    await products.getByText('The Oxford Shirt', { exact: true }).click()
    const sizes = products.getByRole('table', { name: 'The Oxford Shirt, by colour and size' })
    await expect(sizes.getByRole('row', { name: /^M 2 0 ₹1,998 / }).first()).toBeVisible()
    await look(page, '/admin/sales')

    const [file] = await Promise.all([page.waitForEvent('download'), products.getByRole('link', { name: 'Download sales by product' }).click()])
    expect(file.suggestedFilename()).toBe('sales-by-product-2025-02-01-to-2025-02-28.csv')
    expect(await readFile(await file.path(), 'utf8')).toMatch(/The Oxford Shirt,White,M,[^,]+,2,0,1998\.00,\d+/)

    // One day of the table leads to its own figures, and the dates above follow the address.
    await main(page).getByRole('region', { name: 'By day' }).getByRole('link', { name: 'Friday 14 February' }).click()
    await expect(page).toHaveURL('/admin/sales?from=2025-02-14&to=2025-02-14')
    await expect(dates.getByLabel('From')).toHaveValue('2025-02-14')
    await expect(main(page).getByRole('region', { name: 'By day' })).toHaveCount(0)
  })
})

test.describe('Before you open', () => {
  /** As the shop is set up: nothing confirmed by hand, and the list on Overview. */
  const asSetUp = () => db`delete from opening_checks`
  test.beforeEach(asSetUp)
  test.afterEach(asSetUp)

  const list = (page: Page) => main(page).getByRole('region', { name: 'Before you open' })

  test('an owner confirms a line, goes to the field another names, and hides the list until it is shown again in Settings', async ({ page }) => {
    await openOffice(page, '/admin')
    await expect(list(page)).toContainText('Complete this list before you take your first order.')
    await look(page, '/admin')

    // Confirmed by hand, a line says who and when, and can be taken back.
    const upi = list(page).getByRole('listitem').filter({ has: page.getByRole('link', { name: 'UPI ID', exact: true }) })
    await expect(upi).toContainText('Sample')
    await upi.getByRole('button', { name: 'This is correct (UPI ID)' }).click()
    await expect(upi).toContainText(/Done/)
    await expect(upi).toContainText(/Confirmed today at .+ by Priya Nair\./)
    await upi.getByRole('button', { name: 'Undo (UPI ID)' }).click()
    await expect(upi).toContainText('Sample')

    // A line leads to its very field, marked Sample until something else is typed in it.
    await list(page).getByRole('link', { name: 'GSTIN', exact: true }).click()
    await expect(page).toHaveURL('/admin/settings/contact#setting-gstin')
    const gstin = main(page).getByLabel('GSTIN', { exact: true })
    await expect(gstin).toBeFocused()
    await expect(gstin).toHaveAccessibleDescription(/^Sample /)
    const starting = await gstin.inputValue()
    await gstin.fill('29AAGCA1234F1Z5')
    await expect(gstin).not.toHaveAccessibleDescription(/Sample/)
    await gstin.fill(starting)
    await expect(gstin).toHaveAccessibleDescription(/^Sample /)

    await openOffice(page, '/admin')
    await list(page).getByRole('button', { name: 'Hide this list' }).click()
    await expect(list(page)).toHaveCount(0)
    await openOffice(page, '/admin/settings')
    await expect(list(page)).toContainText(/The list was hidden today at .+ by Priya Nair\./)
    await look(page, '/admin/settings')
    await list(page).getByRole('button', { name: 'Show the list on Overview' }).click()
    await list(page).getByRole('link', { name: 'View the list' }).click()
    await expect(page).toHaveURL('/admin#before-you-open')
    await expect(list(page).getByRole('link', { name: 'GSTIN', exact: true })).toBeVisible()
  })

  test('a manager checks what managers may change, and sees what is left for an owner', async ({ page }) => {
    await openOffice(page, '/admin', 'manager')
    await expect(list(page)).toContainText('Only owners can change these.')
    await expect(list(page).getByRole('button', { name: 'Hide this list' })).toHaveCount(0)
    await list(page).getByText('Details to check', { exact: true }).click()
    const holidays = list(page).getByRole('listitem').filter({ has: page.getByRole('link', { name: 'Holidays', exact: true }) })
    await holidays.getByRole('button', { name: 'Mark as checked (Holidays)' }).click()
    await expect(holidays).toContainText(/Confirmed today at .+ by Arjun Shah\./)
    await holidays.getByRole('link', { name: 'Holidays', exact: true }).click()
    await expect(page).toHaveURL('/admin/settings/delivery#setting-holidays')
    await expect(main(page).getByRole('group', { name: 'Holidays', exact: true })).toBeFocused()
  })
})
