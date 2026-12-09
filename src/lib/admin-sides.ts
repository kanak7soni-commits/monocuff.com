/**
 * The words of Catalogue, Women and Men (/admin/sides; spec/SIDES.md §20): each side's row, the
 * "Turn off Men?" and "Turn on Men?" dialogs with their numbers, the notice after the change, the
 * history and the office-wide state line. Pure and unit tested (tests/unit/sides-office.test.ts):
 * the numbers come from src/server/admin/site/sides.ts. A line whose number is nought is left out;
 * singular and plural are handled. Runs of words are returned as parts so the screen can set the
 * numbers in bold without building sentences of its own.
 */

import { formatTime, formatWeekdayDate } from './dates'
import { SPECIAL_COLLECTIONS } from './listing'
import { otherSide, sideName, sidePossessive, type Side } from './sides'
import { whenPhrase } from './site/versions'
import { inSentence, pieceList } from '@/ui/ShopTheLook/words'

/** A run of words; `strong` runs are the numbers the owner reads first. */
export interface Part {
  text: string
  strong?: boolean
}

/** One line of a dialog or a row, as parts; `href` adds a link after the words. */
export interface Line {
  parts: Part[]
  link?: { label: string; href: string }
}

const plain = (text: string): Part => ({ text })
const bold = (text: string): Part => ({ text, strong: true })
const count = (n: number, singular: string, plural = `${singular}s`) => `${n.toLocaleString('en-IN')} ${n === 1 ? singular : plural}`

/** "the Reading Coat, the Moss Crew and the Merino Crew" (inside a sentence). */
function namesInSentence(names: readonly string[]): string {
  return pieceList(names.map(inSentence))
}

/** "and" between the parts given, with commas before: "4 bags, 2 wishlists and 5 Notify me requests". */
function joinParts(items: Part[][]): Part[] {
  const out: Part[] = []
  items.forEach((item, index) => {
    if (index > 0) out.push(plain(index === items.length - 1 ? ' and ' : ', '))
    out.push(...item)
  })
  return out
}

/** "Saturday 31 October, 4:40 pm" */
export function stampLine(at: Date): string {
  return `${formatWeekdayDate(at)}, ${formatTime(at)}`
}

/* ───────────────────────── The rows (§20.2) ───────────────────────── */

export interface SideFacts {
  side: Side
  open: boolean
  /** Active products of this side (not unisex). */
  products: number
  /** Categories of this side, hidden ones included (they are kept too). */
  categories: number
  /** Published journal stories written for this side only. */
  stories: number
  /** Orders placed (paid, or cash on delivery) holding this side's pieces, and how many are still on their way. */
  ordersPlaced: number
  ordersOpen: number
  /** While the side is off: what waits for it. */
  waiting: { bags: number; wishlists: number; notify: number }
  /** When it was turned off, while it is off. */
  offSince: Date | null
}

/** The unisex pieces on sale (for both sides), in order. */
export interface Unisex {
  names: string[]
}

/** "7 women’s products and 1 for women and men, in 6 categories, with the women’s home page and 1 journal story." */
export function onFacts(facts: SideFacts, unisex: Unisex): { line: string; muted: string } {
  const own = sidePossessive(facts.side)
  const products = `${facts.products.toLocaleString('en-IN')} ${own} ${facts.products === 1 ? 'product' : 'products'}`
  const both = unisex.names.length ? ` and ${unisex.names.length} for women and men` : ''
  const stories = facts.stories ? ` and ${count(facts.stories, 'journal story', 'journal stories')}` : ''
  const line = `${products}${both}, in ${count(facts.categories, 'category', 'categories')}, with the ${own} home page${stories}.`
  const muted = facts.ordersPlaced
    ? `${count(facts.ordersPlaced, 'order')} placed, ${facts.ordersOpen ? facts.ordersOpen.toLocaleString('en-IN') : 'none'} still open.`
    : 'No orders yet.'
  return { line, muted }
}

