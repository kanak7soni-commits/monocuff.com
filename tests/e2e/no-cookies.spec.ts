import { expect, test, type Page } from './base'
import { forgetSignInCodeLimits, interactive } from './helpers'
import { main } from './office'

/*
 * A browser that keeps no cookies, as some are set to: the shop said "Added to your bag" and "Saved to your wishlist",
 * and the bag and the wishlist stayed empty; a code for signing in was sent and never accepted. The customer is told
 * what is missing instead, and nothing is sent (src/ui/without-cookies.ts).
 */

const TOLD = (purpose: string) => `Your browser does not allow cookies, which are needed to ${purpose}. Please allow cookies for this website and try again.`

/** Counts what the page sends to the shop from now on. */
function sends(page: Page) {
  const sent: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST') sent.push(request.url())
  })
  return sent
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'cookieEnabled', { get: () => false }))
})

test('the bag and the wishlist say that they need cookies', async ({ page }) => {
  await page.goto('/products/the-oxford-shirt')
  const sent = sends(page)
  const size = main(page).getByRole('group', { name: 'Size', exact: true }).getByRole('button', { name: /^M( |$)/ })
  await interactive(size)
  await size.click()
  await expect(main(page).getByRole('group', { name: 'Size: M' })).toBeVisible()
  await main(page).getByRole('button', { name: 'Add to bag', exact: true }).first().click()
  await expect(page.getByText(TOLD('keep your bag')).filter({ visible: true }).first()).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await main(page).getByRole('button', { name: /^Add .* to your wishlist$/ }).first().click()
  await expect(page.getByText(TOLD('keep your wishlist')).filter({ visible: true }).first()).toBeVisible()
  expect(sent).toEqual([])
})

test('the office says so before a password is sent or a recovery code used up', async ({ page }) => {
  await page.goto('/admin/sign-in')
  await page.getByLabel('Email address').fill('priya@stitchford.com')
  await page.getByLabel('Password', { exact: true }).fill('stitchford-office-2026')
  const signIn = page.getByRole('button', { name: 'Sign in', exact: true })
  await interactive(signIn)
  await signIn.click()
  await expect(page.getByRole('alert').filter({ hasText: TOLD('sign in') })).toBeVisible()
  await expect(page.getByLabel('Email address')).toHaveValue('priya@stitchford.com')

  await page.goto('/admin/recover')
  const sent = sends(page)
  await page.getByLabel('Email address').fill('priya@stitchford.com')
  await page.getByLabel('Recovery code').fill('any-code')
  await page.getByLabel('New password').fill('a new password for the office')
  const recover = page.getByRole('button', { name: 'Set password and sign in' })
  await interactive(recover)
  await recover.click()
  await expect(page.getByRole('alert').filter({ hasText: TOLD('sign in') })).toBeVisible()
  expect(sent).toEqual([])
})

test('nobody waits for a code that could not sign them in', async ({ page }) => {
  await forgetSignInCodeLimits()
  await page.goto('/sign-in')
  const sent = sends(page)
  await main(page).getByLabel('Mobile number').fill('98200 11223')
  const send = main(page).getByRole('button', { name: 'Send code' })
  await interactive(send)
  await send.click()
  await expect(main(page).getByRole('alert').filter({ hasText: TOLD('sign in') })).toBeVisible()
  expect(sent).toEqual([])
})
