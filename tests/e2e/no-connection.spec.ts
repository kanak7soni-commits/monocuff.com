import sharp from 'sharp'
import { expect, test, tick, type Browser, type Page } from './base'
import { deliveredOrder, dialog, newCustomer, signInCustomer } from './customers'
import { addToBag, db, fillCheckout, main, openCheckout, openOffice, toast } from './office'

/*
 * The connection is gone, or the page was opened before a deployment that took an action away. Either way the page
 * stays as it is, with what was typed in it, and says what happened; once the connection is back, the same button
 * works. The browser's own error page is never put in its place.
 */

const PASSWORD = 'stitchford-office-2026'
const PASSWORD_LOST = 'The connection was lost before your new password was confirmed. Please check your connection and try again.'

/** An owner of a test's own, with the sample owner's password, signed in in a browser of their own. */
async function ownOffice(browser: Browser, name: string, path: string): Promise<{ page: Page; email: string }> {
  const email = `${name.toLowerCase().replace(/\W+/g, '.')}.${Date.now()}@stitchford.com`
  await db`insert into staff (email, name, role, password_hash, active, must_change_password)
    select ${email}, ${name}, 'owner', password_hash, true, false from staff where email = 'priya@stitchford.com'`
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
  const page = await (await browser.newContext({ locale: 'en-IN', timezoneId: 'Asia/Kolkata' })).newPage()
  await page.goto(`/admin/sign-in?next=${encodeURIComponent(path)}`)
  await page.waitForLoadState('networkidle')
  await page.getByLabel('Email address').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  return { page, email }
}

test('the Overview stays as it was while the connection is gone, and goes on when it is back', async ({ page }) => {
  await page.clock.install()
  await openOffice(page, '/admin')
  const toPack = main(page).getByText(/^\d+ orders? to pack/).first()
  const before = parseInt(await toPack.innerText())
  const { number } = await deliveredOrder(await newCustomer({ guest: true }), [{ slug: 'the-poplin-shirt', colour: 'White', size: 'M' }])
  await db`update orders set status = 'confirmed' where number = ${number}`
  await page.context().setOffline(true)
  for (let minute = 0; minute < 2; minute++) {
    const asked = page.waitForEvent('requestfailed', (request) => request.url().endsWith('/api/health'))
    await page.clock.fastForward(61_000)
    await asked
    await expect(toPack).toHaveText(new RegExp(`^${before} `))
  }
  await expect(page).toHaveURL(/\/admin$/)
  // The connection is back: the figures are read at once, and each minute from then on.
  await page.context().setOffline(false)
  await expect(toPack).toHaveText(new RegExp(`^${before + 1} `))
  await db`update orders set status = 'delivered' where number = ${number}`
  await page.clock.fastForward(61_000)
  await expect(toPack).toHaveText(new RegExp(`^${before} `))
})

