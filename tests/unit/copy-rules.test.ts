import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { CLOTH, CONTRACTION, DELIVERY_CODE, FORMER_NAME, HYPE, OLD_SHOP, REMARKS, SHIPPED } from '../voice'

/*
 * The house copy rules (design/DESIGN.md §12–13) for every word the code itself shows or sends:
 * page and component text, aria-labels, server-action errors, SMS and email texts, the catalogue.
 * The written pages and journal (src/content) have their own, stricter test in content.test.ts; the
 * home page campaigns, collection introductions and messages there are short lines of copy, checked here.
 *
 * Customer strings are found with the TypeScript parser: JSX text, and string and template literals
 * that read as prose. Code (class names, selectors, media queries, SQL in tagged templates, paths,
 * imports, console and Error messages for developers) is left out.
 */

const ROOT = join(__dirname, '..', '..')
const SCANNED = ['src/app', 'src/ui', 'src/server', 'src/lib', 'src/theme', 'src/content/campaign.ts', 'src/content/collections.ts', 'src/content/messages.ts']
/** Pages only developers see, and the database schema. */
const SKIPPED = [/\/\(internal\)\//, /\/server\/db\//]

/** JSX attributes whose values are code, not words. */
const CODE_ATTRIBUTES = new Set([
  'className', 'href', 'id', 'name', 'type', 'variant', 'size', 'autoComplete', 'inputMode', 'rel', 'target', 'tone',
  'sizes', 'role', 'htmlFor', 'src', 'method', 'as', 'icon', 'pattern', 'enterKeyHint', 'scope', 'lang', 'loading',
  'fetchPriority', 'd', 'viewBox', 'fill', 'stroke', 'transform', 'key', 'action', 'media', 'content', 'property',
])
/** Calls whose string arguments are for developers or machines. */
const CODE_CALLS = /^(console\.\w+|Error|TypeError|RangeError|StockShortage|require|import|sql|querySelector(All)?|closest|matchMedia|setAttribute|getAttribute|getPropertyValue|startsWith|endsWith|replace|split|includes|test|match|localeCompare|Intl\.\w+|cookies\(\)\.\w+)$/

const looksLikeCode = (t: string) =>
  /[{};<>=|\\]|^\s*[.#[@/]|\(\s*(min|max)-width|prefers-|^[a-z-]+:|https?:|\b(var|calc|rgba?|url)\(|\d(px|vh|vw|rem|em|ms)\b|^[\w-]+\/[\w./-]+$|^(select|insert|update|delete|with) /i.test(t)

/** Prose: at least two words, and a capital letter or a sentence's punctuation somewhere. */
const looksLikeProse = (t: string) => /[A-Za-z]{2,}\s+[A-Za-z₹\d]/.test(t) && /[A-Z]|[.,:?] /.test(t) && !looksLikeCode(t)

interface Found {
  where: string
  text: string
}

function callName(node: ts.Node): string | null {
  let parent: ts.Node | undefined = node.parent
  while (parent && (ts.isTemplateSpan(parent) || ts.isTemplateExpression(parent) || ts.isBinaryExpression(parent) || ts.isConditionalExpression(parent) || ts.isParenthesizedExpression(parent))) parent = parent.parent
  if (parent && (ts.isCallExpression(parent) || ts.isNewExpression(parent))) return parent.expression.getText()
  return null
}

function customerStrings(file: string): Found[] {
  const source = readFileSync(file, 'utf8')
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const found: Found[] = []
  const where = (n: ts.Node) => `${relative(ROOT, file)}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`

  function visit(node: ts.Node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isTaggedTemplateExpression(node)) return
    if (ts.isJsxAttribute(node) && CODE_ATTRIBUTES.has(node.name.getText())) return
    if (ts.isJsxText(node)) {
      const text = node.getText().replace(/\s+/g, ' ').trim()
      if (/[A-Za-z]{2,}/.test(text)) found.push({ where: where(node), text })
      return
    }
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node)) {
      const name = callName(node)
      if (name && CODE_CALLS.test(name)) return
      // A template reads with each ${…} standing for a word, and a message's words with each {{detail}}.
      const written = ts.isTemplateExpression(node)
        ? [node.head.text, ...node.templateSpans.map((s) => `X${s.literal.text}`)].join('')
        : node.text
      const text = written.replace(/\{\{\w+\}\}/g, 'X')
      if (looksLikeProse(text)) found.push({ where: where(node), text })
      if (!ts.isTemplateExpression(node)) return
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return found
}

function filesIn(dir: string): string[] {
  if (/\.tsx?$/.test(dir)) return [join(ROOT, dir)]
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name)
    if (e.isDirectory()) return filesIn(path)
    return /\.tsx?$/.test(e.name) ? [join(ROOT, path)] : []
  })
}