/** "Off since Saturday 31 October, 4:40 pm. Its 3 products, 6 categories, home page and 1 journal story are kept, ready to return." */
export function offFacts(facts: SideFacts): { line: string; muted: string | null } {
  const since = facts.offSince ? `Off since ${stampLine(facts.offSince)}. ` : ''
  const kept = [count(facts.products, 'product'), count(facts.categories, 'category', 'categories'), 'home page', ...(facts.stories ? [count(facts.stories, 'journal story', 'journal stories')] : [])]
  const line = `${since}Its ${kept.slice(0, -1).join(', ')} and ${kept.at(-1)} are kept, ready to return.`
  const waiting = [
    facts.waiting.bags ? count(facts.waiting.bags, 'bag') : null,
    facts.waiting.wishlists ? count(facts.waiting.wishlists, 'wishlist') : null,
    facts.waiting.notify ? count(facts.waiting.notify, 'Notify me request') : null,
  ].filter((x): x is string => Boolean(x))
  const parts: string[] = []
  if (waiting.length) parts.push(`Waiting for ${sideName(facts.side)}: ${waiting.length > 1 ? `${waiting.slice(0, -1).join(', ')} and ${waiting.at(-1)}` : waiting[0]}.`)
  if (facts.ordersOpen) parts.push(`${count(facts.ordersOpen, 'open order')} ${facts.ordersOpen === 1 ? 'carries' : 'carry'} on as usual.`)
  return { line, muted: parts.length ? parts.join(' ') : null }
}

/** Under the only side on, in place of a button. */
export function lastSideNote(side: Side): string {
  return `One side stays on. Turn ${sideName(otherSide(side))} on before turning ${sideName(side)} off.`
}

/** "The Driving Gloves are for women and men, so they stay on sale while either side is on. Journal stories written for both stay too." */
export function unisexNote(unisex: Unisex): string {
  if (!unisex.names.length) return 'Journal stories written for both sides stay on the shop while either side is on.'
  const shown = unisex.names.slice(0, 3)
  const more = unisex.names.length - shown.length
  const list = more > 0 ? `${shown.map((n, i) => (i === 0 ? n : inSentence(n))).join(', ')} and ${more} more` : pieceList(shown)
  // "The Driving Gloves are…": a name that is a plural (gloves, trousers) takes the plural too.
  const plural = unisex.names.length > 1 || /s$/i.test(unisex.names[0]!)
  const verb = plural ? 'are' : 'is'
  const pronoun = plural ? 'they stay' : 'it stays'
  return `${list} ${verb} for women and men, so ${pronoun} on sale while either side is on. Journal stories written for both stay too.`
}

/* ───────────────────────── The last change and the history ───────────────────────── */

export interface SidesChange {
  side: Side
  open: boolean
  at: Date
  by: string
  note: string | null
}

/** "Both sides have been on since the shop opened." or "Men was turned off by Priya Nair on Saturday 31 October at 4:40 pm." */
export function lastChangeLine(change: SidesChange | null): string {
  if (!change) return 'Both sides have been on since the shop opened.'
  const what = change.open ? 'turned on again' : 'turned off'
  return `${sideName(change.side)} was ${what} by ${change.by} on ${formatWeekdayDate(change.at)} at ${formatTime(change.at)}.`
}

/** A history row: "Men turned off by Priya Nair", and its note in quotation marks. */
export function historyLine(change: SidesChange): { title: string; note: string | null } {
  return { title: `${sideName(change.side)} turned ${change.open ? 'on' : 'off'} by ${change.by}`, note: change.note ? `“${change.note}”` : null }
}

/** The history's last row. */
export const HISTORY_START = { when: 'Since the shop opened', what: 'Women and Men on' } as const

/* ───────────────────────── After the change (§20.5) ───────────────────────── */

/** The success notice: "Men is off. The shop now shows Women only." / "Men is on again. The shop shows Women and Men." */
export function changedNotice(side: Side, open: boolean): string {
  return open ? `${sideName(side)} is on again. The shop shows Women and Men.` : `${sideName(side)} is off. The shop now shows ${sideName(otherSide(side))} only.`
}

/** The office-wide state: "Men is off" beside the office's name; on phones the line under the bar. */
export function officeStateLine(closed: Side): { short: string; long: string } {
  return { short: `${sideName(closed)} is off`, long: `${sideName(closed)} is off. The shop shows ${sideName(otherSide(closed))} only.` }
}

/** The refusal when the owner's form was opened before someone else's change: "Priya Nair changed this at 3:40 pm. Open the latest version to see their change." */
export function sidesConflictMessage(by: string | null, at: Date, now: Date = new Date()): string {
  return `${by ?? 'Someone'} changed this ${whenPhrase(at, now)}. Open the latest version to see their change.`
}

