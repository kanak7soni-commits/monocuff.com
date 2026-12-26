import { expect, test, type BrowserContext, type Page } from './base'
import { interactive } from './helpers'
import { addToBag, main, openOffice, SHOPPER } from './office'

/*
 * A weak connection loses one of a page's files on its way, as when a phone goes from Wi-Fi to mobile data. Nothing asks
 * for it again by itself, and the page would look whole and do nothing. src/ui/LostFiles asks, and says so while it waits.
 */

const PRODUCT = '/products/the-oxford-shirt'
const WAITING = 'This page has not finished loading. Please check your internet connection.'
const notice = (page: Page) => page.getByRole('alert').filter({ hasText: WAITING })

/** The names of a page's scripts, in their order, and of its first stylesheet. */
async function filesOf(page: Page, path: string): Promise<{ scripts: string[]; stylesheet: string }> {
  const html = await (await page.request.get(path)).text()
  const names = (tag: RegExp) => [...html.matchAll(tag)].map(([, name]) => name!)
  return {
    scripts: names(/<script src="\/_next\/static\/chunks\/([^"]+\.js)" async/g),
    stylesheet: names(/<link rel="stylesheet" href="\/_next\/static\/chunks\/([^"]+\.css)"/g)[0]!,
  }
}

/** The file does not arrive the first `times` times it is asked for. Returns how often it has been. */
async function lose(on: Page | BrowserContext, file: string, times: number): Promise<() => number> {
  let asked = 0
  await on.route(`**/_next/static/chunks/${file}`, (route) => (++asked <= times ? route.abort('connectionreset') : route.continue()))
  return () => asked
}

test('whichever script is lost on the way, it is asked for again, and the shirt goes into the bag', async ({ page, context }) => {
  test.slow()
  const { scripts } = await filesOf(page, PRODUCT)
  const loader = scripts.find((name) => name.startsWith('turbopack-'))!
  expect(loader).toBeTruthy()
  for (const lost of new Set([scripts[0]!, loader, scripts[Math.floor(scripts.length / 2)]!, scripts.at(-1)!])) {
    const tab = await context.newPage()
    const asked = await lose(tab, lost, 1)
    await addToBag(tab, 'the-oxford-shirt', 'M')
    expect(asked(), lost).toBe(2)
    // Once is no reason to trouble anyone.
    await expect(notice(tab)).toHaveCount(0)
    await tab.close()
  }
})

test('without a connection the page says so, keeps what is typed and sent, and goes on by itself', async ({ page, context }) => {
  let send = () => {}
  const held = new Promise<void>((resolve) => (send = resolve))
  await page.route(/\/_next\/static\/.*\.js/, async (route) => {
    await held
    await route.continue().catch(() => {})
  })
  await page.goto('/track', { waitUntil: 'commit' })
  const m = main(page)
  await m.getByLabel('Order number', { exact: true }).fill('SF-0396')
  await m.getByLabel('Mobile number').fill('98200 41873')
  await context.setOffline(true)
  send()
  await expect(notice(page)).toBeVisible()
  await expect(notice(page).getByRole('button', { name: 'Reload page' })).toBeVisible()
  const track = m.getByRole('button', { name: 'Track order' })
  await track.click()
  await expect(track).toHaveAttribute('data-sent', '')

  await context.setOffline(false)
  await expect(m.getByRole('list', { name: 'Items in order SF-0396' })).toBeVisible()
  await expect(notice(page)).toHaveCount(0)
})

test('a script lost several times is asked for until it comes, and checkout keeps what was typed', async ({ page, context }) => {
  await addToBag(page, 'the-oxford-shirt', 'M')
  const { scripts } = await filesOf(page, '/checkout')
  const tab = await context.newPage()
  const asked = await lose(tab, scripts[1]!, 3)
  await tab.goto('/checkout', { waitUntil: 'commit' })
  const name = main(tab).getByLabel('Full name')
  await name.fill(SHOPPER.name)
  await expect(notice(tab)).toBeVisible()
  await expect(notice(tab)).toHaveCount(0, { timeout: 20_000 })
  await interactive(name)
  expect(asked()).toBe(4)
  await expect(name).toHaveValue(SHOPPER.name)
  await name.press('End')
  await name.pressSequentially(' R')
  await expect(name).toHaveValue(`${SHOPPER.name} R`)
})

test('a stylesheet lost on the way is asked for again', async ({ page }) => {
  const { stylesheet } = await filesOf(page, PRODUCT)
  const asked = await lose(page, stylesheet, 1)
  await page.goto(PRODUCT)
  const rules = (link: HTMLLinkElement) => {
    try {
      return link.sheet?.cssRules.length ?? 0
    } catch {
      // The sheet of a file that has not come keeps its rules to itself.
      return 0
    }
  }
  await expect.poll(() => page.locator(`link[rel="stylesheet"][href$="${stylesheet}"]`).evaluate(rules)).toBeGreaterThan(0)
  expect(asked()).toBe(2)
})

