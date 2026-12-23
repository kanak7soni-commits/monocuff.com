import AxeBuilder from '@axe-core/playwright'
import { expect, type Browser, type Locator, type Page } from '@playwright/test'
import { expectNoOverflow, expectProfessionalCopy, forgetSignInCodeLimits, latestCode } from './helpers'
import { db, main } from './office'

/*
 * Customers of a spec's own, with an account or as a guest, and orders of theirs delivered
 * yesterday, so the office's journeys never touch the sample customers other specs read; and the
 * dialogs those journeys open.
 */

export interface Customer {
  id: string | null
  name: string
  email: string
  mobile: string
  /** As a customer types it. */
  typed: string
}

export async function newCustomer(options: { guest?: boolean } = {}): Promise<Customer> {
  const digits = `97${String(Date.now()).slice(-6)}${String(Math.floor(Math.random() * 100)).padStart(2, '0')}`
  const who = { name: 'Meera Iyer', email: `meera.${digits}@example.in`, mobile: `+91${digits}`, typed: `${digits.slice(0, 5)} ${digits.slice(5)}` }
  if (options.guest) return { id: null, ...who }
  const [user] = await db<{ id: string }[]>`insert into users (name, email, mobile) values (${who.name}, ${who.email}, ${who.mobile}) returning id`
  return { id: user!.id, ...who }
}

/** Signs a customer in with a code by SMS, then opens `next`. */
export async function signInCustomer(browser: Browser, customer: Pick<Customer, 'mobile' | 'typed'>, next: string): Promise<Page> {
  const context = await browser.newContext({ locale: 'en-IN', timezoneId: 'Asia/Kolkata' })
  const page = await context.newPage()
  await forgetSignInCodeLimits()
  await page.goto(`/sign-in?next=${encodeURIComponent(next)}`)
  await main(page).getByLabel('Mobile number').fill(customer.typed)
  await main(page).getByRole('button', { name: 'Send code' }).click()
  const code = main(page).getByLabel('6-digit code')
  await expect(code).toBeVisible()
  await code.fill(await latestCode(customer.mobile))
  await main(page).getByRole('button', { name: 'Verify and sign in' }).click()
  await expect(page).toHaveURL(new RegExp(`${next}$`))
  return page
}

