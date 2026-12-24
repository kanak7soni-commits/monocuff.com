import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Locator, type Page } from './base'
import { db } from './db'
import { dayIn2026, expectNoOverflow, expectProfessionalCopy, forgetSignInCodeLimits, latestCode } from './helpers'

/*
 * Signing in: the /sign-in page (phones, links, no JavaScript) and the drawer the header's
 * Account button opens (desktop). A 6-digit code by SMS, read here from the message outbox, or by
 * email. Runs in both projects; the header drawer only from 1080 px.
 */

// The whole run signs in from one address; each test starts clear of the limits on sending codes.
test.beforeEach(forgetSignInCodeLimits)

const ANANYA = { typed: '98200 41873', e164: '+919820041873', shown: '+91 98200 41873' }
const KABIR = { typed: '9811027364', e164: '+919811027364', shown: '+91 98110 27364' }

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768

/** A mobile number no one has used, so each test starts clear of the resend and hourly limits. */
function freshMobile() {
  const digits = `9${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`
  return { typed: digits, e164: `+91${digits}`, shown: `+91 ${digits.slice(0, 5)} ${digits.slice(5)}` }
}

/**
 * A fresh start for a number: no codes outstanding, and no earlier code left in the outbox for
 * latestCode() to read before the new one has been written.
 */
async function clearCodes(e164: string) {
  await db`delete from otp_challenges where mobile = ${e164}`
  await db`delete from outbox where recipient = ${e164} and template = 'sign-in-code'`
}

async function axe(page: Page, include: string) {
  // A title streams in just after a client-side navigation: check the page once it has settled.
  await expect(page).not.toHaveTitle('')
  // @axe-core/playwright types its Page against an older Playwright; the object is the same.
  const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] })
    .include(include)
    .analyze()
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
}

async function sendCode(scope: Page | Locator, mobile: { typed: string }) {
  await scope.getByLabel('Mobile number').fill(mobile.typed)
  await scope.getByRole('button', { name: 'Send code' }).click()
}

