import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from './base'
import { expectProfessionalCopy, forgetSignInCodeLimits, latestCode, latestMessage } from './helpers'
import { addToBag, db, fillCheckout, main, openCheckout, openOffice, placeInCash, putBack, save, SHOPPER } from './office'

/*
 * Settings, Policies, "Customers can cancel online": off to start with. Once it is on, a customer
 * cancels an order that is not yet packed in their account or in Track an order, the FAQs say so, and
 * the office shows who cancelled it.
 */

test.beforeEach(async () => {
  await db`delete from rate_limit_hits where bucket like 'staff-%' or bucket like 'track:%'`
})

test.afterAll(async ({ browser }) => {
  await putBack(browser, { 'settings.policies': '/admin/settings/policies' })
  await db.end()
})

async function check(page: Page) {
  await expectProfessionalCopy(page)
  const plain = await page.addStyleTag({ content: '*, *::before, *::after { background-image: none !important; }' })
  const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).analyze()
  await plain.evaluate((element) => (element as Element).remove())
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
}

async function track(page: Page, number: string) {
  await page.goto('/track')
  await main(page).getByRole('textbox', { name: 'Order number' }).fill(number)
  await main(page).getByRole('textbox', { name: 'Mobile number' }).fill(SHOPPER.mobile)
  await main(page).getByRole('button', { name: 'Track order' }).click()
  await expect(main(page).getByText(`Order ${number}, placed`)).toBeVisible()
}

test('customers cancel an order online until it is packed, once the owner allows it', async ({ page, browser }) => {
  await addToBag(page, 'the-oxford-shirt', 'L')
  await openCheckout(page)
  await fillCheckout(page, '560001', /Bengaluru/)
  const number = await placeInCash(page)

  // Off: Track an order and the FAQs send customers to customer care.
  const care = main(page).getByText(/^To change or cancel this order, please contact customer care/)
  await track(page, number)
  await expect(main(page).getByRole('button', { name: 'Cancel this order' })).toHaveCount(0)
  await expect(care).toBeVisible()

  const context = await browser.newContext()
  const office = await context.newPage()
  await openOffice(office, '/admin/settings/policies')
  await office.getByLabel('Customers can cancel online').selectOption('on')
  await save(office, 'Policies')

  await page.goto('/help/faqs')
  await expect(main(page).getByRole('link', { name: 'Track an order' }).first()).toBeAttached()
  await expect(main(page).getByText(/You can cancel an order online until it is packed/)).toBeAttached()

  await track(page, number)
  await expect(care).toHaveCount(0)
  await main(page).getByRole('button', { name: 'Cancel this order' }).click()
  const dialog = page.getByRole('dialog', { name: `Cancel order ${number}?` })
  await expect(dialog.getByText('You have not been charged.')).toBeVisible()
  await dialog.getByRole('button', { name: 'Keep order' }).click()
  await expect(dialog).toBeHidden()
  await main(page).getByRole('button', { name: 'Cancel this order' }).click()
  await check(page)
  await dialog.getByRole('button', { name: 'Cancel order' }).click()
  await expect(main(page).getByRole('heading', { name: 'Cancelled' })).toBeFocused()
  await expect(main(page).getByRole('button', { name: 'Cancel this order' })).toHaveCount(0)
  await check(page)
  expect((await latestMessage(SHOPPER.email, 'order-cancelled')).body).toContain(number)

  // The browser that placed it reads the same in its order, and the office says who cancelled it.
  await openOffice(office, `/admin/orders/${number}`)
  await expect(main(office).getByText('by the customer').first()).toBeVisible()
  await context.close()
})

test('and in their account, where the order then reads as cancelled', async ({ page }) => {
  const [policies] = await db<{ on: boolean }[]>`select (published->>'customerCancelOn')::boolean as on from site_documents where key = 'settings.policies'`
  test.skip(!policies?.on, 'The first test turns it on.')
  await addToBag(page, 'the-oxford-shirt', 'L')
  await openCheckout(page)
  await fillCheckout(page, '560001', /Bengaluru/)
  const number = await placeInCash(page)
  // The order becomes Kabir's, who signs in to it.
  const KABIR = { typed: '98110 27364', e164: '+919811027364' }
  await db`update orders set user_id = (select id from users where mobile = ${KABIR.e164}) where number = ${number}`
  await forgetSignInCodeLimits()
  await db`delete from otp_challenges where mobile = ${KABIR.e164}`
  await page.goto(`/sign-in?next=/account/orders/${number}`)
  await main(page).getByLabel('Mobile number').fill(KABIR.typed)
  await main(page).getByRole('button', { name: 'Send code' }).click()
  await expect(main(page).getByLabel('6-digit code')).toBeVisible()
  await main(page).getByLabel('6-digit code').fill(await latestCode(KABIR.e164))
  await main(page).getByRole('button', { name: 'Verify and sign in' }).click()
  await main(page).getByRole('button', { name: 'Cancel this order' }).click()
  await page.getByRole('dialog', { name: `Cancel order ${number}?` }).getByRole('button', { name: 'Cancel order' }).click()
  await expect(main(page).getByRole('heading', { name: 'Cancelled' })).toBeFocused()
  await expect(main(page).getByText(/^This order has been cancelled\./)).toBeVisible()
  await expect(main(page).getByRole('heading', { name: 'Returns' })).toHaveCount(0)
  await check(page)
  await db`update orders set user_id = null where number = ${number}`
})
