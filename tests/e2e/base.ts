import { test as playwright, type Page } from '@playwright/test'

/*
 * What every spec imports in place of @playwright/test: the same tools, and visits that wait for the
 * office's forms. A form of the office takes no typing until React has taken its page over
 * (src/ui/admin/OfficeForm), which nobody can get round: it is `inert`. Playwright does not look at `inert`
 * and types into the field all the same; React then puts the saved value back, and the test goes on with
 * words that were never taken. On a busy machine that happens now and then, in any spec. So a visit to an
 * office page, by `goto` or `reload` in any browser context, ends once its forms take typing.
 */
export { expect, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test'

/** Waits until nothing on an office page waits for the page itself (`OfficeForm`, `WhenReady`). */
async function formsReady(page: Page) {
  if (!/^\/admin(\/|$)/.test(new URL(page.url()).pathname)) return
  await page.waitForFunction(() => !document.querySelector('[inert]'))
}

export const test = playwright.extend<object, { visitsWait: void }>({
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