test.describe('the sign-in page', () => {
  test('signs in with a code by SMS and returns to the page asked for', async ({ page }) => {
    await clearCodes(ANANYA.e164)
    await page.goto('/sign-in?next=/men/oxford-shirts')
    await expect(page).toHaveTitle('Sign in | Stitchford')
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in or create an account' })).toBeVisible()
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/)
    await expect(page.getByText('We will send a 6-digit code by SMS.')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'New to Stitchford?' })).toBeVisible()
    const main = page.getByRole('main')
    await expect(main.getByRole('link', { name: 'Track an order' })).toHaveAttribute('href', '/track')
    await expect(main.getByRole('link', { name: 'Terms of sale' })).toHaveAttribute('href', '/legal/terms')
    await expect(main.getByRole('link', { name: 'Privacy policy' })).toHaveAttribute('href', '/legal/privacy')
    // Continue as a guest goes back where the visitor was heading.
    await expect(main.getByRole('link', { name: 'Continue as a guest' })).toHaveAttribute('href', '/men/oxford-shirts')
    await expectProfessionalCopy(page)
    await axe(page, 'main')

    await sendCode(page, ANANYA)
    const code = page.getByLabel('6-digit code')
    await expect(code).toBeFocused()
    await expect(code).toHaveAttribute('autocomplete', 'one-time-code')
    await expect(code).toHaveAttribute('inputmode', 'numeric')
    // Pasted as a message writes it, it keeps its last figure.
    await code.fill('123 456')
    await expect(code).toHaveValue('123456')
    await expect(page.getByText(`Sent to ${ANANYA.shown}`)).toBeVisible()
    await expectProfessionalCopy(page)
    await axe(page, 'main')

    await code.fill(await latestCode(ANANYA.e164))
    await page.getByRole('button', { name: 'Verify and sign in' }).click()
    await expect(page).toHaveURL(/\/men\/oxford-shirts$/)
    if (!isPhone(page)) {
      await expect(page.getByRole('banner').getByRole('link', { name: 'Account, signed in as Ananya' })).toHaveAttribute('href', '/account')
    }

    // Signed in, the sign-in page sends the visitor straight on, and only ever to this site. Each
    // visit has its own tab: the redirect streams in after the page has started, so Next.js changes
    // the address before the page it leads to has loaded, and a visit made meantime is cut short.
    const account = /^http:\/\/localhost:\d+\/account$/
    const visits: [string, RegExp][] = [
      ['/men/linen-shirts', /^http:\/\/localhost:\d+\/men\/linen-shirts$/],
      ...['//evil.example/men', 'https://evil.example', '/\\evil.example', '/.//evil.example', '/men/..//evil.example'].map(
        (next): [string, RegExp] => [next, account],
      ),
    ]
    for (const [next, landing] of visits) {
      const tab = await page.context().newPage()
      await tab.goto(`/sign-in?next=${encodeURIComponent(next)}`)
      await expect(tab, next).toHaveURL(landing)
      await tab.close()
    }
  })

  test('a wrong code is explained by the field, which keeps the focus', async ({ page }) => {
    const mobile = freshMobile()
    await page.goto('/sign-in')
    await sendCode(page, mobile)
    const code = page.getByLabel('6-digit code')
    await expect(code).toBeFocused()

    // Too short: said before anything is sent.
    await code.fill('123')
    await page.getByRole('button', { name: 'Verify and sign in' }).click()
    await expect(page.getByRole('main').getByRole('alert')).toHaveText('Please enter all 6 digits of the code.')
    await expect(code).toBeFocused()
    await expect(code).toHaveAttribute('aria-invalid', 'true')

    // Wrong: the server's answer, with the attempts remaining; the code is selected to type over.
    const real = await latestCode(mobile.e164)
    const wrong = real === '000000' ? '111111' : '000000'
    await code.fill(wrong)
    await page.getByRole('button', { name: 'Verify and sign in' }).click()
    await expect(page.getByRole('main').getByRole('alert')).toHaveText('Incorrect code. 4 attempts remaining.')
    await expect(code).toBeFocused()
    await expect(code).toHaveAttribute('aria-invalid', 'true')
    expect(await code.evaluate((input: HTMLInputElement) => [input.selectionStart, input.selectionEnd])).toEqual([0, 6])
    await expectProfessionalCopy(page)

    // Typing clears the error; Change number goes back with the number kept.
    await code.press('Backspace')
    await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0)
    await page.getByRole('button', { name: 'Change number' }).click()
    const field = page.getByLabel('Mobile number')
    await expect(field).toBeFocused()
    await expect(field).toHaveValue(`${mobile.typed.slice(0, 5)} ${mobile.typed.slice(5)}`)
  })

  test('a number typed or sent before the page is interactive is kept', async ({ page }) => {
    // Hold the page's scripts back, as a slow connection would (routing also bypasses the cache).
    let release = () => {}
    let scripts = Promise.resolve()
    const holdScripts = () => {
      scripts = new Promise<void>((resolve) => (release = resolve))
    }
    await page.route('**/_next/static/**/*.js', async (route) => {
      await scripts
      await route.continue()
    })

    // Sent before the page is interactive: the press is kept and acted on once it is, and the
    // number never goes into the address (which would also lose ?next=).
    const first = freshMobile()
    holdScripts()
    await page.goto('/sign-in?next=/men', { waitUntil: 'domcontentloaded' })
    await sendCode(page, first)
    release()
    await expect(page.getByLabel('6-digit code')).toBeFocused()
    await expect(page.getByText(`Sent to ${first.shown}`)).toBeVisible()
    await expect(page).toHaveURL(/\/sign-in\?next=\/men$/)

    // Typed before, sent after: the number in the field is the one sent.
    const second = freshMobile()
    holdScripts()
    await page.goto('/sign-in?next=/men', { waitUntil: 'domcontentloaded' })
    await page.getByLabel('Mobile number').fill(second.typed)
    release()
    await expect
      .poll(() => page.getByLabel('Mobile number').evaluate((input) => Object.keys(input).some((key) => key.startsWith('__reactFiber'))))
      .toBe(true)
    await page.getByRole('button', { name: 'Send code' }).click()
    await expect(page.getByText(`Sent to ${second.shown}`)).toBeVisible()
  })

  test('an invalid mobile number is explained by the field', async ({ page }) => {
    await page.goto('/sign-in')
    await sendCode(page, { typed: '12345' })
    await expect(page.getByRole('main').getByRole('alert')).toHaveText('Enter a 10-digit mobile number, for example 98200 41873.')
    await expect(page.getByLabel('Mobile number')).toBeFocused()
    await expect(page.getByLabel('Mobile number')).toHaveAttribute('aria-invalid', 'true')
  })

  test('while a code is being sent the button says so, the former message goes, and a second press sends nothing more', async ({ page }) => {
    await page.goto('/sign-in')
    const number = page.getByLabel('Mobile number')
    const send = page.getByRole('button', { name: 'Send code' })
    const refused = page.getByRole('main').getByRole('alert')
    await number.fill('12345')
    await send.click()
    await expect(refused).toBeVisible()
    await expect(number).toBeFocused()

    // An SMS takes a few seconds: the next answer waits until the page has been read.
    let sent = 0
    let answer = () => {}
    const answered = new Promise<void>((resolve) => (answer = resolve))
    await page.route('**/*', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback()
      sent += 1
      await answered
      await route.continue()
    })
    await send.click()
    const sending = page.getByRole('button', { name: 'Sending your code' })
    await expect(sending).toBeVisible()
    await expect(sending).toHaveAttribute('aria-disabled', 'true')
    await expect(refused).toBeHidden()
    await expect(number).toHaveValue('12345')
    await number.press('Enter')
    answer()
    await expect(refused).toBeVisible()
    await expect(send).toBeVisible()
    expect(sent).toBe(1)
  })

  test('the resend button counts down, then sends a new code', async ({ page }) => {
    const mobile = freshMobile()
    await page.clock.install()
    await page.goto('/sign-in?next=/men/new-in')
    await sendCode(page, mobile)
    await expect(page.getByLabel('6-digit code')).toBeFocused()

    const waiting = page.getByRole('button', { name: /^Resend code in 0:(30|29)$/ })
    await expect(waiting).toBeDisabled()
    await page.clock.fastForward(10_000)
    await expect(page.getByRole('button', { name: /^Resend code in 0:(20|19)$/ })).toBeDisabled()
    await page.clock.fastForward(21_000)
    const resend = page.getByRole('button', { name: 'Resend code', exact: true })
    await expect(resend).toBeEnabled()

    // The server's own 30 seconds have not passed in real time.
    const first = await latestCode(mobile.e164)
    await forgetSignInCodeLimits()
    await resend.click()
    await expect(page.getByRole('main').getByRole('status').filter({ hasText: `We have sent a new code to ${mobile.shown}.` })).toBeVisible()
    await expect(page.getByRole('button', { name: /^Resend code in 0:(30|29)$/ })).toBeDisabled()
    await expect(page.getByLabel('6-digit code')).toBeFocused()

    let second = first
    await expect.poll(async () => (second = await latestCode(mobile.e164))).not.toBe(first)
    await page.getByLabel('6-digit code').fill(second)
    await page.getByRole('button', { name: 'Verify and sign in' }).click()
    await expect(page).toHaveURL(/\/men\/new-in$/)
  })

  test('signs in with a code by email, which opens an account of its own', async ({ page }) => {
    const address = `asha.${Date.now()}@example.in`
    await page.goto('/sign-in?next=/account/details')
    await page.getByRole('button', { name: 'Use your email address instead' }).click()
    const main = page.getByRole('main')
    const email = main.getByLabel('Email address', { exact: true })
    await expect(email).toBeFocused()
    await expect(email).toHaveAttribute('autocomplete', 'email')
    await expect(main.getByText('We will send a 6-digit code to this address.')).toBeVisible()
    await expect(main.getByLabel('Mobile number')).toHaveCount(0)

    // Not an email address: explained by the field.
    await email.fill('asha')
    await page.getByRole('button', { name: 'Send code' }).click()
    await expect(main.getByRole('alert')).toHaveText('Enter an email address, for example name@example.in.')
    await expect(email).toBeFocused()
    await expect(email).toHaveAttribute('aria-invalid', 'true')
    await expectProfessionalCopy(page)
    await axe(page, 'main')

    await email.fill(address)
    await page.getByRole('button', { name: 'Send code' }).click()
    const code = page.getByLabel('6-digit code')
    await expect(code).toBeFocused()
    await expect(main.getByText(`Sent to ${address}`)).toBeVisible()
    await expect(main).toContainText('Check the address above and your spam folder, or sign in with your mobile number.')
    await expectNoOverflow(page, 'Sign in, the code by email')
    await axe(page, 'main')

    // Change email address goes back with the address kept.
    await page.getByRole('button', { name: 'Change email address' }).click()
    await expect(email).toBeFocused()
    await expect(email).toHaveValue(address)
    // The code sent moments ago still works: the form returns to it.
    await page.getByRole('button', { name: 'Send code' }).click()
    await code.fill(await latestCode(address))
    await page.getByRole('button', { name: 'Verify and sign in' }).click()

    // The address signs in, so the account shows it and does not let it be changed there.
    await expect(page).toHaveURL(/\/account\/details$/)
    await expect(main).toContainText(`You sign in with this email address, and we send your order confirmations to it. To change it, please call customer care on`)
    // Only what is on the screen: the sign-in page is kept, hidden, with the address and its number field.
    await expect(main.getByText(address, { exact: true }).filter({ visible: true })).toHaveCount(1)
    await expect(main.getByRole('textbox', { name: 'Email address' })).toHaveCount(0)
    await expect(main.getByText('Mobile number', { exact: true }).filter({ visible: true })).toHaveCount(0)
    await main.getByRole('textbox', { name: 'Full name' }).fill('Asha Menon')
    await main.getByRole('button', { name: 'Save changes' }).click()
    await expect(main.getByRole('status').filter({ hasText: 'Your details have been saved.' })).toBeVisible()
    await expectProfessionalCopy(page)
    await expectNoOverflow(page, 'Account details, signed in by email')
  })

  test('a code asked for in another browser neither works here nor stops this one', async ({ page, browser }) => {
    const mobile = freshMobile()
    const stranger = await browser.newContext()
    const theirs = await stranger.newPage()
    await theirs.goto('/sign-in')
    await sendCode(theirs, mobile)
    await expect(theirs.getByLabel('6-digit code')).toBeFocused()
    const first = await latestCode(mobile.e164)

    await page.goto('/sign-in?next=/men')
    await sendCode(page, mobile)
    await expect(page.getByLabel('6-digit code')).toBeFocused()
    let own = first
    await expect.poll(async () => (own = await latestCode(mobile.e164))).not.toBe(first)
    await page.getByLabel('6-digit code').fill(first)
    await page.getByRole('button', { name: 'Verify and sign in' }).click()
    await expect(page.getByRole('main').getByRole('alert')).toHaveText('Incorrect code. 4 attempts remaining.')
    await page.getByLabel('6-digit code').fill(own)
    await page.getByRole('button', { name: 'Verify and sign in' }).click()
    await expect(page).toHaveURL(/\/men$/)

    // Its owner has signed in: the code sent before is used up with the rest.
    await theirs.getByLabel('6-digit code').fill(first)
    await theirs.getByRole('button', { name: 'Verify and sign in' }).click()
    await expect(theirs.getByRole('main').getByRole('alert')).toHaveText('This code has expired. Please request a new code.')
    await stranger.close()
  })

  test('the two ways to receive a code lead to each other, from either step', async ({ page }) => {
    const mobile = freshMobile()
    await page.goto('/sign-in')
    await sendCode(page, mobile)
    await expect(page.getByLabel('6-digit code')).toBeFocused()
    await page.getByRole('button', { name: 'Use your email address instead' }).click()
    await expect(page.getByRole('main').getByLabel('Email address', { exact: true })).toBeFocused()
    await page.getByRole('button', { name: 'Use your mobile number instead' }).click()
    await expect(page.getByLabel('Mobile number')).toBeFocused()
    await expect(page.getByLabel('Mobile number')).toHaveValue(`${mobile.typed.slice(0, 5)} ${mobile.typed.slice(5)}`)
  })
})

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false })

  test('the page says that signing in needs JavaScript and keeps its other routes', async ({ page }) => {
    await page.goto('/sign-in')
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in or create an account' })).toBeVisible()
    // Text inside <noscript> is left out of Playwright's text matching, so read the page's own text.
    await expect.poll(() => page.locator('main').evaluate((main: HTMLElement) => main.innerText)).toContain('To sign in, please enable JavaScript in your browser and reload this page.')
    await expect(page.getByRole('button', { name: 'Send code' })).toBeHidden()
    await expect(page.getByRole('main').getByRole('link', { name: 'Track an order' })).toBeVisible()
    await expect(page.getByRole('main').getByRole('link', { name: 'Continue as a guest' })).toBeVisible()
  })
})

