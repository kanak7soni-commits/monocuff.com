import type { ChildProcess } from 'node:child_process'
import { formatINR } from '@/lib/money'
import { expect, test, type Page } from './base'
import { db, main, openOffice } from './office'
import { serveShop, stopShop } from './second-shop'

/*
 * A shop on a server of its own that runs as two copies, and one that is started again (src/server/expired-tags.ts). A
 * price saved in the office reaches the other copy's pages within moments, and a page kept on the disk from before the
 * change is not shown after a new start.
 */

const PORT = Number(process.env.E2E_PORT ?? 3200) + 2000
const PRODUCT = 'the-everyday-oxford-12'
/** No other shirt's price. */
const CHANGED = 1111_00
let other: ChildProcess | undefined

test.slow()
test.afterAll(async () => {
  if (other) await stopShop(other)
})

const productPage = async () => (await fetch(`http://localhost:${PORT}/products/${PRODUCT}`)).text()

async function savePrice(page: Page, price: number) {
  const form = main(page).getByRole('form', { name: 'Price' })
  await form.getByRole('textbox', { name: 'Price', exact: true }).fill(String(price / 100))
  await form.getByRole('button', { name: 'Save price' }).click()
  await expect.poll(async () => (await db<{ price: number }[]>`select price from products where slug = ${PRODUCT}`)[0]!.price).toBe(price)
}

test('a price saved in the office is shown by another copy of the shop, and by one started again', async ({ page }) => {
  test.skip(page.viewportSize()!.width < 1080, 'Nothing here depends on the size of the screen')
  const usual = (await db<{ price: number }[]>`select price from products where slug = ${PRODUCT}`)[0]!.price
  other = await serveShop(PORT)
  expect(await productPage()).toContain(formatINR(usual))
  await openOffice(page, `/admin/products/${PRODUCT}`)

  await savePrice(page, CHANGED)
  await expect.poll(productPage, { timeout: 10_000 }).toContain(formatINR(CHANGED))
  // From now on it has the page as it is, in memory and on the disk.
  expect(await productPage()).toContain(formatINR(CHANGED))

  await stopShop(other)
  await savePrice(page, usual)
  other = await serveShop(PORT)
  const shown = await productPage()
  expect(shown).toContain(formatINR(usual))
  expect(shown).not.toContain(formatINR(CHANGED))
})