test('signing in, a new password, recovery codes and signing out of the office wait for the connection', async ({ browser }, info) => {
  const { page, email } = await ownOffice(browser, `Tara Bose ${info.project.name}`, '/admin/password')
  const offline = (off: boolean) => page.context().setOffline(off)
  const said = main(page).getByRole('alert')

  const signIn = page.getByRole('button', { name: 'Sign in', exact: true })
  await offline(true)
  await signIn.click()
  await expect(said).toHaveText('The connection was lost before you were signed in. Please check your connection and try again.')
  await expect(page.getByLabel('Email address')).toHaveValue(email)
  await offline(false)
  await signIn.click()
  await expect(page).toHaveURL(/\/admin\/password$/)
  await page.waitForLoadState('networkidle')

  // Her sign-in page stays in the document, hidden: only what is shown counts.
  const create = main(page).getByRole('button', { name: 'Create recovery codes' })
  await main(page).getByLabel('Password', { exact: true }).filter({ visible: true }).fill(PASSWORD)
  await offline(true)
  await create.click()
  await expect(said.filter({ visible: true })).toHaveText(/^The connection was lost before your new codes could be shown\./)
  await offline(false)
  await create.click()
  await expect(main(page).getByRole('heading', { name: 'Your recovery codes' })).toBeVisible()

  const change = main(page).getByRole('button', { name: 'Save new password' })
  await main(page).getByLabel('Current password').fill(PASSWORD)
  await main(page).getByLabel('New password').fill('a-new-long-password-1')
  await offline(true)
  await change.click()
  await expect(said.filter({ visible: true })).toHaveText(PASSWORD_LOST)
  await offline(false)
  await change.click()
  await expect(main(page).getByText('Password changed.')).toBeVisible()

  await main(page).getByRole('link', { name: 'Continue to the office' }).click()
  await expect(page).toHaveURL(/\/admin$/)
  await page.waitForLoadState('networkidle')
  const signOut = page.getByRole('banner').getByRole('button', { name: 'Sign out' })
  await offline(true)
  await signOut.click()
  await expect(toast(page, 'We could not sign you out. Please check your internet connection and try again.')).toBeVisible()
  await expect(main(page).getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible()
  await offline(false)
  await signOut.click()
  await expect(page).toHaveURL(/\/admin\/sign-in$/)
  await page.goto('/admin/orders')
  await expect(page).toHaveURL(/\/admin\/sign-in\?next=/)
  await page.context().close()
})

test('a customer unsubscribes, and signs out, once the connection is back', async ({ page, browser }, info) => {
  const email = `leaves.${info.project.name}.${Date.now()}@example.in`
  await db`insert into newsletter_subscribers (email, source) values (${email}, 'footer')`
  await openOffice(page, '/admin/newsletter')
  const file = await (await page.request.get(`/admin/newsletter/export?q=${encodeURIComponent(email)}`)).text()
  const link = new URL(file.trim().split(',').at(-1)!).pathname

  const reader = await (await browser.newContext()).newPage()
  await reader.goto(link)
  await reader.waitForLoadState('networkidle')
  const leave = main(reader).getByRole('button', { name: 'Unsubscribe' })
  await reader.context().setOffline(true)
  await leave.click()
  await expect(main(reader).getByText('We could not unsubscribe you. Please check your internet connection and try again.')).toBeVisible()
  await reader.context().setOffline(false)
  await leave.click()
  await expect(main(reader).getByText('You have been unsubscribed.')).toBeVisible()
  // Read out as it has the focus; the page's heading alone would say "Unsubscribe" once more.
  await expect(reader.locator(':focus')).toContainText('will no longer receive our newsletter')
  await reader.context().close()
  await db`delete from newsletter_subscribers where email = ${email}`

  const account = await signInCustomer(browser, await newCustomer(), '/account')
  await account.waitForLoadState('networkidle')
  const signOut = main(account).getByRole('button', { name: 'Sign out' }).filter({ visible: true }).first()
  await account.context().setOffline(true)
  await signOut.click()
  await expect(toast(account, 'We could not sign you out. Please check your internet connection and try again.')).toBeVisible()
  await expect(account).toHaveURL(/\/account$/)
  await account.context().setOffline(false)
  await signOut.click()
  await account.waitForURL((url) => url.pathname === '/')
  await account.context().close()
})

test('a photograph waits on the page, with its description, when the connection drops after the first of two', async ({ page }) => {
  const slug = 'the-everyday-oxford-14'
  const photographs = () => db<{ alt: string }[]>`select i.alt from product_images i join products p on p.id = i.product_id where p.slug = ${slug} order by i.id`
  const before = (await photographs()).length
  await openOffice(page, `/admin/products/${slug}`)
  const upload = main(page).getByRole('form', { name: 'Upload photographs' })
  const photo = async (name: string, background: string) => ({ name, mimeType: 'image/jpeg', buffer: await sharp({ create: { width: 1300, height: 1625, channels: 3, background } }).jpeg().toBuffer() })
  await upload.getByLabel('Photographs', { exact: true }).setInputFiles([await photo('front.jpg', '#8a3b2e'), await photo('back.jpg', '#2e4a8a')])
  const words = upload.getByLabel('Description')
  await expect(words).toHaveCount(2)
  await words.nth(0).fill('Front of a shirt drying in a courtyard')
  await words.nth(1).fill('Back of a shirt drying in a courtyard')

  let sent = 0
  await page.route('**/photographs*', async (route) => {
    if (route.request().method() !== 'POST' || ++sent === 1) return route.fallback()
    await page.context().setOffline(true)
    await route.abort('internetdisconnected')
  })
  await upload.getByRole('button', { name: 'Upload 2 photographs' }).click()
  await expect(toast(page, 'Photograph uploaded.')).toBeVisible()
  await expect(upload.getByText('The connection was lost before the upload was confirmed. Please check your connection and try again.')).toBeVisible()
  await expect(words).toHaveValue('Back of a shirt drying in a courtyard')
  await expect(page).toHaveURL(new RegExp(`/admin/products/${slug}$`))
  expect((await photographs()).slice(before)).toEqual([{ alt: 'Front of a shirt drying in a courtyard' }])

  await page.context().setOffline(false)
  await page.unroute('**/photographs*')
  await upload.getByRole('button', { name: 'Upload photograph' }).click()
  await expect.poll(async () => (await photographs()).length).toBe(before + 2)
  await expect(words).toHaveCount(0)
  await db`delete from product_images i using products p where p.id = i.product_id and p.slug = ${slug} and i.alt like '%drying in a courtyard'`
})

test('Account, whose drawer is loaded when it is first needed, keeps the page when the drawer cannot be loaded', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'The menu of a phone leads to the sign-in page')
  const account = page.getByRole('banner').getByRole('button', { name: 'Account', exact: true })
  const shirt = main(page).getByRole('heading', { level: 1, name: /^The Oxford Shirt/ })
  await page.goto('/products/the-oxford-shirt')
  await page.waitForLoadState('networkidle')
  await page.context().setOffline(true)
  await account.click()
  await expect(toast(page, 'We could not open the sign-in form. Please check your internet connection and try again.')).toBeVisible()
  await expect(shirt).toBeVisible()
  await page.context().setOffline(false)
  await account.click()
  await expect(page.getByRole('dialog', { name: 'Sign in' })).toBeVisible()

  // Its file went with the version of the website that the page was opened in: the sign-in page is there in its place.
  await page.reload()
  await page.waitForLoadState('networkidle')
  await page.route('**/_next/static/chunks/**', (route) => route.fulfill({ status: 404, body: 'Not found' }))
  await account.focus()
  await page.waitForResponse((response) => response.status() === 404)
  await account.click()
  await page.waitForRequest((request) => request.isNavigationRequest())
  await page.unroute('**/_next/static/chunks/**')
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fproducts%2Fthe-oxford-shirt$/)
})