test.describe('the sign-in drawer', () => {
  test.beforeEach(({ page }) => {
    test.skip(page.viewportSize()!.width < 1080, 'The header Account button is shown from 1080 px')
  })

  test('opens from the header Account button and closes on Esc', async ({ page }) => {
    await page.goto('/')
    const account = page.getByRole('banner').getByRole('button', { name: 'Account' })
    await expect(account).toHaveAttribute('aria-haspopup', 'dialog')
    await account.click()

    const drawer = page.getByRole('dialog', { name: 'Sign in or create an account' })
    await expect(drawer).toBeVisible()
    await expect(account).toHaveAttribute('aria-expanded', 'true')
    await expect(drawer.getByLabel('Mobile number')).toBeFocused()
    await expect(drawer.getByText('We will send a 6-digit code by SMS.')).toBeVisible()
    await expect(drawer.getByRole('button', { name: 'Send code' })).toBeVisible()
    await expect(drawer.getByRole('button', { name: 'Use your email address instead' })).toBeVisible()
    await expect(drawer.getByRole('heading', { name: 'New to Stitchford?' })).toBeVisible()
    await expect(drawer.getByRole('listitem')).toHaveText(['Track orders and returns', 'Keep your wishlist on every device', 'Check out faster'])
    await expect(drawer.getByRole('heading', { name: 'Ordered as a guest?' })).toBeVisible()
    await expect(drawer.getByRole('link', { name: 'Track an order' })).toHaveAttribute('href', '/track')
    await expect(drawer.getByRole('button', { name: 'Continue as a guest' })).toBeVisible()
    await expect(drawer.getByRole('link', { name: 'Terms of sale' })).toHaveAttribute('href', '/legal/terms')
    await expect(drawer.getByRole('link', { name: 'Privacy policy' })).toHaveAttribute('href', '/legal/privacy')
    await expectProfessionalCopy(page)
    await axe(page, 'dialog[open]')

    await page.keyboard.press('Escape')
    await expect(drawer).toBeHidden()
    await expect(account).toBeFocused()
    await expect(account).toHaveAttribute('aria-expanded', 'false')

    // Continue as a guest closes it too.
    await account.click()
    await expect(drawer).toBeVisible()
    await drawer.getByRole('button', { name: 'Continue as a guest' }).click()
    await expect(drawer).toBeHidden()
  })

  test('signs in inside the drawer, which then says so', async ({ page }) => {
    await clearCodes(KABIR.e164)
    await page.goto('/')
    await page.getByRole('banner').getByRole('button', { name: 'Account' }).click()
    const drawer = page.getByRole('dialog', { name: 'Sign in or create an account' })
    await sendCode(drawer, KABIR)
    await expect(drawer.getByText(`Sent to ${KABIR.shown}`)).toBeVisible()
    // The notes for new customers give way to help with the code.
    await expect(drawer.getByRole('heading', { name: 'New to Stitchford?' })).toBeHidden()
    await expect(drawer.getByRole('heading', { name: 'Not received your code?' })).toBeVisible()

    await drawer.getByLabel('6-digit code').fill(await latestCode(KABIR.e164))
    await drawer.getByRole('button', { name: 'Verify and sign in' }).click()

    const done = page.getByRole('dialog', { name: 'You are signed in' })
    await expect(done.getByRole('status')).toHaveText('Welcome back, Kabir. Your bag and wishlist are saved to your account.')
    await expect(done.getByRole('status')).toBeFocused()
    await expect(done.getByRole('link', { name: 'Go to your account' })).toHaveAttribute('href', '/account')
    // Kabir has not ordered yet, so there is no latest order to show.
    await expect(done.getByRole('heading', { name: 'Your latest order' })).toHaveCount(0)
    await expectProfessionalCopy(page)

    await done.getByRole('button', { name: 'Continue shopping' }).click()
    await expect(done).toBeHidden()
    // The header's Account is now a link to the account, and has the focus back.
    const account = page.getByRole('banner').getByRole('link', { name: 'Account, signed in as Kabir' })
    await expect(account).toHaveAttribute('href', '/account')
    await expect(account).toBeFocused()
  })

  test('a returning customer sees their latest order under the welcome (SignIn board)', async ({ page }) => {
    await clearCodes(ANANYA.e164)
    await page.goto('/')
    await page.getByRole('banner').getByRole('button', { name: 'Account' }).click()
    const drawer = page.getByRole('dialog', { name: 'Sign in or create an account' })
    await sendCode(drawer, ANANYA)
    await drawer.getByLabel('6-digit code').fill(await latestCode(ANANYA.e164))
    await drawer.getByRole('button', { name: 'Verify and sign in' }).click()

    const done = page.getByRole('dialog', { name: 'You are signed in' })
    const latest = done.getByRole('region', { name: 'Your latest order' })
    await expect(latest).toBeVisible()
    await expect(latest.getByText('The Denim Shirt in Indigo, size L (42)', { exact: true })).toBeVisible()
    await expect(latest.getByText(new RegExp(`^Order SF-0396, placed ${dayIn2026('21 October')}\\. `))).toBeVisible()
    await expect(latest.getByRole('link', { name: 'Track this order' })).toHaveAttribute('href', '/account/orders/SF-0396')
    await expectProfessionalCopy(page)
    await axe(page, 'dialog[open]')

    // Following it closes the drawer on the way to the order.
    await latest.getByRole('link', { name: 'Track this order' }).click()
    await page.waitForURL(/\/account\/orders\/SF-0396$/)
    await expect(done).toBeHidden()
  })
})
