import { expect, type Page } from '@playwright/test'
import postgres from 'postgres'

const sql = postgres(process.env.TEST_DATABASE_URL ?? 'postgres://tenter:tenter@127.0.0.1:5432/tenter_test', { max: 1 })

/** The latest one-time code sent to a mobile number (read from the message outbox). */
export async function latestCode(mobileE164: string): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const rows = await sql<{ body: string }[]>`select body from outbox where recipient = ${mobileE164} and template = 'sign-in-code' order by created_at desc limit 1`
    const code = rows[0]?.body.match(/^\d{6}/)?.[0]
    if (code) return code
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error(`No sign-in code for ${mobileE164}`)
}

export async function stockOf(productSlug: string, size: string): Promise<number> {
  const rows = await sql<{ stock: number }[]>`select v.stock from variants v join products p on p.id = v.product_id where p.slug = ${productSlug} and v.size = ${size} order by v.colour_id limit 1`
  return rows[0]?.stock ?? 0
}

/** No customer-facing page may show these. */
export async function expectProfessionalCopy(page: Page) {
  const text = await page.locator('body').innerText()
  expect(text).not.toMatch(/\$\s?\d/)
  expect(text).not.toContain(' · ')
  expect(text).not.toMatch(/\b(lorem|placeholder|TODO|undefined|NaN|null)\b/i)
  expect(text).not.toMatch(/\[[A-Z ]{3,}\]/)
}

export async function closeDb() {
  await sql.end()
}