/** The page was opened before a deployment that took its actions away: the server knows none of them. */
async function beforeAnUpdate(page: Page) {
  await page.route('**/*', async (route) => {
    const headers = route.request().headers()
    const action = headers['next-action']
    return action ? route.continue({ headers: { ...headers, 'next-action': action.replace(/.{8}$/, '00000000') } }) : route.fallback()
  })
}

test('the office says that a page was opened before an update, and opens the latest version', async ({ page }) => {
  const { id, number } = await deliveredOrder(await newCustomer({ guest: true }), [{ slug: 'the-poplin-shirt', colour: 'White', size: 'M' }])
  await db`update orders set status = 'packed' where id = ${id}`
  await db`delete from shipments where order_id = ${id}`
  await openOffice(page, `/admin/orders/${number}`)
  await beforeAnUpdate(page)
  const note = main(page).getByLabel('Add a note').first()
  await note.fill('Call before delivery')
  await main(page).getByRole('button', { name: 'Add note' }).first().click()
  const updated = 'The office was updated after you opened this page. Please reload the page and try again.'
  await expect(main(page).getByText(updated).first()).toBeVisible()
  await expect(note).toHaveValue('Call before delivery')

  const dispatch = await dialog(page, 'Mark as dispatched', 'Mark as dispatched')
  await dispatch.getByLabel('AWB').fill(`7751${String(Date.now()).slice(-7)}`)
  await dispatch.getByRole('button', { name: `Mark order ${number} as dispatched` }).click()
  await expect(dispatch.getByRole('alert')).toContainText(updated)
  await page.unroute('**/*')
  // What has been typed is not lost without a question.
  page.on('dialog', (question) => void question.accept())
  await dispatch.getByRole('button', { name: 'Open latest version' }).click()
  await expect(dispatch).toBeHidden()
  await page.waitForLoadState('networkidle')
  const again = await dialog(page, 'Mark as dispatched', 'Mark as dispatched')
  await again.getByLabel('AWB').fill(`7751${String(Date.now()).slice(-7)}`)
  await again.getByRole('button', { name: `Mark order ${number} as dispatched` }).click()
  await expect(toast(page, new RegExp(`^Order ${number} marked as dispatched`))).toBeVisible()
})

test('the shop says that a page was opened before an update: the product page, the bag and checkout', async ({ page }) => {
  const updated = 'Our website was updated after you opened this page. Please reload the page and try again.'
  const drawer = await addToBag(page, 'the-oxford-shirt', 'M')
  await beforeAnUpdate(page)
  await drawer.getByRole('button', { name: /^Increase/ }).first().click()
  await expect(drawer.getByText(updated)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(drawer).toBeHidden()
  await main(page).getByRole('button', { name: 'Add to bag', exact: true }).first().click()
  await expect(main(page).getByText(updated).first()).toBeVisible()

  await page.unroute('**/*')
  await openCheckout(page)
  await fillCheckout(page, '560001', /Bengaluru/)
  await tick(main(page).getByRole('radio', { name: 'Cash on delivery' }))
  await beforeAnUpdate(page)
  const place = page.getByRole('button', { name: 'Place order' })
  await place.click()
  await expect(main(page).getByRole('alert').filter({ hasText: updated })).toBeVisible()
  await expect(main(page).getByLabel('Flat, house no., building')).toHaveValue('22 Lake Road')
  await page.unroute('**/*')
  await page.goto('/bag')
  await expect(main(page).getByText('The Oxford Shirt').first()).toBeVisible()
})
