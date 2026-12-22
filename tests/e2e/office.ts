import { expect, type Browser, type Locator, type Page } from '@playwright/test'
import { tick } from './base'
import postgres from 'postgres'

/*
 * What the specs of the office's settings share: signing in as a member of staff, saving a settings
 * screen, putting it back to its starting version through the office (so the shop's cache follows),
 * and a shopper's first steps.
 */

export const db = postgres(process.env.TEST_DATABASE_URL ?? 'postgres://tenter:tenter@127.0.0.1:5432/tenter_test', { max: 1 })

const PASSWORD = 'stitchford-office-2026'
const EMAIL = { owner: 'priya@stitchford.com', manager: 'arjun@stitchford.com', assistant: 'neha@stitchford.com' } as const

export const main = (page: Page) => page.getByRole('main')

/** Opens an office screen, signing in on the way when the browser is not signed in. */
export async function openOffice(page: Page, path: string, who: keyof typeof EMAIL = 'owner') {
  await page.goto(path)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  // A switch pressed before the screen is interactive does nothing.
  await page.waitForLoadState('networkidle')
  if (!/\/admin\/sign-in/.test(page.url())) return
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
  await page.getByLabel('Email address').fill(EMAIL[who])
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).not.toHaveURL(/\/admin\/sign-in/)
  await page.waitForLoadState('networkidle')
}

export function toast(page: Page, text: string | RegExp) {
  return page.getByRole('region', { name: 'Notifications' }).getByText(text)
}

/** Saves the settings screen open in `page`, and waits until the saved version has come back. */
export async function save(page: Page, label: string) {
  const unsaved = page.getByText(/^Unsaved changes\./)
  await expect(unsaved).toBeVisible()
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(unsaved).toHaveCount(0)
  await expect(toast(page, `${label} saved.`).last()).toBeVisible()
}

/** Puts every settings screen named back to its starting version, where it has changed. */
export async function putBack(browser: Browser, screens: Readonly<Record<string, string>>) {
  const context = await browser.newContext()
  const page = await context.newPage()
  for (const [key, path] of Object.entries(screens)) {
    const [row] = await db<{ same: boolean }[]>`
      select d.published = r.snapshot as same from site_documents d
      join content_revisions r on r.kind = 'document' and r.ref = d.key and r.version = 1
      where d.key = ${key}`
    if (!row || row.same) continue
    await openOffice(page, path)
    // The history lists the latest ten versions first.
    const starting = page.getByRole('listitem').filter({ hasText: 'Starting content' })
    const showAll = page.getByRole('button', { name: /^Show all \d+ versions$/ })
    await expect(starting.or(showAll).first()).toBeVisible()
    if (!(await starting.count())) await showAll.click()
    await starting.getByRole('button', { name: 'Restore' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Restore version 1' }).click()
    await expect(toast(page, /version 1 restored/)).toBeVisible()
  }
  await context.close()
}

/** Points a link (its group in an editor) at something of the shop, chosen by name from the list; "No link" takes it away. */
export async function linkTo(page: Page, link: Locator, name: string) {
  await link.getByRole('button', { name: /^Link to/ }).click()
  const list = page.getByRole('dialog', { name: 'Link to' })
  if (name !== 'No link') await list.getByLabel('Find a page, collection, product, fabric or story').fill(name)
  await list.getByRole('button', { name: new RegExp(`^${name}`) }).first().click()
  await expect(list).toBeHidden()
}

/** The address field of a link that opens another address than one of the list's, empty and ready to type in. */
export async function anotherAddress(page: Page, link: Locator): Promise<Locator> {
  await link.getByRole('button', { name: /^Link to/ }).click()
  await page.getByRole('dialog', { name: 'Link to' }).getByRole('button', { name: /^Another address/ }).click()
  const address = link.getByLabel('Link address', { exact: true })
  await expect(address).toBeFocused()
  return address
}

/** Opens a product page, chooses a size (once the page is interactive) and adds it to the bag. */
export async function addToBag(page: Page, slug: string, size: string): Promise<Locator> {
  await page.goto(`/products/${slug}`)
  const sizes = page.getByRole('group', { name: /^Size(: \S+)?$/ })
  await expect(async () => {
    await sizes.getByRole('button', { name: new RegExp(`^${size}( |$)`) }).click()
    await expect(page.getByRole('group', { name: `Size: ${size}` })).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 30_000 })
  await main(page).getByRole('button', { name: 'Add to bag', exact: true }).first().click()
  const drawer = page.getByRole('dialog', { name: 'Added to your bag' })
  await expect(drawer).toBeVisible()
  return drawer
}

export async function openCheckout(page: Page) {
  await page.goto('/checkout')
  await expect(page.getByRole('heading', { level: 1, name: 'Checkout' })).toBeVisible()
}

export const SHOPPER = { name: 'Meera Iyer', mobile: '99000 12345', email: 'meera.iyer@example.in' }

/** Fills in the contact details and the delivery address of the checkout open in `page`. */
export async function fillCheckout(page: Page, pin: string, place: RegExp) {
  const m = main(page)
  await m.getByLabel('Mobile number').fill(SHOPPER.mobile)
  await m.getByLabel('Email address').fill(SHOPPER.email)
  await m.getByLabel('Full name').fill(SHOPPER.name)
  await m.getByLabel('PIN code').fill(pin)
  await expect(m.locator('#co-pin-place')).toHaveText(place)
  await m.getByLabel('Flat, house no., building').fill('22 Lake Road')
  await m.getByLabel('Street, area, locality').fill('Market Road')
}

/** Places the order open at checkout in cash, and gives its number. */
export async function placeInCash(page: Page): Promise<string> {
  await tick(main(page).getByRole('radio', { name: 'Cash on delivery' }))
  await page.getByRole('button', { name: 'Place order' }).click()
  await page.waitForURL(/\/order\/SF-\d+$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Thank you, Meera' })).toBeVisible()
  return page.url().split('/').pop()!
}