const MONTHS = 'January|February|March|April|May|June|July|August|September|October|November|December'

/** [pattern, the rule it breaks]. Mirrors the content rules, minus those that only make sense for whole sentences. */
const RULES: [RegExp, string][] = [
  [/·/, 'middot string: write a phrase'],
  [/!(\s|$)/, 'exclamation mark'],
  [/\[[A-Z ]{3,}\]|\{\{|\}\}/, 'template variable left visible'],
  [/\b(lorem|ipsum|TODO|TBD|TBC|FIXME)\b/i, 'unfinished copy'],
  [/\bplaceholder\b|\b(click|tap) here\b|\bselected\b|\btoggle\b|\bchoose one\b(?! of)/i, 'interface word'],
  [/\b(shipping|ships)\b/i, 'glossary: Delivery, arrives'],
  [/\b(basket|cart)\b/i, 'glossary: Bag'],
  [/\bsave for later\b/i, 'glossary: Wishlist'],
  [/\blog ?(in|out)\b|\blog-in\b/i, 'glossary: Sign in'],
  [/\b(tell me when|last pieces|archive sale|cloth library|docket)\b/i, 'glossary'],
  [/\b(curated|elevated?|timeless)\b/i, 'copy to avoid'],
  // The voice's hype words and the old shop's products and places (tests/voice.ts), as the starting
  // words and the rendered pages are checked for them.
  [HYPE, 'a hype word the voice avoids'],
  [OLD_SHOP, 'the old shop’s products or places'],
  [FORMER_NAME, 'the shop’s former name'],
  // The standard (design/brand/voice.md) holds for the office's words as well as the shop's.
  [REMARKS, 'a remark a professional shop does not make'],
  [CLOTH, 'fabric, not cloth'],
  [SHIPPED, 'dispatched and delivery, not shipped and shipping'],
  [DELIVERY_CODE, 'a delivery code, not a one-time one'],
  [CONTRACTION, 'a contraction'],
  [/\bleave (\w+ ){0,3}empty\b/i, 'office: "Leave blank"'],
  [/\bfacts?\b/i, 'office: details from Settings, not facts'],
  [/\bscreen readers?\b/i, 'office: customers who cannot see the photograph'],
  [/\bRs\.?\s?\d|\bINR\s?\d|\$\s?\d/, 'amount not written as ₹'],
  [/₹\s\d/, 'space after ₹'],
  [/\b\d{1,2}(am|pm)\b/i, 'time without a space ("10 am")'],
  [new RegExp(`\\b(${MONTHS}) \\d{1,2}\\b(?!,? \\d{4})`), 'date in the American order ("29 October")'],
  [new RegExp(`\\b\\d{1,2}(st|nd|rd|th) (of )?(${MONTHS})\\b`), 'ordinal date'],
  [/\b(color|colors|colored|favorite|favorites|center|centered|gray|jewelry|catalog|traveled|traveling|canceled|canceling|realize|organize|organized|apologize|personalize|customize|recognize|authorize|authorized|authorization|fiber|fibers|meter|meters|enroll|labeled)\b/i, 'American spelling'],
  [/\b(Add|Remove|of|to|and|with|for|about|from|in|on|is|has) The [A-Z][a-z]/, 'product name mid-sentence: "the Oxford Shirt" (inSentence)'],
  [/[A-Za-z]'[a-z]/, 'straight apostrophe: use ’'],
  [/\btext message\b/i, 'glossary: SMS, as in "by SMS"'],
  [/\bsmall leather goods\b/i, 'promises goods the shop does not sell'],
  // STITCHFORD.md §2.5, §8: "Free" is the word for anything without a charge, in price cells and prose.
  [/\bcomplimentary\b/i, 'Free, not Complimentary'],
  // STITCHFORD.md §8: no fittings, alterations, repairs, atelier, careers, gifting band or client
  // advisor, and Customer care, not Client services. "Altered" stays: it is a condition of a return.
  [/\balterations?\b|\bfittings\b|\b(a|video) fitting\b|\brepairs\b|\bwe (alter|repair)\b|\batelier\b|\bcareers\b|\bclient (advisors?|services)\b|\bdiwali\b|\bgifting\b/i, 'offers what Stitchford does not'],
]

const strings = SCANNED.flatMap(filesIn)
  .filter((f) => !SKIPPED.some((s) => s.test(f)))
  .flatMap(customerStrings)

describe('copy rules in the code', () => {
  it('finds the customer strings it checks', () => {
    const texts = strings.map((s) => s.text)
    // A sample from each kind of source, so a change to the parser cannot silently check nothing.
    expect(texts).toContain('Added to your bag')
    expect(texts).toContain('Inclusive of all taxes')
    expect(texts.some((t) => t.includes('Your X order X is confirmed'))).toBe(true)
    expect(texts).toContain('A classic button-down shirt in soft Oxford cotton, with a chest pocket and a curved hem.')
    expect(strings.length).toBeGreaterThan(1500)
  })

  it('leaves code out', () => {
    const texts = strings.map((s) => s.text)
    expect(texts.some((t) => t.includes('(min-width:'))).toBe(false)
    expect(texts.some((t) => /^select /i.test(t))).toBe(false)
  })

  it('catches the mistakes the rules are for', () => {
    const bad = [
      'Size · 1',
      'Added to cart!',
      'Call us on [PHONE]',
      'Free shipping across India',
      'Log in to see your orders',
      'From Rs. 500',
      'Order by 1pm',
      'Arrives October 29',
      'Pick a color',
      'Add The Oxford Shirt to your wishlist',
      "Shop men's shirts",
      'S selected',
      'We will send you a text message when size L is back in stock.',
      'Complimentary returns across India. Prices include GST.',
      'Complimentary gift wrapping on every order.',
      'Book a fitting at our atelier, or by video from anywhere in India.',
      'Chat with a client advisor on WhatsApp',
      'Please call client services on X.',
      'Diwali gifts',
      'Leave this field empty to use the title.',
      'Orders are shipped within two days.',
      'Your order can’t be changed now.',
      'We only make shirts.',
      'Insert a fact to keep it current.',
    ]
    for (const t of bad) expect(RULES.some(([pattern]) => pattern.test(t)), t).toBe(true)
    const good = [
      'Order by Tuesday 3 November for delivery on Wednesday 4 November.',
      'Chat with us on WhatsApp',
      'Items that have been altered cannot be returned.',
      'UPI is available on orders up to ₹1,00,000.',
      'Add the Oxford Shirt to your wishlist',
      'Shop men’s shirts',
      'Dispatched with Delhivery, AWB X',
      'Only X left in X',
      'October 2026',
      'Free returns, with doorstep pickup. Prices include GST.',
      'Leave blank to use the title.',
      'Stitchford’s bestsellers, dispatched within two days.',
    ]
    for (const t of good) expect(RULES.some(([pattern]) => pattern.test(t)), t).toBe(false)
  })

  it('words for the whole range say item or product, so T-shirts and later styles are always included (voice.md)', () => {
    /** Where shirts are meant: sizes and their drawings, what one product is called, an example to search for, the starting range, and examples in the office. */
    const aboutShirts = /^src\/(lib\/(drawings|site|images|product-page|admin-)|ui\/(LayPlan|SearchDialog|admin)|app\/(\(admin\)|actions\/admin|\(shop\)\/search)|server\/(data|admin)|content|theme)/
    expect(strings.filter((s) => /\bshirts?\b/i.test(s.text) && !aboutShirts.test(s.where)).map((s) => `${s.where}: ${s.text}`)).toEqual([])
  })

  it.each(RULES.map(([pattern, rule]) => [rule, pattern] as const))('%s', (_, pattern) => {
    const broken = strings.filter((s) => pattern.test(s.text)).map((s) => `${s.where}: ${s.text}`)
    expect(broken).toEqual([])
  })
})
