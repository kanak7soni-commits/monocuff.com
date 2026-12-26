import AxeBuilder from '@axe-core/playwright'
import { createHash, randomBytes } from 'node:crypto'
import { expect, test, type Locator, type Page } from './base'
import { db } from './db'

/*
 * Accessibility and performance on the production build, at 1440 px (desktop project) and 390 px
 * (phone project): axe on every main page and in the states a customer meets (dialogs, drawers,
 * menus, errors), unique ids, touch targets, reflow at 320 px and text spacing (WCAG 1.4.10 and
 * 1.4.12), hover colours on dark grounds, reduced motion, and the performance budget: no layout
 * shift from the web fonts, the largest photograph above the fold fetched at once, photographs
 * fetched at the width they are shown, and prefetches that finish rather than staying open.
 */

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768
const isDesktop = (page: Page) => (page.viewportSize()?.width ?? 1440) >= 1080
const main = (page: Page) => page.getByRole('main')

async function axe(page: Page) {
  // Next.js streams a page's title: on the page a Server Action draws again (Decline payment,
  // Request pickup), the old <title> is taken away and the new one arrives a moment later (about
  // 300 ms, measured). axe waits for it, so it judges the page and not that moment; a page with no
  // title at all still fails here.
  await expect(page).toHaveTitle(/\S/)
  // The paper grain on every ground and the twill of the woven labels are background images, and
  // axe cannot work out a colour behind one: it would leave the contrast of nearly every word
  // unchecked. They are set aside while it runs (the grain is 3 %, so the ground colour stands).
  const plain = await page.addStyleTag({ content: '*, *::before, *::after { background-image: none !important; }' })
  // A title streams in just after a client-side navigation: check the page once it has settled.
  await expect(page).not.toHaveTitle('')
  // @axe-core/playwright types its Page against an older Playwright; the object is the same.
  const results = await new AxeBuilder({ page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'] }).analyze()
  await plain.evaluate((element) => (element as Element).remove())
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
}

/** No id appears twice: a label, description or heading reference would name the wrong element. */
async function expectUniqueIds(page: Page) {
  const duplicates = await page.evaluate(() => {
    const seen = new Map<string, number>()
    for (const el of document.querySelectorAll('[id]')) seen.set(el.id, (seen.get(el.id) ?? 0) + 1)
    return [...seen].filter(([, n]) => n > 1).map(([id]) => id)
  })
  expect(duplicates).toEqual([])
}

/** The page has its heading and nothing is still streaming in. */
async function settled(page: Page) {
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0)
}

/** Waits until React has hydrated a control, so a click is not lost before the page is interactive. */
async function interactive(control: Locator) {
  await expect.poll(() => control.evaluate((el) => Object.keys(el).some((key) => key.startsWith('__reactFiber')))).toBe(true)
}

async function sessionCookie(page: Page, token: string) {
  await page.context().addCookies([{ name: 'stitchford_session', value: token, domain: 'localhost', path: '/', sameSite: 'Lax' }])
}

/** Ananya Rao, signed in (the sign-in journey itself is in signin.spec.ts). */
async function signInAsAnanya(page: Page) {
  const token = randomBytes(32).toString('base64url')
  const id = createHash('sha256').update(token).digest('hex')
  const [user] = await db<{ id: string }[]>`select id from users where mobile = '+919820041873'`
  await db`insert into sessions (id, user_id, expires_at) values (${id}, ${user!.id}, now() + interval '1 day')`
  await sessionCookie(page, token)
}

/** A guest with the Denim Shirt in the bag. */
async function guestWithBag(page: Page) {
  const token = randomBytes(24).toString('base64url')
  const id = createHash('sha256').update(token).digest('hex')
  await db`insert into sessions (id, expires_at) values (${id}, now() + interval '1 day')`
  const [cart] = await db<{ id: string }[]>`insert into carts (session_id) values (${id}) returning id`
  const [variant] = await db<{ id: number }[]>`
    select v.id from variants v join products p on p.id = v.product_id
    where p.slug = 'the-denim-shirt' order by v.stock desc, v.id limit 1`
  await db`insert into cart_lines (cart_id, variant_id, quantity) values (${cart!.id}, ${variant!.id}, 1)`
  await sessionCookie(page, token)
}

/* ───────────────────────── Every main page ───────────────────────── */

const GUEST_PAGES = [
  '/',
  '/men/oxford-shirts',
  '/men/oxford-shirts?size=S&sort=price-asc',
  '/men/denim-shirts',
  '/men/new-in',
  '/men/sale',
  '/men/overshirts',
  '/search?q=linen',
  '/search?q=zzzz',
  '/fabrics',
  '/fabrics/oxford-cotton',
  '/products/the-oxford-shirt',
  '/products/the-cuban-collar-shirt',
  '/products/the-chambray-shirt',
  '/products/the-everyday-oxford-01',
  '/bag',
  '/wishlist',
  '/track',
  '/sign-in',
  '/journal',
  '/journal/how-a-shirt-should-fit',
  '/about',
  '/help/faqs',
  '/help/delivery',
  '/help/returns',
  '/help/size-guide',
  '/help/contact',
  '/legal/terms',
  '/legal/privacy',
  '/credits',
  '/the-old-autumn-lookbook',
]

const SIGNED_IN_PAGES = [
  '/account',
  '/account/orders/SF-0396',
  '/account/orders/SF-0371',
  '/account/orders/SF-0371/return',
  '/account/details',
  '/account/addresses',
  '/wishlist',
  '/invoice/SF-0396',
]

test.describe('every page passes axe', () => {
  for (const path of GUEST_PAGES) {
    test(`${path}`, async ({ page }) => {
      await page.goto(path)
      await settled(page)
      await axe(page)
      await expectUniqueIds(page)
    })
  }

  test('/checkout with an empty bag leads to the bag', async ({ page }) => {
    await page.goto('/checkout')
    await page.waitForURL(/\/bag$/)
    await settled(page)
    await expect(page).toHaveTitle(/^Your bag/)
    await axe(page)
  })

  for (const path of ['/bag', '/checkout']) {
    test(`${path} with an item in the bag`, async ({ page }) => {
      await guestWithBag(page)
      await page.goto(path)
      await settled(page)
      // On phones the checkout's order summary is folded away behind "Show order summary".
      await expect(main(page).getByText('The Denim Shirt').first()).toBeAttached()
      await axe(page)
      await expectUniqueIds(page)
    })
  }

  for (const path of SIGNED_IN_PAGES) {
    test(`${path}, signed in`, async ({ page }) => {
      await signInAsAnanya(page)
      await page.goto(path)
      await settled(page)
      await axe(page)
      await expectUniqueIds(page)
    })
  }
})

/* ───────────────────────── Dialogs, drawers, menus and errors ───────────────────────── */

test.describe('every state passes axe', () => {
  test('search, with results and with none', async ({ page }) => {
    await page.goto('/')
    const button = page.getByRole('button', { name: 'Search', exact: true })
    await interactive(button)
    await button.click()
    const dialog = page.getByRole('dialog', { name: 'Search' })
    await dialog.getByRole('combobox').or(dialog.getByRole('searchbox')).first().fill('denim')
    await expect(dialog.getByRole('link', { name: /The Denim Shirt/ }).first()).toBeVisible()
    await axe(page)
    await dialog.getByRole('combobox').or(dialog.getByRole('searchbox')).first().fill('zzzzq')
    await expect(dialog.getByText(/No results|nothing/i).first()).toBeVisible()
    await axe(page)
    await expectUniqueIds(page)
  })

  test('the menu: a category panel on desktop, the menu drawer on phones', async ({ page }) => {
    await page.goto('/')
    if (isDesktop(page)) {
      const chevron = page.getByRole('button', { name: 'Oxford shirts menu' })
      await interactive(chevron)
      await chevron.click()
      await expect(chevron).toHaveAttribute('aria-expanded', 'true')
      // The panel's columns are groups: the home page has its own "Shop by category" and "Shop by fabric".
      await expect(page.getByRole('group', { name: 'Shop by fabric' })).toBeVisible()
    } else {
      const menu = page.getByRole('button', { name: 'Menu', exact: true })
      await interactive(menu)
      await menu.click()
      await expect(page.getByRole('dialog').first()).toBeVisible()
    }
    await axe(page)
  })

  test('filters: a panel on desktop, the sheet on phones, and Shop the look', async ({ page }) => {
    // Denim shirts carry the starting look row.
    await page.goto('/men/denim-shirts')
    if (isPhone(page)) {
      const open = page.getByRole('button', { name: /^Filter and sort/ })
      await interactive(open)
      await open.click()
      await expect(page.getByRole('dialog', { name: 'Filter and sort' })).toBeVisible()
      await axe(page)
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog', { name: 'Filter and sort' })).toBeHidden()
    } else {
      const summary = page.getByRole('form', { name: 'Filter and sort' }).locator('summary', { hasText: 'Size' })
      await interactive(summary)
      await summary.click()
      await expect(page.getByRole('group', { name: 'Size' })).toBeVisible()
      await axe(page)
      await page.keyboard.press('Escape')
    }

    // The look's panel lists each piece under its own heading; the page holds the look twice
    // (desktop and phone rows), so the headings' ids must stay unique.
    const look = main(page).getByRole('button', { name: /^Shop (the look|both|all)/ }).first()
    await interactive(look)
    await look.click()
    const panel = page.getByRole('dialog', { name: 'Shop the look' })
    await expect(panel.getByRole('group', { name: /^Size/ }).first()).toBeVisible()
    await panel.getByRole('button', { name: /^Add/ }).last().click()
    await expect(panel.getByText(/^Please choose a size for the /).first()).toBeVisible()
    await axe(page)
    await expectUniqueIds(page)
  })

  test('product: no size chosen, the size guide and the bag drawer', async ({ page }) => {
    await page.goto('/products/the-denim-shirt')
    const add = main(page).getByRole('button', { name: 'Add to bag', exact: true }).first()
    await interactive(add)
    await add.click()
    await expect(main(page).getByText('Please choose a size.').first()).toBeVisible()
    await axe(page)

    await main(page).getByRole('button', { name: /^Size guide/ }).first().click()
    const guide = page.getByRole('dialog', { name: /^Size guide/ })
    await expect(guide).toBeVisible()
    await axe(page)
    await page.keyboard.press('Escape')
    await expect(guide).toBeHidden()

    const sizes = main(page).getByRole('group', { name: /^Size(: \S+)?$/ })
    // The sizes are toggle buttons; "Size guide" shares their group.
    await sizes.locator('button[aria-pressed]').filter({ hasNotText: 'Sold out' }).first().click()
    await add.click()
    const drawer = page.getByRole('dialog', { name: 'Added to your bag' })
    await expect(drawer).toBeVisible()
    await axe(page)
    await expectUniqueIds(page)
  })

  test('sign in: the drawer and the page, with their errors', async ({ page }) => {
    await page.goto('/sign-in')
    const send = main(page).getByRole('button', { name: 'Send code' })
    await interactive(send)
    await send.click()
    await expect(main(page).getByRole('alert').filter({ hasText: /mobile number/i }).first()).toBeVisible()
    await axe(page)

    if (isDesktop(page)) {
      await page.goto('/')
      const account = page.getByRole('button', { name: 'Account' })
      await interactive(account)
      await account.click()
      const drawer = page.getByRole('dialog', { name: 'Sign in or create an account' })
      await expect(drawer).toBeVisible()
      await drawer.getByRole('button', { name: 'Send code' }).click()
      await expect(drawer.getByRole('alert').first()).toBeVisible()
      await axe(page)
    }
  })

  test('checkout sent empty: every problem is announced', async ({ page }) => {
    await guestWithBag(page)
    await page.goto('/checkout')
    const pay = main(page).getByRole('button', { name: /^(Pay ₹|Place order)/ }).last()
    await interactive(pay)
    await pay.click()
    await expect(main(page).getByLabel('Mobile number')).toBeFocused()
    await expect(main(page).getByRole('alert').filter({ hasText: /10-digit mobile number/ }).first()).toBeVisible()
    await axe(page)
  })

  test('paying: the UPI request, a declined payment and the confirmation, with no shift as each page loads', async ({ page }) => {
    test.setTimeout(120_000)
    await page.addInitScript(() => {
      ;(window as unknown as { __cls: number }).__cls = 0
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) {
          if (!entry.hadRecentInput) (window as unknown as { __cls: number }).__cls += entry.value
        }
      }).observe({ type: 'layout-shift', buffered: true })
    })
    /** Loads the page afresh and measures the shift while it streams in. */
    const loadsWithoutShift = async (heading: string | RegExp) => {
      await page.reload()
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
      await expect(page.getByRole('heading', { name: heading })).toBeVisible()
      await page.waitForTimeout(1000)
      expect(await page.evaluate(() => (window as unknown as { __cls: number }).__cls), page.url()).toBeLessThanOrEqual(0.02)
    }

    await guestWithBag(page)
    await page.goto('/checkout')
    const m = main(page)
    const pay = m.getByRole('button', { name: /^Pay ₹/ }).last()
    await interactive(pay)
    await m.getByLabel('Mobile number').fill('99000 12345')
    await m.getByLabel('Email address').fill('meera.iyer@example.in')
    await m.getByLabel('Full name').fill('Meera Iyer')
    await m.getByLabel('PIN code').fill('400050')
    await expect(m.getByLabel('City')).toHaveValue('Mumbai')
    await m.getByLabel('Flat, house no., building').fill('Flat 12B, Sea Breeze Apartments')
    await m.getByLabel('Street, area, locality').fill('Carter Road, Bandra West')
    await m.getByLabel('UPI ID').fill('meera@okhdfcbank')
    await pay.click()

    await page.waitForURL(/\/checkout\/pay\/[0-9a-f-]{36}$/)
    const approve = 'Approve the payment in your UPI app'
    await expect(page.getByRole('heading', { name: approve })).toBeVisible()
    await axe(page)
    await loadsWithoutShift(approve)

    const panel = page.getByRole('region', { name: 'Test payment' })
    await interactive(panel.getByRole('button', { name: 'Decline payment' }))
    await panel.getByRole('button', { name: 'Decline payment' }).click()
    await expect(page.getByRole('heading', { name: 'Your payment was unsuccessful' })).toBeFocused()
    await axe(page)

    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(page.getByRole('heading', { name: approve })).toBeVisible()
    await page.getByRole('region', { name: 'Test payment' }).getByRole('button', { name: 'Approve payment' }).click()
    await page.waitForURL(/\/order\/SF-\d+$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Thank you, Meera' })).toBeVisible()
    await axe(page)
    await loadsWithoutShift('Thank you, Meera')
    // After the reload: until then the payment pages stay in the document, hidden, as the router keeps them.
    await expectUniqueIds(page)
  })

  test('track an order and the newsletter, sent empty', async ({ page }) => {
    await page.goto('/track')
    const track = main(page).getByRole('button', { name: 'Track order' })
    await interactive(track)
    await track.click()
    await expect(main(page).getByRole('alert').first()).toBeVisible()
    await axe(page)

    const footer = page.getByRole('contentinfo')
    const email = footer.getByLabel(/Email/).first()
    await email.fill('nope')
    const subscribe = footer.getByRole('button', { name: /Subscribe/ })
    await expect(subscribe).toBeEnabled()
    await subscribe.click()
    await expect(footer.getByRole('alert').first()).toBeVisible()
    await axe(page)
  })

  test('account: details, a new address and a return, with their errors', async ({ page }) => {
    await signInAsAnanya(page)
    await page.goto('/account/addresses')
    const add = main(page).getByRole('button', { name: 'Add an address' })
    await interactive(add)
    await add.click()
    await main(page).getByRole('button', { name: 'Save address' }).click()
    await expect(main(page).getByRole('alert').first()).toBeVisible()
    await axe(page)
    await expectUniqueIds(page)
  })
})