/** The refusal when the change could not be saved. */
export function sidesFailure(side: Side, open: boolean): string {
  return `${sideName(side)} could not be turned ${open ? 'on' : 'off'}. Nothing has changed. Please try again.`
}

/** The refusal of both sides off (the setting's own schema says the same). */
export const KEEP_ONE_SIDE = 'Keep Women or Men open: the shop needs at least one.'

/* ───────────────────────── The dialogs (§20.3, §20.4) ───────────────────────── */

/**
 * "8 collection pages (6 categories, New in and Sale)": the side's collections, said so that they
 * add up with the categories the screen counts.
 */
function collectionPages(collections: number): Part[] {
  const categories = Math.max(0, collections - SPECIAL_COLLECTIONS.length)
  const which = categories ? `${count(categories, 'category', 'categories')}, New in and Sale` : 'New in and Sale'
  return [bold(count(collections, 'collection page')), plain(` (${which})`)]
}

export interface SideImpact {
  side: Side
  /** The side's collections on the shop: its categories shown, New in and Sale. */
  collections: number
  stories: number
  /** The side's active products, in order (the dialog names up to four). */
  products: string[]
  /** The unisex pieces on sale, which stay. */
  unisex: string[]
  /** The fabrics only this side's pieces use (they leave with it). */
  fabrics: string[]
  /** What the shop will then sell: the other side's products, and its categories with items. */
  thenSells: { own: number; unisex: number; categoriesWithItems: number }
  bags: number
  wishlists: number
  /** Orders waiting for payment, and the latest moment one of them can still be paid. */
  unpaid: { count: number; until: Date | null }
  openOrders: number
  returns: number
  /** Notify me requests waiting for this side's sizes. */
  notifyWaiting: number
  /** Customers to be told, on turning on: requests for sizes in stock now, one message each. */
  notifyToSend: number
  /** When the side was turned off (for "Turn on Men?"). */
  offSince: Date | null
}

/** One entry of "Worth reading again": where, a short excerpt, and the editor that changes it. */
export interface WorthReading {
  text: string
  href: string | null
}

export interface DialogWords {
  title: string
  intro: Line
  /** An info notice at the top of "On the shop" (nothing left to sell), or null. */
  notice: string | null
  sections: { heading: string; lines: Line[] }[]
  noteHint: string
  confirmLabel: string
  pendingLabel: string
}

