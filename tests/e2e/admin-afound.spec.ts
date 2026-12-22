import AxeBuilder from '@axe-core/playwright'
import { createHash, randomBytes, scryptSync } from 'node:crypto'
import { expect, test, type Page } from './base'
import postgres from 'postgres'

/*
 * The office's foundation in the browser, at 1440 px (desktop project) and 390 px (phone project):
 * signing in and out, the way back to the page asked for, a wrong password, the navigation each
 * role sees, a customer kept out, the office kept out of search engines, and the shared
 * components (the confirmation dialog by keyboard, sortable headings) on /styleguide/admin.
 */

const db = postgres(process.env.TEST_DATABASE_URL ?? 'postgres://tenter:tenter@127.0.0.1:5432/tenter_test', { max: 1 })
const PASSWORD = 'stitchford-office-2026'
const STAFF = {
  owner: { email: 'priya@stitchford.com', name: 'Priya Nair', role: 'Owner' },
  manager: { email: 'arjun@stitchford.com', name: 'Arjun Shah', role: 'Manager' },
  assistant: { email: 'neha@stitchford.com', name: 'Neha Kulkarni', role: 'Assistant' },
} as const
/** The office's navigation in its groups (CONTENT.md, Office navigation), every section an owner has. */
const GROUPS = {
  Shop: ['Overview', 'Orders', 'Returns', 'Customers', 'Complaints', 'Discounts', 'Sales figures', 'Newsletter', 'Messages'],
  // The shop sells men's clothing only: there is no Women and Men screen.
  Catalogue: ['Products', 'Stock', 'Reviews', 'Categories', 'Fabrics', 'Size guide'],
  Site: ['Home page', 'Collections', 'Fabrics page', 'Pages', 'Journal', 'Menus and footer', 'Announcement', 'Standard wording', 'Photographs', 'Old addresses'],
  Settings: ['Shop status', 'Store details', 'Contact and legal', 'Policies', 'Delivery', 'Appearance', 'Office notices', 'Staff', 'History'],
} as const
/** What each role does not see: staff accounts and History are the owner's, the takings and the newsletter the owner's and managers'. */
const LEFT_OUT = { owner: [], manager: ['Staff', 'History'], assistant: ['Staff', 'History', 'Sales figures', 'Newsletter'] } as const
const sectionsOf = (role: keyof typeof LEFT_OUT, group?: keyof typeof GROUPS) =>
  (group ? [...GROUPS[group]] : Object.values(GROUPS).flat()).filter((s) => !(LEFT_OUT[role] as readonly string[]).includes(s))

test.beforeEach(async () => {
  // Every test browser shares this machine's address: start each test with clean sign-in counts.
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
})

test.afterAll(async () => {
  await db.end()
})

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768
const office = (page: Page) => page.getByRole('navigation', { name: 'Stitchford office' })

async function fillSignIn(page: Page, email: string, password: string) {
  await page.getByLabel('Email address').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
}