/* ───────────────────────── Touch, reflow, spacing, colour, motion ───────────────────────── */

/**
 * Every control outside running text, with the area that answers a press: probed from its centre,
 * so a link's ::after reaching beyond its line counts, as the browser counts it.
 */
async function smallTargets(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = []
    const controls = document.querySelectorAll<HTMLElement>(
      'a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=switch]',
    )
    for (const el of controls) {
      if (el.closest('dialog:not([open]), [hidden], [inert], .skip-link')) continue
      const style = getComputedStyle(el)
      if (style.display === 'none' || style.visibility === 'hidden') continue
      const box = el.getBoundingClientRect()
      if (box.width === 0 && box.height === 0) continue
      // A link inside a sentence is exempt (WCAG 2.5.8): its paragraph sets the line. A name that is a heading stands alone.
      const block = el.closest('h1, h2, h3, h4, p, li, dd, td, figcaption, label, span:not(:only-child)')
      if (style.display === 'inline' && block && block !== el && (block.textContent ?? '').trim().length > (el.textContent ?? '').trim().length + 3) continue
      el.scrollIntoView({ block: 'center', inline: 'center' })
      const r = el.getBoundingClientRect()
      const cx = r.left + r.width / 2
      const cy = r.top + r.height / 2
      const label = el.closest('label') ?? (el instanceof HTMLInputElement ? el.labels?.[0] : null)
      const answers = (x: number, y: number) => {
        const at = document.elementFromPoint(x, y)
        return !!at && (el === at || el.contains(at) || (!!label && label.contains(at)))
      }
      if (!answers(cx, cy)) continue
      let up = 0
      let down = 0
      let left = 0
      let right = 0
      // Far enough that a target measured from an off-centre point (a checkbox at the top of its row) still reaches 44 px.
      while (up < 44 && answers(cx, cy - up - 1)) up++
      while (down < 44 && answers(cx, cy + down + 1)) down++
      while (left < 60 && answers(cx - left - 1, cy)) left++
      while (right < 60 && answers(cx + right + 1, cy)) right++
      const width = Math.max(r.width, left + right + 1)
      const height = Math.max(r.height, up + down + 1)
      // 44 px is the house rule; a segmented control's buttons sit inside a 44 px control with a hairline border.
      if (height < 42 || width < 24) {
        const name = (el.getAttribute('aria-label') ?? el.innerText ?? '').trim().replace(/\s+/g, ' ').slice(0, 50)
        out.push(`${el.tagName.toLowerCase()} "${name}" ${Math.round(width)}×${Math.round(height)}`)
      }
    }
    return out
  })
}