/** "Turn off Men?" with its numbers (§20.3). */
export function turnOffWords(impact: SideImpact, worth: readonly WorthReading[], previewHref: string): DialogWords {
  const side = impact.side
  const open = otherSide(side)
  const Side = sideName(side)
  const Open = sideName(open)
  const own = sidePossessive(side)
  const openOwn = sidePossessive(open)

  const onShop: Line[] = []
  const comeOff = joinParts([
    collectionPages(impact.collections),
    ...(impact.stories ? [[bold(count(impact.stories, 'journal story', 'journal stories'))]] : []),
  ])
  onShop.push({
    parts: [
      plain(impact.stories ? `The ${own} home page, its ` : `The ${own} home page and its `),
      ...comeOff,
      plain(` come off the shop. Their addresses show a page saying ${own} clothing is not sold at present, and search engines are told to drop them.`),
    ],
  })
  if (impact.products.length) {
    const n = impact.products.length
    const stay = impact.unisex.length ? ` ${pieceList(impact.unisex)}, for women and men, ${impact.unisex.length === 1 && !/s$/i.test(impact.unisex[0]!) ? 'stays' : 'stay'} on sale.` : ''
    if (n > 4) {
      onShop.push({ parts: [bold(count(n, 'product')), plain(` are no longer sold.${stay}`)], link: { label: 'See them in Products', href: `/admin/products?side=${side}` } })
    } else {
      onShop.push({ parts: [bold(count(n, 'product')), plain(` ${n === 1 ? 'is' : 'are'} no longer sold: ${namesInSentence(impact.products)}.${stay}`)] })
    }
  }
  if (impact.fabrics.length) {
    const n = impact.fabrics.length
    onShop.push({
      parts: [bold(count(n, 'fabric')), plain(`, ${fabricList(impact.fabrics)}, ${n === 1 ? 'leaves' : 'leave'} the fabric pages: only ${own} products use ${n === 1 ? 'it' : 'them'}.`)],
    })
  }
  onShop.push({ parts: [plain(`Links to ${own} pages in your emails, advertisements and social posts will reach that page too.`)] })
  const sells = impact.thenSells
  const total = sells.own + sells.unisex
  let notice: string | null = null
  if (total === 0) {
    notice = `No ${openOwn} product is on sale, so the shop will have nothing to sell. Its pages stay open.`
  } else {
    const what = [sells.own ? `${sells.own.toLocaleString('en-IN')} ${openOwn}` : null, sells.unisex ? (sells.unisex === 1 && impact.unisex.length === 1 ? inSentence(impact.unisex[0]!) : `${sells.unisex} for women and men`) : null].filter(Boolean)
    onShop.push({
      parts: [
        plain('The shop will then sell '),
        bold(count(total, 'product')),
        plain(`: ${what.join(' and ')}, in `),
        bold(count(sells.categoriesWithItems, 'category', 'categories')),
        plain(' with items.'),
      ],
    })
  }

  const customers: Line[] = []
  const held = joinParts([...(impact.bags ? [[bold(count(impact.bags, 'bag'))]] : []), ...(impact.wishlists ? [[bold(count(impact.wishlists, 'wishlist'))]] : [])])
  if (held.length) {
    customers.push({ parts: [...held, plain(` ${impact.bags + impact.wishlists === 1 ? 'holds' : 'hold'} these products. Customers see them as no longer available, and checkout leaves them out. Nothing is removed.`)] })
  }
  if (impact.unpaid.count) {
    const until = impact.unpaid.until ? ` until ${formatTime(impact.unpaid.until)}` : ''
    customers.push({ parts: [bold(count(impact.unpaid.count, 'order')), plain(` waiting for payment can still be paid${until}.`)] })
  }
  const placed = joinParts([...(impact.openOrders ? [[bold(count(impact.openOrders, 'open order'))]] : []), ...(impact.returns ? [[bold(count(impact.returns, 'return'))]] : [])])
  if (placed.length) {
    const one = impact.openOrders + impact.returns === 1
    customers.push({ parts: [plain('Orders already placed are not affected: '), ...placed, plain(` ${one ? 'carries' : 'carry'} on as usual, exchanges included.`)] })
  }
  if (impact.notifyWaiting) customers.push({ parts: [bold(count(impact.notifyWaiting, 'Notify me request')), plain(` ${impact.notifyWaiting === 1 ? 'waits' : 'wait'} until ${Side} is on again.`)] })

  const sections = [{ heading: 'On the shop', lines: onShop }]
  if (customers.length) sections.push({ heading: 'For customers', lines: customers })
  if (worth.length) sections.push({ heading: 'Worth reading again', lines: worth.map((w) => ({ parts: [plain(w.text)], ...(w.href ? { link: { label: 'Open it', href: w.href } } : {}) })) })

  return {
    title: `Turn off ${Side}?`,
    intro: {
      parts: [plain(`The shop will show ${Open} only, laid out as a shop for ${open}: no Women and Men switch, and no ${own} menus, pages or products. Nothing is deleted, and you can turn ${Side} on again at any time.`)],
      link: { label: `Preview the shop with ${Side} off`, href: previewHref },
    },
    notice,
    sections,
    noteHint: 'For example, why, and until when.',
    confirmLabel: `Turn off ${Side}`,
    pendingLabel: `Turning off ${Side}`,
  }
}

