import { expect, test, type Page } from '@playwright/test'
import { expectProfessionalCopy } from './helpers'
import { VOICE_RULES } from '../voice'

/*
 * The rendered pages in Stitchford's voice (design/STITCHFORD.md §2.5, §8; design/DESIGN.md §13), on a
 * production build at 1440 px (desktop project) and 390 px (phone project): the home page, a
 * collection, a product, the bag and checkout with a shirt in the bag, the help and legal pages,
 * About, the journal and a guide, the fabrics, Track an order and the 404. Nothing a customer reads
 * there (the visible words, the alt text, aria-labels and titles a screen reader announces, the
 * browser tab's title and what search results and link previews show) holds an exclamation mark,
 * says "complimentary", offers a service Stitchford does not, uses a hype word or names the old
 * shop's products and places. tests/unit/starting-words.test.ts checks the same rules (tests/voice.ts)
 * on the starting words before they reach a page; every page also passes the house copy rules of
 * expectProfessionalCopy.
 */

const PAGES = [
  '/',
  '/men/oxford-shirts',
  '/products/the-oxford-shirt',
  '/help/delivery',
  '/help/returns',
  '/help/size-guide',
  '/help/contact',
  '/help/faqs',
  '/legal/terms',
  '/legal/privacy',
  '/legal/cookies',
  '/legal/accessibility',
  '/legal/grievance',
  '/about',
  '/journal',
  '/journal/how-a-shirt-should-fit',
  '/fabrics',
  '/track',
]

/** Every word a customer reads on the page, or hears from a screen reader, or sees in a search result. */
async function customerWords(page: Page): Promise<string[]> {
  return page.evaluate(() => [
    document.body.innerText,
    ...[...document.body.querySelectorAll('[alt], [aria-label], [title]')].flatMap((el) =>
      ['alt', 'aria-label', 'title'].map((name) => el.getAttribute(name) ?? '').filter(Boolean),
    ),
    document.title,
    ...[...document.querySelectorAll('meta[name="description"], meta[property="og:title"], meta[property="og:description"], meta[property="og:image:alt"]')].map(
      (el) => el.getAttribute('content') ?? '',
    ),
  ])
}

/** The page's words break none of the voice's rules; a failure shows the rule and the words around it. */
async function expectVoice(page: Page, where: string) {
  const words = await customerWords(page)
  for (const [pattern, rule] of VOICE_RULES) {
    const broken = words.filter((w) => pattern.test(w)).map((w) => {
      const at = w.search(pattern)
      return w.slice(Math.max(0, at - 50), at + 50).replace(/\s+/g, ' ')
    })
    expect(broken, `${where}: ${rule}`).toEqual([])
  }
  await expectProfessionalCopy(page)
}

test('the shop’s main pages read in the voice', async ({ page }) => {
  test.setTimeout(180_000)
  for (const path of PAGES) {
    const response = await page.goto(path)
    expect(response?.status(), path).toBe(200)
    await expectVoice(page, path)
  }
})

test('the 404 reads in the voice', async ({ page }) => {
  const response = await page.goto('/no-such-page')
  expect(response?.status()).toBe(404)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('We can’t find that page')
  await expectVoice(page, '404')
})

test('the bag and checkout, with a shirt in the bag, read in the voice', async ({ page }) => {
  await page.goto('/products/the-linen-shirt')
  const sizes = page.getByRole('group', { name: /^Size(: \S+)?$/ })
  // A click before the page is interactive does nothing, so the size is chosen until it shows.
  await expect(async () => {
    await sizes.getByRole('button', { name: /^M( |$)/ }).click()
    await expect(page.getByRole('group', { name: 'Size: M' })).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 30_000 })
  await page.getByRole('main').getByRole('button', { name: 'Add to bag', exact: true }).first().click()
  const drawer = page.getByRole('dialog', { name: 'Added to your bag' })
  await expect(drawer).toBeVisible()
  await expectVoice(page, 'the bag drawer')

  await page.goto('/bag')
  await expect(page.getByRole('heading', { level: 1, name: 'Your bag' })).toBeVisible()
  await expectVoice(page, '/bag')

  await page.goto('/checkout')
  await expect(page.getByRole('heading', { level: 1, name: 'Checkout' })).toBeVisible()
  await expectVoice(page, '/checkout')
})