test.describe('phones', () => {
  test.beforeEach(({ page }) => {
    test.skip(!isPhone(page), 'Touch targets and reflow are checked at phone width.')
  })

  for (const path of ['/men/oxford-shirts', '/products/the-oxford-shirt', '/journal', '/help/faqs']) {
    test(`every control on ${path} is a 44 px target`, async ({ page }) => {
      await page.goto(path)
      await settled(page)
      expect(await smallTargets(page)).toEqual([])
    })
  }

  test('every control in Shop the look is a 44 px target', async ({ page }) => {
    await page.goto('/men/denim-shirts')
    const look = main(page).getByRole('button', { name: /^Shop both, ₹/ }).first()
    await interactive(look)
    await look.click()
    await expect(page.getByRole('dialog', { name: 'Shop the look' }).getByRole('group', { name: /^Size/ })).toHaveCount(2)
    expect(await smallTargets(page)).toEqual([])
  })

  test('every control in the bag and the checkout is a 44 px target', async ({ page }) => {
    await guestWithBag(page)
    for (const path of ['/bag', '/checkout']) {
      await page.goto(path)
      await settled(page)
      expect(await smallTargets(page), path).toEqual([])
    }
  })

  test('every control in the account is a 44 px target', async ({ page }) => {
    await signInAsAnanya(page)
    for (const path of ['/account', '/account/orders/SF-0396', '/account/addresses', '/order/SF-0396']) {
      await page.goto(path)
      await settled(page)
      expect(await smallTargets(page), path).toEqual([])
    }
  })

  test('nothing scrolls sideways at 320 px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 })
    for (const path of ['/', '/men/oxford-shirts', '/products/the-oxford-shirt', '/journal/how-a-shirt-should-fit', '/help/size-guide', '/sign-in', '/checkout']) {
      await page.goto(path)
      await settled(page)
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect(overflow, path).toBeLessThanOrEqual(0)
    }
  })
})