/** "Turn on Men?" with its numbers (§20.4). */
export function turnOnWords(impact: SideImpact, previewHref: string): DialogWords {
  const side = impact.side
  const Side = sideName(side)
  const own = sidePossessive(side)
  const since = impact.offSince ? ` on ${formatWeekdayDate(impact.offSince)} at ${formatTime(impact.offSince)}` : ''
  const lines: Line[] = []
  const back = joinParts([
    collectionPages(impact.collections),
    ...(impact.stories ? [[bold(count(impact.stories, 'journal story', 'journal stories'))]] : []),
  ])
  lines.push({ parts: [plain(impact.stories ? `The ${own} home page, its ` : `The ${own} home page and its `), ...back, plain(' return to the shop, its menus and the sitemap.')] })
  if (impact.products.length) lines.push({ parts: [bold(count(impact.products.length, 'product')), plain(' go back on sale, with the prices and stock they have now.')] })
  const held = joinParts([...(impact.bags ? [[bold(count(impact.bags, 'bag'))]] : []), ...(impact.wishlists ? [[bold(count(impact.wishlists, 'wishlist'))]] : [])])
  if (held.length) lines.push({ parts: [...held, plain(' show these products as available again.')] })
  if (impact.notifyToSend) {
    const one = impact.notifyToSend === 1
    lines.push({
      parts: [bold(count(impact.notifyToSend, 'customer')), plain(` asked to hear when a size is back, and it is in stock now. ${one ? 'They are' : 'Each is'} sent one message, as promised.`)],
    })
  }
  return {
    title: `Turn on ${Side}?`,
    intro: {
      parts: [plain(`The shop will show Women and Men again, with the switch in the header, as it was before ${Side} was turned off${since}.`)],
      link: { label: `Preview the shop with ${Side} on again`, href: previewHref },
    },
    notice: null,
    sections: [{ heading: 'On the shop', lines }],
    noteHint: 'For example, why.',
    confirmLabel: `Turn on ${Side}`,
    pendingLabel: `Turning on ${Side}`,
  }
}

/** "Loden and Lambswool" (fabric names keep their capital at the start of the list). */
function fabricList(names: readonly string[]): string {
  if (names.length < 2) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

/* ───────────────────────── The preview (§20.8) ───────────────────────── */

/**
 * Where the dialog's "Preview the shop with Men off" opens: the home page the shop would show, with
 * the proposed sides (`/admin/preview/sides/women?off=men`, `/admin/preview/sides/men?on=men`).
 */
export function previewHref(side: Side, open: boolean): string {
  return `/admin/preview/sides/${open ? side : otherSide(side)}?${open ? 'on' : 'off'}=${side}`
}

/** The staff preview's bar: "Preview for staff. The shop as it will look with Men off. Customers still see Women and Men." */
export function previewBand(side: Side, open: boolean): { lead: string; rest: string } {
  const Side = sideName(side)
  return open
    ? { lead: 'Preview for staff.', rest: `The shop as it will look with ${Side} on again. Customers still see ${sideName(otherSide(side))} only.` }
    : { lead: 'Preview for staff.', rest: `The shop as it will look with ${Side} off. Customers still see Women and Men.` }
}

/* ───────────────────────── Marks elsewhere in the office (§20.7) ───────────────────────── */

/** Under a product's status while its side is off: "Not on sale while Men is off". */
export function notOnSaleLine(closed: Side): string {
  return `Not on sale while ${sideName(closed)} is off`
}

/** The product editor's banner while its side is off. */
export function productBanner(closed: Side): string {
  const S = sideName(closed)
  return `${S} is off, so this product is not on sale. Changes are saved and show when ${S} is on again.`
}

/** In place of "View on the shop" while the side is off. */
export function notOnShopLine(closed: Side): string {
  return `Not on the shop while ${sideName(closed)} is off`
}

/** A closed side's category, fabric, chart, home page or collection, in the office. */
export function closedEntryLine(closed: Side): string {
  return `Not on the shop while ${sideName(closed)} is off. You can still edit and preview it.`
}

/** A document of the closed side (home page, collection words, menus, stories) in its list. */
export const OFF_FOR_CUSTOMERS = 'Off: customers do not see this'

/** A staff preview of a closed side's page. */
export function closedPreviewLine(closed: Side): string {
  return `${sideName(closed)} is off. Customers do not see this page.`
}

/** A fabric hidden with the side: "Hidden: all its products are men’s, and Men is off." */
export function hiddenFabricLine(closed: Side): string {
  return `Hidden: all its products are ${sidePossessive(closed)}, and ${sideName(closed)} is off.`
}

/** Notify me counts of a closed side's sizes: "waiting for Men". */
export function waitingForLine(closed: Side): string {
  return `waiting for ${sideName(closed)}`
}

/** Above a closed side's categories: "Men is off. Customers do not see these categories." and the link's words. */
export function categoriesOffLine(closed: Side): { text: string; link: string } {
  return { text: `${sideName(closed)} is off. Customers do not see these categories.`, link: 'Women and Men' }
}

/** Publishing a draft of a closed side's product. */
export function publishWhileOffLine(closed: Side): string {
  return `It goes on sale when ${sideName(closed)} is turned on.`
}
