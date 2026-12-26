import { expect, test as playwright, type Locator, type Page } from '@playwright/test'
import { db } from './db'

/*
 * What every spec imports in place of @playwright/test: the same tools, and visits that wait for the
 * office's forms. A form of the office takes no typing until React has taken its page over
 * (src/ui/admin/OfficeForm), which nobody can get round: it is `inert`. Playwright does not look at `inert`
 * and types into the field all the same; React then puts the saved value back, and the test goes on with
 * words that were never taken. On a busy machine that happens now and then, in any spec. So a visit to an
 * office page, by `goto` or `reload` in any browser context, ends once its forms take typing; signing in ends with `signedIn`.
 */
export { expect, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test'

/** Waits until nothing on an office page waits for the page itself (`OfficeForm`, `WhenReady`). */
async function formsReady(page: Page) {
  if (!/^\/admin(\/|$)/.test(new URL(page.url()).pathname)) return
  await page.waitForFunction(() => !document.querySelector('[inert]'))
}

/** After Sign in has been pressed in the office: waits until its next page, a document of its own (`openOffice`, src/app/actions/admin/auth.ts), takes typing. */
export async function signedIn(page: Page) {
  await expect(page).not.toHaveURL(/\/admin\/sign-in/)
  await page.waitForLoadState('load')
  await formsReady(page)
}

/**
 * Ticks a box or picks a radio, or clears a box (`on` false). Its label lies over the box, so that the whole row can
 * be pressed; Playwright takes that for something in the way, and has to be told to press all the same (`force`).
 * It then no longer sees a bar fixed to the foot of the screen either, which would take the press instead: the
 * box is brought to the middle of the window first. A press that lands while the page is being drawn again, and
 * so changes nothing, is made once more.
 */
export async function tick(box: Locator, on = true) {
  await expect(async () => {
    await box.evaluate((element) => element.scrollIntoView({ block: 'center', behavior: 'instant' }))
    await box.setChecked(on, { force: true, timeout: 3_000 })
  }).toPass({ timeout: 15_000 })
}

export const test = playwright.extend<{ ordersForgotten: void }, { visitsWait: void }>({
  /**
   * Each test places its orders with the hour's limits unused (ORDERS_AN_HOUR, src/server/orders.ts): the whole
   * run comes from one network address, and most of its orders give one mobile number.
   */
  ordersForgotten: [
    // The empty pattern tells Playwright that it asks for no other fixture.
    async ({}, use) => {
      await db`delete from rate_limit_hits where bucket like 'order:%'`
      await use()
    },
    { auto: true },
  ],
  visitsWait: [
    async ({ browser }, use) => {
      // Every page is of one class, whichever context opens it: its two ways of loading a page wait from here on.
      const page = await browser.newPage()
      const pages = Object.getPrototypeOf(page) as Page
      await page.close()
      const { goto, reload } = pages
      pages.goto = async function (this: Page, url, options) {
        const response = await goto.call(this, url, options)
        // A test that asks for less than the whole page looks at it before it is ready.
        if (!options?.waitUntil || options.waitUntil === 'load' || options.waitUntil === 'networkidle') await formsReady(this)
        return response
      }
      pages.reload = async function (this: Page, options) {
        const response = await reload.call(this, options)
        await formsReady(this)
        return response
      }
      await use()
      Object.assign(pages, { goto, reload })
    },
    { scope: 'worker', auto: true },
  ],
})