/** WCAG 1.4.12: text spaced out by the reader's own style sheet loses nothing. */
const TEXT_SPACING = `*, *::before, *::after {
  line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important;
} p { margin-bottom: 2em !important; }`

test('spaced-out text is never cut short', async ({ page }) => {
  for (const path of ['/products/the-oxford-shirt', '/products/the-cuban-collar-shirt', '/men/oxford-shirts']) {
    await page.goto(path)
    await settled(page)
    await page.addStyleTag({ content: TEXT_SPACING })
    // On phones a collection's introduction shows its first lines, and all of it at Read more.
    if (path.startsWith('/men/') && !isDesktop(page)) await page.getByRole('main').getByRole('button', { name: 'Read more' }).click()
    const clipped = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('main *')]
        .filter((el) => !el.closest('.visually-hidden, [aria-hidden="true"], dialog:not([open])'))
        .filter((el) => [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim()))
        .filter((el) => {
          const s = getComputedStyle(el)
          const clips = s.overflowX === 'hidden' || s.overflowY === 'hidden' || s.overflowX === 'clip' || s.textOverflow === 'ellipsis'
          return clips && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
        })
        .map((el) => el.textContent?.trim().slice(0, 40)),
    )
    expect(clipped, path).toEqual([])
  }
})

/** WCAG contrast ratio of two CSS colours (rgb() as computed). */
function contrast(a: string, b: string): number {
  const lum = (c: string) => {
    const [r, g, bl] = (c.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map(Number).map((v) => {
      const s = v / 255
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!
  }
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}

test('links on dark grounds stay readable under the pointer', async ({ page }) => {
  test.skip(isPhone(page), 'Hover needs a pointer.')
  await page.goto('/')
  await settled(page)
  // The footer is the shop's dark ground now that the home page's atelier band is gone (STITCHFORD.md §8):
  // a link in its columns and one in its contact row.
  const footer = page.getByRole('contentinfo')
  const links = [footer.getByRole('link').first(), footer.getByRole('link', { name: 'Chat with us', exact: true })]
  for (const link of links) {
    await link.scrollIntoViewIfNeeded()
    await link.hover()
    // Read the colours once the hover's transitions have finished (a filled link changes ground and words together).
    await link.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((animation) => animation.finished)))
    const [colour, ground] = await link.evaluate((el) => {
      let bg: Element | null = el
      while (bg && getComputedStyle(bg).backgroundColor === 'rgba(0, 0, 0, 0)') bg = bg.parentElement
      return [getComputedStyle(el).color, bg ? getComputedStyle(bg).backgroundColor : 'rgb(255, 255, 255)']
    })
    expect(contrast(colour, ground), await link.innerText()).toBeGreaterThanOrEqual(4.5)
  }
})

test('with reduced motion, drawers appear without sliding and the thread is already drawn', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  const button = isDesktop(page) ? page.getByRole('button', { name: 'Account' }) : page.getByRole('button', { name: 'Menu', exact: true })
  await interactive(button)
  await button.click()
  const dialog = page.locator('dialog[open]')
  await expect(dialog).toBeVisible()
  const longest = await dialog.evaluate((el) => {
    const seconds = (v: string) => Math.max(...v.split(',').map((t) => parseFloat(t) * (t.trim().endsWith('ms') ? 0.001 : 1)))
    return Math.max(
      ...[el, ...el.querySelectorAll('*')].map((node) => {
        const s = getComputedStyle(node)
        return s.animationName === 'none' ? 0 : seconds(s.animationDuration) + seconds(s.animationDelay)
      }),
    )
  })
  expect(longest).toBeLessThan(0.01)
})