/** An order of a customer's, paid by card or in cash and delivered yesterday, one of each size named. */
export async function deliveredOrder(customer: Customer, items: { slug: string; colour: string; size: string }[], { inCash = false }: { inCash?: boolean } = {}): Promise<{ id: string; number: string; total: number }> {
  const [next] = await db<{ n: number }[]>`select nextval('order_number_seq')::int as n`
  const number = `SF-${String(next!.n).padStart(4, '0')}`
  const sold = []
  for (const { slug, colour, size } of items) {
    const [v] = await db<{ id: number; product_id: number; name: string; fabric_line: string; price: number; hsn: string; src: string; alt: string }[]>`
      select v.id, p.id as product_id, p.name, p.fabric_line, p.price, p.hsn, i.src, i.alt
      from variants v join products p on p.id = v.product_id join product_colours c on c.id = v.colour_id
      left join lateral (select src, alt from product_images where product_id = p.id and role = 'main' order by sort limit 1) i on true
      where p.slug = ${slug} and c.name = ${colour} and v.size = ${size}`
    const taxable = Math.round((v!.price * 100) / 105)
    sold.push({ ...v!, slug, colour, size, taxable, tax: v!.price - taxable })
  }
  const total = sold.reduce((t, l) => t + l.price, 0)
  const tax = sold.reduce((t, l) => t + l.tax, 0)
  const yesterday = new Date(Date.now() - 86_400_000)
  const placed = new Date(Date.now() - 3 * 86_400_000)
  const address = { fullName: customer.name, mobile: customer.mobile, pin: '560001', line1: '22 Lavelle Road', line2: 'Ashok Nagar', landmark: null, city: 'Bengaluru', stateCode: '29', stateName: 'Karnataka' }
  const [order] = await db<{ id: string }[]>`
    insert into orders (number, user_id, email, mobile, status, payment_status, payment_method, delivery_method, delivery_fee, fee_gst_rate, delivery_fee_tax, subtotal, tax_total, cgst, sgst, igst, total,
      place_of_supply, shipping_address, whatsapp_updates, estimated_delivery, placed_at, created_at)
    values (${number}, ${customer.id}, ${customer.email}, ${customer.mobile}, 'delivered', 'paid', ${inCash ? 'cod' : 'card'}, 'standard', 0, 5, 0, ${total}, ${tax},
      0, 0, ${tax}, ${total}, '29', ${db.json(address)}, false, ${yesterday.toISOString().slice(0, 10)}, ${placed}, ${placed})
    returning id`
  for (const l of sold)
    await db`
      insert into order_lines (order_id, variant_id, product_id, product_slug, name, fabric_line, colour_name, size, size_label, image_src, image_alt, unit_price, quantity, gst_rate, taxable, tax, hsn)
      values (${order!.id}, ${l.id}, ${l.product_id}, ${l.slug}, ${l.name}, ${l.fabric_line}, ${l.colour}, ${l.size}, ${`Size ${l.size}`}, ${l.src}, ${l.alt}, ${l.price}, 1, 5, ${l.taxable}, ${l.tax}, ${l.hsn})`
  await db`insert into payments (order_id, provider, provider_ref, method, amount, status, card_last4, events, created_at)
    values (${order!.id}, 'test', ${inCash ? null : `pay_test_${number}`}, ${inCash ? 'cod' : 'card'}, ${total}, 'captured', ${inCash ? null : '1111'}, ${db.json([{ at: placed.toISOString(), type: 'captured', detail: inCash ? 'Collected in cash' : 'Test card' }])}, ${placed})`
  await db`insert into shipments (order_id, carrier, awb, events) values (${order!.id}, 'Delhivery', ${`7731${String(Date.now()).slice(-7)}`},
    ${db.json([
      { at: placed.toISOString(), label: 'Dispatched with Delhivery', location: 'Mumbai' },
      { at: yesterday.toISOString(), label: 'Delivered', location: 'Bengaluru' },
    ])})`
  return { id: order!.id, number, total }
}

/** A size with at least `least` pieces, for an exchange. */
export async function inStock(slug: string, colour: string, size: string, least = 3) {
  await db`update variants v set stock = greatest(v.stock, ${least}) from products p, product_colours c
    where p.id = v.product_id and c.id = v.colour_id and p.slug = ${slug} and c.name = ${colour} and v.size = ${size}`
}

/** The page reads and works as every page must: its words, axe, and nothing scrolling sideways, at this width and at 320 px. */
export async function look(page: Page, where: string) {
  await expectProfessionalCopy(page)
  await expect(page).not.toHaveTitle('')
  // The paper grain is a background image, which axe cannot see behind; it is set aside while it runs.
  const plain = await page.addStyleTag({ content: '*, *::before, *::after { background-image: none !important; }' })
  // The preview of an email runs no scripts (Messages, Wording), so axe would wait in it without end.
  const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).exclude('iframe[sandbox="allow-same-origin"]').analyze()
  await plain.evaluate((element) => (element as Element).remove())
  expect(results.violations.map((v) => `${where}: ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
  await expectNoOverflow(page, where)
  const size = page.viewportSize()!
  await page.setViewportSize({ width: 320, height: size.height })
  await expectNoOverflow(page, `${where} at 320 px`)
  await page.setViewportSize(size)
}

/** Opens the dialog of the first visible button with this name. */
export async function dialog(page: Page, button: string | RegExp, name: string | RegExp): Promise<Locator> {
  await page.waitForLoadState('networkidle')
  await main(page).getByRole('button', { name: button }).filter({ visible: true }).first().click()
  const open = page.getByRole('dialog', { name })
  await expect(open).toBeVisible()
  return open
}

/** Presses a dialog's button and waits for it to close. */
export async function confirm(open: Locator, button: string) {
  await open.getByRole('button', { name: button, exact: true }).click()
  await expect(open).toBeHidden()
}
