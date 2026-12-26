import { expect, type Browser, type Locator, type Page } from '@playwright/test'
import { signedIn } from './base'
import { db } from './db'

/** "24 October", a day of 2026 in the loaded orders, as the pages write a day of the past: with its year once that is not this one. */
export function dayIn2026(day: string): string {
  return new Date().toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', year: 'numeric' }) === '2026' ? day : `${day} 2026`
}

/** The latest one-time code sent to a mobile number (E.164) or an email address (read from the message outbox). */
export async function latestCode(recipient: string): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const rows = await db<{ body: string }[]>`select body from outbox where recipient = ${recipient} and template = 'sign-in-code' order by created_at desc limit 1`
    const code = rows[0]?.body.match(/\d{6}/)?.[0]
    if (code) return code
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error(`No sign-in code for ${recipient}`)
}

/**
 * Forgets how many sign-in codes have been asked for: from each browser and network address, and to
 * each number and email address (src/server/auth.ts). Every test browser shares this machine's address,
 * so a full run asks for more codes in an hour than a household could; each test starts from a clean count.
 */
export async function forgetSignInCodeLimits() {
  await db`delete from rate_limit_hits where bucket like 'sign-in-code:%'`
}

/**
 * Forgets the Notify me requests still waiting for a contact, so the next request is a new one and
 * is confirmed by a message (a repeated request is answered in place but not confirmed again). Both
 * projects ask with the same address in one database, and a restock between them can leave one
 * request answered and another waiting.
 */
export async function forgetNotifyRequests(contact: string) {
  await db`delete from notify_requests where contact = ${contact} and notified_at is null`
}