/* ───────────────────────── Performance ───────────────────────── */

const SHOP_PAGES = [
  '/',
  '/men/oxford-shirts',
  '/men/denim-shirts',
  '/men/sale',
  '/search?q=linen',
  // Nothing found, and an empty wishlist: the pieces suggested instead are the largest photographs in view.
  '/search?q=zzzz',
  '/wishlist',
  '/products/the-oxford-shirt',
  '/fabrics',
  '/fabrics/oxford-cotton',
  '/journal',
  '/journal/how-a-shirt-should-fit',
  '/about',
]

test.describe('performance', () => {
  test('the web fonts and streamed parts do not shift the page', async ({ page }) => {
    await page.addInitScript(() => {
      ;(window as unknown as { __cls: number }).__cls = 0
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) {
          if (!entry.hadRecentInput) (window as unknown as { __cls: number }).__cls += entry.value
        }
      }).observe({ type: 'layout-shift', buffered: true })
    })
    for (const path of [...SHOP_PAGES, '/checkout', '/sign-in']) {
      await page.goto(path)
      await settled(page)
      await page.waitForTimeout(1000)
      const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls)
      expect(cls, path).toBeLessThanOrEqual(0.02)
    }
  })

  test('pages that stream in behind a placeholder do not shift: the checkout, the account and the confirmation', async ({ page }) => {
    await page.addInitScript(() => {
      ;(window as unknown as { __cls: number }).__cls = 0
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) {
          if (!entry.hadRecentInput) (window as unknown as { __cls: number }).__cls += entry.value
        }
      }).observe({ type: 'layout-shift', buffered: true })
    })
    const cls = async (path: string) => {
      await settled(page)
      await page.waitForTimeout(1000)
      expect(await page.evaluate(() => (window as unknown as { __cls: number }).__cls), path).toBeLessThanOrEqual(0.02)
    }
    await guestWithBag(page)
    await page.goto('/checkout')
    await cls('/checkout')

    await signInAsAnanya(page)
    // Her own order, shipped: the confirmation page as she would find it again.
    for (const path of ['/account', '/account/orders/SF-0396', '/account/details', '/account/addresses', '/order/SF-0396']) {
      await page.goto(path)
      await cls(path)
    }
  })

  test('a page fetches the italics only when it has an italic word, and finds them for both typefaces', async ({ page }) => {
    const italics = () => page.evaluate(async () => {
      await document.fonts.ready
      return [...document.fonts].filter((face) => face.style === 'italic' && face.status !== 'unloaded').map((face) => face.family.replaceAll('"', ''))
    })
    await page.goto('/sign-in')
    await settled(page)
    expect(await italics()).toEqual([])
    // The names of the two faces lead to real italics, not to letters the browser slants by itself.
    const styles = await page.evaluate(async () => {
      const faceOf = (selector: string) => getComputedStyle(document.querySelector(selector)!).fontFamily.split(',')[0]
      return Promise.all(['h1', 'body'].map(async (selector) => (await document.fonts.load(`italic 16px ${faceOf(selector)}`, 'Oxford')).map((face) => face.style)))
    })
    expect(styles).toEqual([['italic'], ['italic']])
    // "in Oxford cotton", under the name of the shirt.
    await page.goto('/products/the-oxford-shirt')
    await settled(page)
    await expect.poll(italics).toEqual(['Albert Sans'])
  })

  test('the swatches of a product show its fabric from a small picture, not from the photograph as it was uploaded', async ({ page }) => {
    const sent: { address: string; bytes: number }[] = []
    page.on('response', async (response) => {
      if (/fabrics(\/|%2F)/i.test(response.url())) sent.push({ address: new URL(response.url()).pathname, bytes: (await response.body()).length })
    })
    await page.goto('/products/the-chambray-shirt')
    await settled(page)
    await expect.poll(() => sent.length).toBeGreaterThan(0)
    for (const { address, bytes } of sent) {
      expect(address).toBe('/_next/image')
      expect(bytes).toBeLessThan(60_000)
    }
  })

  test('the largest photograph above the fold is fetched at once', async ({ page }) => {
    await page.addInitScript(() => {
      new PerformanceObserver((list) => {
        const entries = list.getEntries() as (PerformanceEntry & { element: Element | null })[]
        ;(window as unknown as { __lcp: Element | null }).__lcp = entries.at(-1)?.element ?? null
      }).observe({ type: 'largest-contentful-paint', buffered: true })
    })
    for (const path of SHOP_PAGES) {
      await page.goto(path)
      await settled(page)
      await page.waitForTimeout(800)
      const lcp = await page.evaluate(() => {
        const el = (window as unknown as { __lcp: Element | null }).__lcp
        if (!(el instanceof HTMLImageElement)) return null
        // The area of a photograph inside the window, as the browser measures the largest paint.
        const shown = (img: Element) => {
          const r = img.getBoundingClientRect()
          return Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0))
        }
        // Two photographs of one size side by side (the product gallery's first row on desktop): the
        // browser names whichever is painted first, so a lazy one may win the tie on a busy machine.
        // That is fine while a photograph fetched at once is as large.
        const tied = [...document.images].some((img) => img !== el && img.loading !== 'lazy' && shown(img) >= shown(el) - 1)
        return { lazy: el.loading === 'lazy' && !tied, alt: el.alt }
      })
      if (lcp) expect(lcp.lazy, `${path}: ${lcp.alt}`).toBe(false)
    }
  })

  // On the project's own screen, and on a tablet too (768–1079 px has layouts of its own).
  for (const tablet of [false, true]) {
    test(`photographs are fetched at about the width they are shown, and no narrower${tablet ? ', on a tablet' : ''}`, async ({ browser }, testInfo) => {
      test.setTimeout(240_000)
      test.skip(tablet && testInfo.project.name !== 'desktop', 'A size of its own: once is enough')
      // next.config.ts: imageSizes and deviceSizes, the widths the image optimiser serves.
      const WIDTHS = [48, 64, 96, 128, 256, 384, 390, 640, 828, 1080, 1280, 1440, 1920, 2560]
      const { viewport, deviceScaleFactor, isMobile, hasTouch, userAgent, baseURL, locale } = testInfo.project.use
      const screen = tablet ? { viewport: { width: 1024, height: 768 }, deviceScaleFactor: 2, isMobile: false, hasTouch: false, userAgent } : { viewport, deviceScaleFactor, isMobile, hasTouch, userAgent }
      const pages = [...SHOP_PAGES, '/products/the-cuban-collar-shirt', '/products/the-everyday-oxford-01', '/journal/caring-for-cotton-and-linen']
      for (const path of pages) {
        // A browser that has not seen the photographs: one already fetched wider for another page is
        // reused, rightly, and would hide what this page asks for.
        const context = await browser.newContext({ ...screen, baseURL, locale })
        const page = await context.newPage()
        await page.goto(path)
        await settled(page)
        // Down the whole page, so the photographs that load as they near the screen are fetched too.
        await page.evaluate(async () => {
          for (let y = 0; y < document.body.scrollHeight; y += 600) {
            window.scrollTo(0, y)
            await new Promise((resolve) => setTimeout(resolve, 50))
          }
          window.scrollTo(0, 0)
        })
        await page.waitForTimeout(1000)
        const images = await page.evaluate(() =>
          [...document.querySelectorAll('img')]
            .filter((img) => img.complete && /[?&]w=\d+/.test(img.currentSrc) && img.getBoundingClientRect().width > 0)
            .map((img) => {
              const box = img.getBoundingClientRect()
              const width = Number(img.getAttribute('width'))
              const natural = width / Number(img.getAttribute('height')) || 1
              // A photograph that fills a frame of another shape is drawn wider than the frame.
              const cover = getComputedStyle(img).objectFit === 'cover' ? Math.max(1, natural / (box.width / box.height)) : 1
              return {
                file: img.currentSrc,
                alt: (img.alt || img.className).slice(0, 40),
                fetched: Number(/[?&]w=(\d+)/.exec(img.currentSrc)![1]),
                needed: box.width * devicePixelRatio * cover,
                source: width,
              }
            }),
        )
        await context.close()
        for (const image of images) {
          const label = `${screen.viewport?.width} px, ${path}: ${image.alt} needs ${Math.round(image.needed)} px`
          const fits = WIDTHS.findIndex((w) => w >= image.needed)
          const allowed = WIDTHS[Math.min(fits === -1 ? WIDTHS.length - 1 : fits + 1, WIDTHS.length - 1)]!
          // A small picture may be drawn from the file the page has fetched for a large one, as the gallery's first thumbnail is once the photograph has come.
          const largest = Math.max(...images.filter(({ file }) => file === image.file).map(({ needed }) => needed))
          if (largest === image.needed) expect(image.fetched, label).toBeLessThanOrEqual(allowed)
          // Too narrow a file is drawn enlarged and looks soft (the original's width is the most there is).
          expect(image.fetched, label).toBeGreaterThanOrEqual(Math.min(image.needed, image.source) * 0.9)
        }
      }
    })
  }

  test('the sign-in drawer is fetched when it is wanted, not with every page', async ({ page }) => {
    test.skip(!isDesktop(page), 'The header shows Account from 1080 px.')
    const scripts: string[] = []
    page.on('response', (response) => {
      if (response.request().resourceType() === 'script') scripts.push(response.url())
    })
    await page.goto('/')
    await settled(page)
    const loaded = async () => {
      const bodies = await Promise.all(scripts.map((url) => page.request.get(url).then((r) => r.text())))
      return bodies.some((body) => body.includes('Use your email address instead'))
    }
    expect(await loaded()).toBe(false)
    const account = page.getByRole('button', { name: 'Account' })
    await interactive(account)
    await account.click()
    await expect(page.getByRole('dialog', { name: 'Sign in or create an account' })).toBeVisible()
    await expect(page.getByRole('dialog').getByLabel('Mobile number')).toBeFocused()
    expect(await loaded()).toBe(true)
  })

  test('prefetches of a page shell are not reused stale by the browser', async ({ request }) => {
    // The router's segment prefetch of the header's links. Next.js answers it with a CDN lifetime
    // ("s-maxage=60, stale-while-revalidate=3540"); browsers then reuse an old copy and revalidate
    // it in a background request that stays open for 20-30 seconds after every reload.
    const response = await request.get('/men/linen-shirts', {
      headers: { RSC: '1', 'Next-Router-Prefetch': '1', 'Next-Router-Segment-Prefetch': '/_tree' },
    })
    expect(response.headers()['content-type']).toContain('text/x-component')
    expect(response.headers()['cache-control']).toBe('private, no-cache')
  })

  test('after a reload, every prefetch finishes within seconds', async ({ page }) => {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Network.enable')
    let phase: 'first' | 'reload' = 'first'
    const open = new Map<string, string>()
    cdp.on('Network.requestWillBeSent', (event) => {
      if (phase === 'reload' && event.request.url.includes('_rsc=')) open.set(event.requestId, new URL(event.request.url).pathname)
    })
    const done = (event: { requestId: string }) => open.delete(event.requestId)
    cdp.on('Network.loadingFinished', done)
    cdp.on('Network.loadingFailed', done)
    await page.goto('/')
    await settled(page)
    await page.waitForTimeout(3000)
    phase = 'reload'
    await page.reload()
    await settled(page)
    await page.waitForTimeout(6000)
    expect([...open.values()]).toEqual([])
  })
})