async function signIn(page: Page, who: keyof typeof STAFF, path = '/admin') {
  await page.goto(path)
  await expect(page).toHaveURL(/\/admin\/sign-in/)
  await fillSignIn(page, STAFF[who].email, PASSWORD)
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

test.describe('signing in to the office', () => {
  test('a signed-out visit goes to sign in, then back to the page asked for', async ({ page }) => {
    await page.goto('/admin/orders?status=confirmed')
    await expect(page).toHaveURL('/admin/sign-in?next=%2Fadmin%2Forders%3Fstatus%3Dconfirmed')
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible()
    // The sign-in page stands alone: no navigation.
    await expect(office(page)).toHaveCount(0)
    await axe(page)

    await fillSignIn(page, STAFF.owner.email, PASSWORD)
    await expect(page).toHaveURL('/admin/orders?status=confirmed')
    await expect(page.getByRole('heading', { level: 1, name: 'Orders' })).toBeVisible()
    await expect(page.getByRole('banner')).toContainText('Priya Nair')
    await expect(page.getByRole('banner')).toContainText('Owner')
    await expect(office(page).getByRole('link', { name: 'Orders' })).toHaveAttribute('aria-current', 'page')
    await expect(page).toHaveTitle('Orders | Stitchford office')
  })

  test('a wrong password is refused with one message beside the password, and focus goes there', async ({ page }) => {
    await page.goto('/admin/sign-in')
    await fillSignIn(page, STAFF.manager.email, 'not-the-password')
    const password = page.getByLabel('Password', { exact: true })
    await expect(page.getByRole('main').getByRole('alert')).toHaveText('Incorrect email address or password.')
    await expect(password).toBeFocused()
    await expect(password).toHaveAttribute('aria-invalid', 'true')
    await expect(password).toHaveAttribute('aria-describedby', /error/)
    await expect(page.getByLabel('Email address')).toHaveValue(STAFF.manager.email)
    await expect(page).toHaveURL('/admin/sign-in')

    // An address that is not a staff account gets the same words.
    await fillSignIn(page, 'someone@example.in', PASSWORD)
    await expect(page.getByRole('main').getByRole('alert')).toHaveText('Incorrect email address or password.')
  })

  test('an empty form is explained beside each field', async ({ page }) => {
    await page.goto('/admin/sign-in')
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(page.getByText('Enter your email address.')).toBeVisible()
    await expect(page.getByText('Enter your password.')).toBeVisible()
    await expect(page.getByLabel('Email address')).toBeFocused()
  })

  test('never goes on to a page outside the office', async ({ page }) => {
    await page.goto('/admin/sign-in?next=https%3A%2F%2Fevil.example%2Fadmin')
    await fillSignIn(page, STAFF.owner.email, PASSWORD)
    await expect(page).toHaveURL('/admin')
    await page.goto('/admin/sign-in?next=%2F%2Fevil.example')
    await expect(page).toHaveURL('/admin')
  })

  test('the password can be shown while typing', async ({ page }) => {
    await page.goto('/admin/sign-in')
    const password = page.getByLabel('Password', { exact: true })
    await password.fill('selvedge')
    const show = page.getByRole('button', { name: 'Show password' })
    await expect(show).toHaveAttribute('aria-pressed', 'false')
    await show.click()
    await expect(password).toHaveAttribute('type', 'text')
    await expect(show).toHaveAttribute('aria-pressed', 'true')
  })

  test('signing out ends the session and leaves nothing of the office to go back to', async ({ page, context }) => {
    await signIn(page, 'assistant', '/admin/orders')
    expect((await context.cookies()).find((c) => c.name.endsWith('_staff'))).toMatchObject({ httpOnly: true, sameSite: 'Strict', path: '/' })
    await page.getByRole('button', { name: 'Sign out' }).click()
    await expect(page).toHaveURL('/admin/sign-in')
    expect((await context.cookies()).find((c) => c.name.endsWith('_staff'))).toBeUndefined()
    // The next person at the computer: the sign-in form is empty, and Back does not bring the office back.
    await expect(page.getByLabel('Email address')).toHaveValue('')
    await expect(page.getByLabel('Password', { exact: true })).toHaveValue('')
    await page.goBack()
    await expect(page).toHaveURL(/\/admin\/sign-in/)
    await expect(page.getByText('Neha Kulkarni')).toHaveCount(0)
    await page.goto('/admin/stock')
    await expect(page).toHaveURL('/admin/sign-in?next=%2Fadmin%2Fstock')
  })

  test('a sign-out sent from another site is refused', async ({ request }) => {
    const response = await request.post('/admin/sign-out', { headers: { origin: 'https://evil.example' }, maxRedirects: 0 })
    expect(response.status()).toBe(403)
  })

  test('a temporary password must be replaced before the office opens', async ({ page }) => {
    // As an owner gives it, or npm run admin:create prints it (scrypt, as src/lib/password.ts stores it).
    const email = `kiran.${Date.now()}@example.in`
    const salt = randomBytes(16)
    const hash = `scrypt$${salt.toString('base64')}$${scryptSync('kq7m-x3pt-9wnc-h2fd', salt, 64).toString('base64')}`
    await db`insert into staff (email, name, role, password_hash, must_change_password) values (${email}, 'Kiran Rao', 'assistant', ${hash}, true)`

    await page.goto('/admin/orders')
    await fillSignIn(page, email, 'kq7m-x3pt-9wnc-h2fd')
    await expect(page).toHaveURL('/admin/password?next=%2Fadmin%2Forders')
    await expect(page.getByRole('heading', { level: 1, name: 'Set a new password' })).toBeVisible()
    await expect(office(page)).toHaveCount(0)
    // Every other page sends them back here until they have.
    await page.goto('/admin/stock')
    await expect(page).toHaveURL('/admin/password?next=%2Fadmin%2Fstock')

    await page.getByLabel('Temporary password').fill('kq7m-x3pt-9wnc-h2fd')
    await page.getByLabel('New password').fill('too-short')
    await page.getByRole('button', { name: 'Save new password' }).click()
    await expect(page.getByText('Use at least 12 characters.')).toBeVisible()
    await expect(page.getByLabel('New password')).toBeFocused()

    await page.getByLabel('Temporary password').fill('kq7m-x3pt-9wnc-h2fd')
    await page.getByLabel('New password').fill('a quiet morning in the cutting room')
    await page.getByRole('button', { name: 'Save new password' }).click()
    await expect(page.getByRole('main').getByRole('status')).toContainText('Password changed.')
    await page.getByRole('link', { name: 'Continue to the office' }).click()
    await expect(page).toHaveURL('/admin/stock')
    await expect(page.getByRole('heading', { level: 1, name: 'Stock' })).toBeVisible()
  })

  test('a signed-in visit to the sign-in page goes straight on', async ({ page }) => {
    await signIn(page, 'manager')
    await page.goto('/admin/sign-in?next=%2Fadmin%2Freturns')
    await expect(page).toHaveURL('/admin/returns')
  })
})

test.describe('the office for each role', () => {
  for (const role of ['owner', 'manager', 'assistant'] as const) {
    test(`the ${role} sees the sections of the role`, async ({ page }) => {
      await signIn(page, role)
      await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible()
      await expect(page.getByRole('banner')).toContainText(STAFF[role].name)
      await expect(page.getByRole('banner')).toContainText(STAFF[role].role)
      // The four groups and the sections of the one in use (Shop, on the overview): under its name in
      // the column from 1080 px, after the groups on phones.
      const [shop, ...others] = Object.keys(GROUPS)
      const expected = isPhone(page) ? [shop!, ...others, ...sectionsOf(role, 'Shop')] : [shop!, ...sectionsOf(role, 'Shop'), ...others]
      // Orders and Returns say how much waits in them, when something does.
      const waits: Record<string, RegExp> = { Orders: /^Orders(\d+ orders? to pack)?$/, Returns: /^Returns(\d+ open returns?)?$/ }
      await expect(office(page).getByRole('link')).toHaveText(expected.map((name) => waits[name] ?? name))
      await expect(office(page).getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page')
      // Every section in the navigation can be reached: 44 px targets on touch, at least 24 px with a mouse (WCAG 2.2, 2.5.8).
      for (const link of await office(page).getByRole('link').all()) {
        const box = await link.boundingBox()
        expect(box!.height).toBeGreaterThanOrEqual(isPhone(page) ? 44 : 24)
      }
      await office(page).getByRole('link', { name: 'Catalogue', exact: true }).click()
      await expect(page).toHaveURL('/admin/products')
      await office(page).getByRole('link', { name: 'Stock' }).click()
      await expect(page).toHaveURL('/admin/stock')
      await expect(page.getByRole('heading', { level: 1, name: 'Stock' })).toBeVisible()
      await expect(office(page).getByRole('link', { name: 'Stock' })).toHaveAttribute('aria-current', 'page')
    })
  }

  test('a manager who opens Staff is told it is not part of the role', async ({ page }) => {
    await signIn(page, 'manager')
    await page.goto('/admin/staff')
    await expect(page).toHaveURL('/admin/no-access?section=staff')
    await expect(page.getByRole('heading', { level: 1, name: 'Access restricted' })).toBeVisible()
    await expect(page.getByText('Staff is not included in the manager role. Contact an owner to request access.')).toBeVisible()
    await page.getByRole('link', { name: 'Go to overview' }).click()
    await expect(page).toHaveURL('/admin')
  })

  test('the owner can open Staff', async ({ page }) => {
    await signIn(page, 'owner', '/admin/staff')
    await expect(page).toHaveURL('/admin/staff')
    await expect(page.getByRole('heading', { level: 1, name: 'Staff' })).toBeVisible()
    await axe(page)
    // An old link to the page that says a section is not part of the role, for a role that has it.
    await page.goto('/admin/no-access?section=staff')
    await expect(page).toHaveURL('/admin/staff')
  })

  test('an assistant who opens a page inside an open section is told that page is not part of the role', async ({ page }) => {
    await signIn(page, 'assistant')
    await page.goto('/admin/products/new')
    await expect(page).toHaveURL('/admin/no-access')
    await expect(page.getByText('This page is not included in the assistant role. Contact an owner to request access.')).toBeVisible()
  })

  test('an address the office does not have gets the office’s own page, with a 404', async ({ page }) => {
    await signIn(page, 'assistant')
    // The Women and Men screen is gone with the women's shop.
    for (const path of ['/admin/ordrs', '/admin/stock/12/oops', '/admin/sides']) {
      const response = await page.goto(path)
      expect(response!.status(), path).toBe(404)
      await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible()
      // Inside the office, not the shop: the navigation of the role, and no Bag.
      await expect(office(page).getByRole('link', { name: 'Shop', exact: true })).toBeVisible()
      await expect(page.getByRole('link', { name: /^Bag/ })).toHaveCount(0)
      await expect(page).toHaveTitle('Stitchford office')
    }
    await page.getByRole('link', { name: 'Go to overview' }).click()
    await expect(page).toHaveURL('/admin')
  })

  test('Change password and View shop can be reached at every width', async ({ page }) => {
    await signIn(page, 'assistant', '/admin/orders')
    await expect(page.getByRole('link', { name: 'View shop (opens in a new tab)' })).toBeVisible()
    const change = page.getByRole('link', { name: 'Change password' })
    await expect(change).toBeVisible()
    expect((await change.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    await change.click()
    await expect(page).toHaveURL('/admin/password')
    await expect(page.getByRole('heading', { level: 1, name: 'Change password' })).toBeVisible()
  })

  test('a password typed on the password page is cleared once the page is left', async ({ page }) => {
    await signIn(page, 'assistant', '/admin/password')
    await expect(page).toHaveURL('/admin/password')
    const current = page.getByLabel('Current password')
    await current.fill('half-typed secret')
    await page.getByRole('link', { name: 'Back to the office' }).click()
    await expect(page).toHaveURL('/admin')
    // The router keeps the page in the document, hidden: nothing typed waits there.
    await expect.poll(() => page.locator('input[name="current"]').evaluateAll((inputs) => inputs.map((i) => (i as HTMLInputElement).value))).toEqual(
      expect.not.arrayContaining(['half-typed secret']),
    )
    await page.goBack()
    await expect(page).toHaveURL('/admin/password')
    await expect(page.getByLabel('Current password')).toHaveValue('')
  })

  test('a customer signed in to the shop cannot open the office', async ({ page, context }) => {
    const token = randomBytes(32).toString('base64url')
    const [user] = await db<{ id: string }[]>`select id from users where mobile = '+919820041873'`
    await db`insert into sessions (id, user_id, expires_at) values (${createHash('sha256').update(token).digest('hex')}, ${user!.id}, now() + interval '1 day')`
    await context.addCookies([{ name: 'stitchford_session', value: token, domain: 'localhost', path: '/', sameSite: 'Lax' }])
    // The same token in the office's cookie opens nothing either.
    await context.addCookies([{ name: 'stitchford_staff', value: token, domain: 'localhost', path: '/', sameSite: 'Strict' }])
    await page.goto('/admin/orders')
    await expect(page).toHaveURL('/admin/sign-in?next=%2Fadmin%2Forders')
    await expect(office(page)).toHaveCount(0)
    await page.goto('/admin')
    await expect(page).toHaveURL('/admin/sign-in')
  })

  test('the office is kept out of search engines', async ({ page, request }) => {
    const response = await page.goto('/admin/sign-in')
    expect(response!.headers()['x-robots-tag']).toBe('noindex, nofollow')
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/)
    const redirect = await request.get('/admin/orders', { maxRedirects: 0 })
    expect(redirect.status()).toBe(307)
    expect(redirect.headers()['x-robots-tag']).toBe('noindex, nofollow')
    // Only the upload route handlers themselves skip the proxy, not addresses that start like them.
    for (const path of ['/admin/site/photographs/uploads', '/admin/site/photographs/upload1']) {
      const near = await request.get(path, { maxRedirects: 0 })
      expect(near.status(), path).toBe(307)
      expect(near.headers()['x-robots-tag'], path).toBe('noindex, nofollow')
    }
    // The upload route still answers for itself (no redirect to sign in): signed out, it refuses.
    const upload = await request.post('/admin/site/photographs/upload', { maxRedirects: 0, headers: { origin: new URL(page.url()).origin } })
    expect(upload.status()).toBe(403)
    expect(await upload.json()).toMatchObject({ ok: false })
    expect(await (await request.get('/robots.txt')).text()).toContain('Disallow: /admin')
  })
})

test.describe('the office’s shared components', () => {
  test('the confirmation dialog works by keyboard: names the action, explains problems, closes with Esc', async ({ page }) => {
    await page.goto('/styleguide/admin')
    const trigger = page.getByRole('button', { name: 'Cancel order', exact: true })
    await trigger.focus()
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog', { name: 'Cancel order SF-0421?' })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByLabel('Reason')).toBeFocused()

    // Focus stays inside the dialog.
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Tab')
      expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true)
    }

    await dialog.getByRole('button', { name: 'Cancel order SF-0421' }).click()
    await expect(dialog.getByText('Enter a reason for cancelling the order.')).toBeVisible()
    await expect(dialog.getByLabel('Note for the order')).toBeFocused()
    await expect(dialog.getByLabel('Note for the order')).toHaveAttribute('aria-invalid', 'true')

    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(trigger).toBeFocused()

    // Opened again, it starts afresh; confirmed, it closes and says what was done.
    await trigger.click()
    await expect(dialog.getByText('Enter a reason for cancelling the order.')).toHaveCount(0)
    await dialog.getByLabel('Note for the order').fill('The customer called to cancel.')
    await dialog.getByRole('button', { name: 'Cancel order SF-0421' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('region', { name: 'Notifications' }).getByText('Order SF-0421 cancelled.')).toBeVisible()
  })

  test('a button that is working shows its label in full, even one as short as Publish', async ({ page }) => {
    await page.goto('/styleguide/admin')
    const buttons = page.getByRole('region', { name: 'Working buttons' }).getByRole('button')
    await expect(buttons).toHaveText([/Publishing$/, /Saving changes$/, /Adding$/, /Restoring$/])
    const cut = await buttons.evaluateAll((all) =>
      all.map((button) => {
        const label = document.createRange()
        label.selectNodeContents([...button.querySelectorAll('span')].at(-1)!)
        const words = label.getBoundingClientRect()
        const box = button.getBoundingClientRect()
        const style = getComputedStyle(button)
        // A text button has no edge of its own: its label may use the space beside it.
        const room = parseFloat(style.borderLeftWidth) ? 0 : 12
        return words.left >= box.left - room && words.right <= box.right + room && words.top >= box.top - 2 && words.bottom <= box.bottom + 2 ? '' : `${label.toString()}: ${Math.round(words.left - box.left)} to ${Math.round(words.right - box.left)} of ${Math.round(box.width)}`
      }),
    )
    expect(cut).toEqual(['', '', '', ''])
  })

  test('sortable headings and filters keep their state in the address', async ({ page }) => {
    test.skip(isPhone(page), 'Phones stack the rows; the headings are for screen readers there.')
    await page.goto('/styleguide/admin')
    const table = page.getByRole('table', { name: 'Orders' })
    await expect(table.getByRole('columnheader', { name: 'Placed' })).toHaveAttribute('aria-sort', 'descending')
    await table.getByRole('link', { name: 'Total' }).click()
    await expect(page).toHaveURL('/styleguide/admin?sort=total&dir=desc')
    await expect(table.getByRole('columnheader', { name: 'Total' })).toHaveAttribute('aria-sort', 'descending')
    await expect(table.getByRole('rowheader').first()).toHaveText('SF-0419')
    await table.getByRole('link', { name: 'Total' }).click()
    await expect(page).toHaveURL('/styleguide/admin?sort=total&dir=asc')

    await page.getByLabel('Status', { exact: true }).selectOption('packed')
    await page.getByRole('button', { name: 'Apply filters' }).click()
    await expect(page).toHaveURL('/styleguide/admin?sort=total&dir=asc&q=&status=packed&from=')
    await expect(table.getByRole('rowheader')).toHaveText(['SF-0420'])
    await page.getByRole('link', { name: /Clear filters/ }).click()
    await expect(page).toHaveURL('/styleguide/admin?sort=total&dir=asc')
  })
})
