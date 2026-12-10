import { expect, type Locator, type Page } from '@playwright/test'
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

/**
 * Forgets how many sign-in codes have been asked for from each browser and network address
 * (src/server/rate-limit.ts). Every test browser shares this machine's address, so a full run
 * asks for more codes in an hour than a household could; each test starts from a clean count.
 * The limits for each mobile number are kept in otp_challenges and still apply.
 */
export async function forgetSignInCodeLimits() {
  await sql`delete from rate_limit_hits where bucket like 'sign-in-code:%'`
}

/** The newest message of one kind sent to a mobile number (E.164) or an email address. */
export async function latestMessage(recipient: string, template: string): Promise<{ subject: string | null; body: string }> {
  for (let i = 0; i < 20; i++) {
    const rows = await sql<{ subject: string | null; body: string }[]>`select subject, body from outbox where recipient = ${recipient} and template = ${template} order by created_at desc limit 1`
    if (rows[0]) return rows[0]
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error(`No ${template} message for ${recipient}`)
}

export async function stockOf(productSlug: string, size: string): Promise<number> {
  const rows = await sql<{ stock: number }[]>`select v.stock from variants v join products p on p.id = v.product_id where p.slug = ${productSlug} and v.size = ${size} order by v.colour_id limit 1`
  return rows[0]?.stock ?? 0
}

const MONTHS = 'January|February|March|April|May|June|July|August|September|October|November|December'

/** The house copy rules (design/DESIGN.md §12–13) that can be read off a rendered page. */
const COPY_RULES: [RegExp, string][] = [
  [/\$\s?\d|\bRs\.?\s?\d|\bINR\s?\d/, 'amount not written as ₹'],
  [/₹\s\d/, 'space after ₹'],
  [/·/, 'middot string'],
  [/\w!(\s|$)/, 'exclamation mark'],
  [/\b(lorem|placeholder|TODO|undefined|NaN|null)\b|\[object /i, 'placeholder or leaked value'],
  [/\[[A-Z ]{3,}\]|\{\{|\}\}/, 'template variable'],
  [/\b(click|tap) here\b|\bselected\b|\btoggle\b/i, 'interface word'],
  [/\b(basket|cart)\b/i, 'glossary: Bag'],
  [/\blog ?(in|out)\b/i, 'glossary: Sign in'],
  [/\b(shipping|ships)\b/i, 'glossary: Delivery'],
  [/\b\d{1,2}(am|pm)\b/i, 'time without a space ("10 am")'],
  [new RegExp(`\\b(${MONTHS}) \\d{1,2}\\b(?!,? \\d{4})`), 'date in the American order'],
  [/\b(color|favorite|center|gray|catalog|canceled|organize|customize)\b/i, 'American spelling'],
  [/\b(Add|Remove|of|to|and|with|for|about|from|in|on) The [A-Z][a-z]/, 'product name mid-sentence ("the Ink Coat")'],
  [/\b1 (items|colours|results|tries|seconds|minutes|days|addresses)\b|\b(0|[2-9]|\d{2,}) (item|colour|result|try|second|minute|day)\b(?![-’'])/, 'plural that does not match its number'],
  [/\btext message\b/i, 'glossary: SMS'],
  [/\bsmall leather goods\b/i, 'promises goods the shop does not sell'],
  [/\b\d ft 0 in\b/, 'height: "6 ft (183 cm)", not "6 ft 0 in"'],
]

/**
 * No customer-facing page may show these, in its text, in the names a screen reader announces, or
 * in the title and description that search results and link previews show.
 */
export async function expectProfessionalCopy(page: Page) {
  const text = await page.locator('body').innerText()
  const names = await page.evaluate(() => [
    ...[...document.querySelectorAll('[aria-label], img[alt], [title]:not(title)')].map(
      (el) => el.getAttribute('aria-label') ?? el.getAttribute('alt') ?? el.getAttribute('title') ?? '',
    ),
    document.title,
    ...[...document.querySelectorAll('meta[name="description"], meta[property="og:title"], meta[property="og:description"]')].map(
      (el) => el.getAttribute('content') ?? '',
    ),
  ])
  for (const [pattern, rule] of COPY_RULES) {
    expect(text, rule).not.toMatch(pattern)
    expect(names.filter((n) => pattern.test(n)), rule).toEqual([])
  }
}

export async function closeDb() {
  await sql.end()
}

/** Waits until React has hydrated a control, so a click is not lost before the page is interactive (a long page on a phone hydrates late). */
export async function interactive(control: Locator) {
  await expect.poll(() => control.evaluate((el) => Object.keys(el).some((key) => key.startsWith('__reactFiber')))).toBe(true)
}