/** The newest message of one kind sent to a mobile number (E.164) or an email address. */
export async function latestMessage(recipient: string, template: string): Promise<{ subject: string | null; body: string }> {
  for (let i = 0; i < 20; i++) {
    const rows = await db<{ subject: string | null; body: string }[]>`select subject, body from outbox where recipient = ${recipient} and template = ${template} order by created_at desc limit 1`
    if (rows[0]) return rows[0]
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error(`No ${template} message for ${recipient}`)
}

/** Sets the stock of a size: what the tests before this one have sold or added does not matter then. */
export async function setStock(productSlug: string, colour: string, size: string, stock: number) {
  await db`update variants v set stock = ${stock} from products p, product_colours c
    where p.id = v.product_id and c.id = v.colour_id and p.slug = ${productSlug} and c.name = ${colour} and v.size = ${size}`
}

/** The stock of a size, in the colour named or the product's first colour. */
export async function stockOf(productSlug: string, size: string, colour?: string): Promise<number> {
  const rows = colour
    ? await db<{ stock: number }[]>`select v.stock from variants v join products p on p.id = v.product_id join product_colours c on c.id = v.colour_id where p.slug = ${productSlug} and v.size = ${size} and c.name = ${colour} limit 1`
    : await db<{ stock: number }[]>`select v.stock from variants v join products p on p.id = v.product_id where p.slug = ${productSlug} and v.size = ${size} order by v.colour_id limit 1`
  return rows[0]?.stock ?? 0
}

const MONTHS = 'January|February|March|April|May|June|July|August|September|October|November|December'

/**
 * The links, buttons and fields of a part that scrolls by itself whose focus frame is not whole: such a part cuts off
 * whatever reaches past its edge.
 */
export async function cutFrames(part: Locator): Promise<string[]> {
  return part.evaluate((scrolls) => {
    if (getComputedStyle(scrolls).overflowY !== 'auto') return ['this part does not scroll by itself']
    // A control that is switched off never has the focus.
    return [...scrolls.querySelectorAll<HTMLElement>('a, button:enabled, input:enabled, select:enabled, textarea:enabled')]
      // A field that is hidden behind its label shows its frame there.
      .filter((control) => control.checkVisibility() && control.getBoundingClientRect().width > 4 && getComputedStyle(control).opacity !== '0')
      .flatMap((control) => {
        control.focus({ focusVisible: true } as FocusOptions)
        const { outlineOffset, outlineWidth, outlineStyle } = getComputedStyle(control)
        const [frame, box, edge] = [parseFloat(outlineOffset) + parseFloat(outlineWidth), control.getBoundingClientRect(), scrolls.getBoundingClientRect()]
        const whole = outlineStyle !== 'none' && box.left - frame >= edge.left - 0.5 && box.right + frame <= edge.right + 0.5 && box.top - frame >= edge.top - 0.5 && box.bottom + frame <= edge.bottom + 0.5
        return whole ? [] : [control.textContent || control.getAttribute('aria-label') || control.outerHTML.slice(0, 80)]
      })
  })
}

/** The house copy rules (design/DESIGN.md §12–13) that can be read off a rendered page. */
const TEMPLATE = 'template variable'
const COPY_RULES: [RegExp, string][] = [
  [/\$\s?\d|\bRs\.?\s?\d|\bINR\s?\d/, 'amount not written as ₹'],
  [/₹\s\d/, 'space after ₹'],
  [/·/, 'middot string'],
  [/\w!(\s|$)/, 'exclamation mark'],
  [/\b(lorem|placeholder|TODO|undefined|NaN|null)\b|\[object /i, 'placeholder or leaked value'],
  [/\[[A-Z ]{3,}\]|\{\{|\}\}/, TEMPLATE],
  [/\b(click|tap) here\b|\bselected\b|\btoggle\b/i, 'interface word'],
  [/\b(basket|cart)\b/i, 'glossary: Bag'],
  [/\blog ?(in|out)\b/i, 'glossary: Sign in'],
  [/\b(shipping|ships)\b/i, 'glossary: Delivery'],
  [/\b\d{1,2}(am|pm)\b/i, 'time without a space ("10 am")'],
  [new RegExp(`\\b(${MONTHS}) \\d{1,2}\\b(?!,? \\d{4})`), 'date in the American order'],
  [/\b(color|favorite|center|gray|catalog|canceled|organize|customize)\b/i, 'American spelling'],
  [/\b(Add|Remove|of|to|and|with|for|about|from|in|on) The [A-Z][a-z]/, 'product name mid-sentence ("the Oxford Shirt")'],
  [/\b1 (items|colours|results|tries|seconds|minutes|days|addresses)\b|\b(0|[2-9]|\d{2,}) (item|colour|result|try|second|minute|day)\b(?![-’']| pairs)/, 'plural that does not match its number'],
  [/\btext message\b/i, 'glossary: SMS'],
  [/\bsmall leather goods\b/i, 'promises goods the shop does not sell'],
  [/\b\d ft 0 in\b/, 'height: "6 ft (183 cm)", not "6 ft 0 in"'],
]

/**
 * What the rules refuse on a page, each with the words around it: in its text, in the names a screen reader
 * announces, or in the title and description that search results and link previews show. The office (`office`) names
 * the details the owner may write in a text, such as {{season}}.
 */
export async function refusedCopy(page: Page, { office = false } = {}): Promise<string[]> {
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
  return COPY_RULES.flatMap(([pattern, rule]) => {
    if (office && rule === TEMPLATE) return []
    const at = text.search(pattern)
    const around = text.slice(Math.max(0, at - 60), at + 80).replace(/\s+/g, ' ')
    return [...(at < 0 ? [] : [around]), ...names.filter((name) => pattern.test(name))].map((words) => `${rule}: ${words}`)
  })
}

/** No customer-facing page may show any of these. */
export async function expectProfessionalCopy(page: Page) {
  expect(await refusedCopy(page)).toEqual([])
}

/** The rails and bands of cards on the shop's pages, by the id of their heading. */
export const RAILS = ['complete-the-look', 'you-may-also-like', 'home-fabric', 'home-new', 'shop-the-story', 'fabric-others'] as const

/** Nothing scrolls sideways. */
export async function expectNoOverflow(page: Page, where: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow, `${where} scrolls sideways`).toBeLessThanOrEqual(0)
}

/**
 * The band's last row of cards reaches the band's right edge, or sits beside the band's words (a
 * designed short form): no empty column is left at the right. Cards are the list items with a
 * photograph; Read next and the heading are not cards.
 */
export async function expectNoEmptyColumn(band: Locator, where: string) {
  if (!(await band.count())) return
  const result = await band.first().evaluate((section) => {
    const box = section.getBoundingClientRect()
    const right = box.right - parseFloat(getComputedStyle(section).paddingRight)
    const cards = [...section.querySelectorAll('li')]
      .filter((li) => li.querySelector('img') && !li.closest('aside'))
      .map((li) => li.getBoundingClientRect())
      .filter((r) => r.width > 0)
    if (!cards.length) return null
    const lastTop = Math.max(...cards.map((r) => r.top))
    const lastRow = cards.filter((r) => Math.abs(r.top - lastTop) < 4)
    const rowRight = Math.max(...lastRow.map((r) => r.right))
    const rowBottom = Math.max(...lastRow.map((r) => r.bottom))
    // Words beside the last row (the one-card forms that put the card left and the words right).
    const besideWords = [...section.querySelectorAll('h2, p, a, button')].some((el) => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.left >= rowRight - 1 && r.top < rowBottom && r.bottom > lastTop
    })
    return { right, rowRight, besideWords, cards: cards.length }
  })
  if (!result) return
  if (result.besideWords) return
  expect(Math.abs(result.right - result.rowRight), `${where}: the last row of ${result.cards} ends ${Math.round(result.right - result.rowRight)} px short`).toBeLessThanOrEqual(2)
}

/**
 * Every photograph in the band is drawn no wider than the photograph it fetched (§23.3, sharpness):
 * the width the chosen `srcset` candidate was made for (`w` in the image address) covers its drawn
 * width at the device's pixel ratio, so a card the short-row rule widened does not show a blurred
 * photograph fetched for a narrower `sizes`. Each photograph is brought into view so a lazy one loads.
 */
export async function expectSharpPhotographs(band: Locator, where: string) {
  if (!(await band.count())) return
  const images = band.first().locator('img[srcset]')
  const count = await images.count()
  for (let i = 0; i < count; i++) {
    const image = images.nth(i)
    if (!(await image.isVisible())) continue
    await image.scrollIntoViewIfNeeded()
    await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0), { message: `${where}: photograph ${i + 1} loads` }).toBe(true)
    const drawn = await image.evaluate((img: HTMLImageElement) => {
      const fetched = Number(new URL(img.currentSrc, location.href).searchParams.get('w'))
      return { fetched, needed: img.getBoundingClientRect().width * devicePixelRatio, alt: img.alt.slice(0, 40) }
    })
    if (!drawn.fetched) continue
    expect(drawn.fetched, `${where}: "${drawn.alt}" drawn ${Math.round(drawn.needed)} px wide from a ${drawn.fetched} px photograph`).toBeGreaterThanOrEqual(Math.floor(drawn.needed))
  }
}

/**
 * Waits until React has hydrated a control, so a click is not lost before the page is interactive (a long page on a phone
 * hydrates late). React marks a control some time before the part of the page around it answers: as in React itself, a
 * part still being put in place (2) or hydrated (4096) is not ready.
 */
export async function interactive(control: Locator) {
  await expect
    .poll(() =>
      control.evaluate((el) => {
        type Part = { flags: number; alternate: Part | null; return: Part | null }
        const mark = Object.keys(el).find((key) => key.startsWith('__reactFiber')) as keyof typeof el | undefined
        let part = mark ? (el[mark] as unknown as Part) : null
        if (!part) return false
        if (part.alternate) return true
        for (; part; part = part.return) if (part.flags & (2 | 4096)) return false
        return true
      }),
    )
    .toBe(true)
}

/**
 * What a screen reader reads out from now on, by itself: a list that grows as the page speaks. An open dialog silences
 * the page behind it, and one that is closing takes its words with it, so what is said there is not heard.
 */
export async function listenTo(page: Page): Promise<string[]> {
  const heard: string[] = []
  await page.exposeFunction('noteHeard', (words: string) => void heard.push(words))
  const listen = () => {
    const LIVE = '[role="status"], [role="alert"], [aria-live="polite"], [aria-live="assertive"]'
    const wordsOf = (node: Node) => (node.textContent ?? '').replace(/\s+/g, ' ').trim()
    const silenced = (region: Element) => {
      const open = [...document.querySelectorAll<HTMLElement>('dialog:modal')]
      return open.length > 0 && !open.some((dialog) => dialog.contains(region) && dialog.dataset.state !== 'closing')
    }
    new MutationObserver((changes) => {
      const said = new Set<string>()
      for (const change of changes) {
        const region = (change.target instanceof Element ? change.target : change.target.parentElement)?.closest(LIVE)
        const spoken = change.type === 'characterData' ? [change.target] : [...change.addedNodes]
        if (region?.isConnected && !silenced(region) && spoken.some(wordsOf)) {
          const whole = (region.getAttribute('aria-atomic') ?? String(region.matches('[role="status"], [role="alert"]'))) === 'true'
          for (const node of whole ? [region] : spoken) if (wordsOf(node)) said.add(wordsOf(node))
        }
        // An alert is read out as it appears.
        for (const node of spoken)
          if (node instanceof Element && !region) for (const alert of [node, ...node.querySelectorAll('*')]) if (alert.matches('[role="alert"]') && !silenced(alert) && wordsOf(alert)) said.add(wordsOf(alert))
      }
      for (const words of said) (window as unknown as { noteHeard(words: string): void }).noteHeard(words)
    }).observe(document, { subtree: true, childList: true, characterData: true })
  }
  await page.addInitScript(listen)
  await page.evaluate(listen)
  return heard
}

/** The office's stand-in owner (scripts/seed.ts). */
const OWNER = { email: 'priya@stitchford.com', password: 'stitchford-office-2026' }

/** Opens an office screen in a fresh browser, signed in as the owner. */
async function asOwner(browser: Browser, path: string): Promise<Page> {
  await db`delete from rate_limit_hits where bucket like 'staff-%'`
  const page = await (await browser.newContext()).newPage()
  await page.goto(path)
  await page.getByLabel('Email address').fill(OWNER.email)
  await page.getByLabel('Password', { exact: true }).fill(OWNER.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await signedIn(page)
  return page
}

/**
 * Changes values on the office's Policies screen, by their labels, as the owner would: amounts
 * typed ("Maximum UPI payment": "2,000") and choices picked by their words ("Express delivery":
 * "Offered"). A shirt sits below the starting limits (UPI to ₹1,00,000, cash on delivery to
 * ₹3,000) and express starts switched off (STITCHFORD.md §5), so the specs that test a limit lower it
 * first, and those that test express switch it on, and put the starting version back afterwards
 * with `restorePolicies`, through the office so the shop's cache follows.
 */
export async function setPolicies(browser: Browser, amounts: Record<string, string>, choices: Record<string, string> = {}) {
  const page = await asOwner(browser, '/admin/settings/policies')
  await expect(page.getByRole('heading', { level: 1, name: 'Policies' })).toBeVisible()
  for (const [label, value] of Object.entries(amounts)) await page.getByLabel(label, { exact: true }).fill(value)
  for (const [label, value] of Object.entries(choices)) await page.getByLabel(label, { exact: true }).selectOption({ label: value })
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Notifications' }).getByText('Policies saved.')).toBeVisible()
  await page.context().close()
}

/** Restores the starting version of the Policies screen, if it has changed. */
export async function restorePolicies(browser: Browser) {
  const [row] = await db<{ same: boolean }[]>`
    select d.published = r.snapshot as same from site_documents d
    join content_revisions r on r.kind = 'document' and r.ref = d.key and r.version = 1
    where d.key = 'settings.policies'`
  if (!row || row.same) return
  const page = await asOwner(browser, '/admin/settings/policies')
  // The history lists the latest ten versions first; the starting version may be among the older ones.
  const starting = page.getByRole('listitem').filter({ hasText: 'Starting content' })
  const showAll = page.getByRole('button', { name: /^Show all \d+ versions$/ })
  await expect(starting.or(showAll).first()).toBeVisible()
  if (!(await starting.count())) await showAll.click()
  await starting.getByRole('button', { name: 'Restore' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Restore version 1' }).click()
  await expect(page.getByRole('region', { name: 'Notifications' }).getByText(/version 1 restored/)).toBeVisible()
  await page.context().close()
}

/** The sheet of the printed page that each part begins on, from 1. A PDF names the links of every sheet, so each part becomes one. */
export async function sheetsOf(page: Page, parts: Locator[]): Promise<number[]> {
  for (const [i, part] of parts.entries()) {
    await part.evaluate((element, i) => {
      const link = document.createElement('a')
      link.href = `https://example.com/part-${i}`
      link.append(...element.childNodes)
      element.append(link)
    }, i)
  }
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1')
  const objects = new Map([...pdf.matchAll(/(\d+) 0 obj\b([\s\S]*?)endobj/g)].map(([, number, body]) => [number!, body!]))
  const sheets = [...[...objects.values()].find((body) => /\/Type\s*\/Pages\b/.test(body))!.match(/\/Kids\s*\[([^\]]*)\]/)![1]!.matchAll(/(\d+) 0 R/g)].map((m) => objects.get(m[1]!)!)
  return parts.map((_, i) => {
    const link = [...objects].find(([, body]) => body.includes(`/part-${i})`))?.[0]
    return sheets.findIndex((sheet) => new RegExp(`/Annots\\s*\\[[^\\]]*\\b${link} 0 R`).test(sheet)) + 1
  })
}