test('a script that is gone for good, or never answers, leaves a way to load the page again', async ({ page, context }) => {
  test.slow()
  const { scripts } = await filesOf(page, PRODUCT)
  const file = `**/_next/static/chunks/${scripts[0]}`
  await page.route(file, (route) => route.fulfill({ status: 404, body: 'Not found' }))
  await page.goto(PRODUCT)
  await expect(notice(page)).toBeVisible()
  await page.unroute(file)
  await Promise.all([page.waitForEvent('load'), notice(page).getByRole('button', { name: 'Reload page' }).click()])
  await interactive(main(page).getByRole('button', { name: 'Add to bag', exact: true }).first())
  await expect(notice(page)).toHaveCount(0)

  const silent = await context.newPage()
  let answer = () => {}
  const answered = new Promise<void>((resolve) => (answer = resolve))
  await silent.route(file, async (route) => {
    await answered
    await route.continue().catch(() => {})
  })
  await silent.goto(PRODUCT, { waitUntil: 'commit' })
  await expect(main(silent).getByRole('heading', { level: 1 })).toBeVisible()
  await expect(notice(silent)).toBeVisible({ timeout: 30_000 })
  answer()
  await expect(notice(silent)).toHaveCount(0)
  await silent.close()
})

test('a browser that keeps the list of what it has loaded to itself, against fingerprinting, is told nothing that is not so', async ({ page }) => {
  await page.addInitScript(() => {
    for (const name of ['getEntries', 'getEntriesByName', 'getEntriesByType'] as const) Performance.prototype[name] = () => []
  })
  const asked: string[] = []
  page.on('request', (request) => {
    if (/\/_next\/static\/.*\.(js|css)/.test(request.url())) asked.push(request.url())
  })
  await addToBag(page, 'the-oxford-shirt', 'M')
  // The page looks once more 20 seconds after it was opened.
  await page.waitForTimeout(22_000)
  await expect(notice(page)).toHaveCount(0)
  // The files of the pages the bag leads to may come at any time; none is asked for again.
  expect(asked.length).toBeGreaterThan(0)
  expect(asked.filter((file, at) => asked.indexOf(file) !== at)).toEqual([])
})

test('a page broken off on the way says so, and is whole once it is loaded again', async ({ page }) => {
  for (const path of [PRODUCT, '/checkout']) {
    let whole = false
    await page.route((url) => url.pathname === path, async (route) => {
      if (whole || route.request().resourceType() !== 'document') return route.continue()
      const answer = await route.fetch()
      const body = await answer.body()
      await route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: body.subarray(0, Math.floor(body.length * 0.3)) })
    })
    await page.goto(path)
    await expect(notice(page), path).toBeVisible()
    whole = true
    await Promise.all([page.waitForEvent('load'), notice(page).getByRole('button', { name: 'Reload page' }).click()])
    await expect(main(page).getByRole('heading', { level: 1 }).first()).toBeVisible()
    await page.waitForLoadState('networkidle')
    // Three seconds after a whole page there is nothing to say.
    await page.waitForTimeout(3500)
    await expect(notice(page), path).toHaveCount(0)
    await page.unrouteAll({ behavior: 'ignoreErrors' })
  }
})

test('the office asks again too: its forms are ready once the script is there', async ({ page, context }) => {
  await openOffice(page, '/admin/products/the-linen-shirt/stock')
  const { scripts } = await filesOf(page, '/admin/products/the-linen-shirt/stock')
  const tab = await context.newPage()
  const asked = await lose(tab, scripts[2]!, 1)
  await tab.goto('/admin/products/the-linen-shirt/stock')
  await interactive(tab.getByRole('button', { name: 'Save stock' }))
  expect(asked()).toBe(2)
})

test.describe('with scripts switched off', () => {
  test.use({ javaScriptEnabled: false })

  test('every page of the shop says what shopping needs', async ({ page }) => {
    for (const path of ['/men/oxford-shirts', '/search?q=linen', PRODUCT]) {
      await page.goto(path)
      // Words inside <noscript> are left out of Playwright's own search for text.
      await expect
        .poll(() => page.locator('body').evaluate((body: HTMLElement) => body.innerText.replace(/\s+/g, ' ')))
        .toMatch(/To shop online, please enable JavaScript in your browser and reload this page, or call customer care on \+91 [\d ]+\./)
    }
  })
})
