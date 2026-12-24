import { describe, expect, it } from 'vitest'
import images from '@/data/images.json'
import { CATEGORIES, PRODUCTS } from '@/server/data/catalogue'
import { SHIRT_INDIAN_SIZES } from '@/lib/sizes'
import { cmToHalfInch, conversionLine, formatInches } from '@/lib/size-chart'
import { factValues } from '@/lib/site/facts'
import { startingSettings } from '@/lib/site/starting-settings'
import { helpPagesWith } from '@/content/help'
import { store } from '@/theme/store'
import type { BuiltInImage } from '@/lib/images'
import { housePagesWith, LICENCES } from '@/content/about'
import { linkKind } from '@/lib/site/link-kind'
import { HOUSE_FACES, type HouseFaceKey } from '@/theme/faces'
import {
  contentPages,
  creditedPhotographs,
  getContentPage,
  getHousePage,
  getStory,
  journalIndex,
  journalStories,
  sizeCharts,
  storiesForSide,
} from '@/content'
import { linksIn, linkWritten, pageStrings, parseInline, plainText, readingMinutes, rowCells, storyStrings, unreadLink, withLinkWords, withOpenLinks, wordCount } from '@/content/text'
import type { Block, ContentPage, JournalStory } from '@/content/types'

/* ------------------------------------------------------------------------------------------ */
/* Helpers                                                                                     */
/* ------------------------------------------------------------------------------------------ */

const imageKeys = new Set(Object.keys(images))
const productSlugs = new Set(PRODUCTS.map((p) => p.slug))

/** Route families that exist or will exist; every internal link must land in one of them. */
const ROUTES: RegExp[] = [
  /^\/legal\/[a-z-]+$/,
  /^\/help\/[a-z-]+$/,
  /^\/about(\/[a-z-]+)?$/,
  /^\/credits$/,
  /^\/journal(\/[a-z0-9-]+)?$/,
  /^\/(women|men)(\/[a-z-]+)?$/,
  /^\/products\/[a-z0-9-]+$/,
  /^\/account(\/[a-z0-9-]+)*$/,
  /^\/track$/,
  /^\/fabrics(\/[a-z0-9-]+)?$/,
]

/** Paths served from this content model, so links to them must resolve to a real page. */
const CONTENT_ROUTE = /^\/(legal|help|about|credits)(\/|$)/

const MONTHS = 'January|February|March|April|May|June|July|August|September|October|November|December'

interface Source {
  where: string
  strings: string[]
}

function pageSource(p: ContentPage): Source {
  return { where: p.href, strings: pageStrings(p) }
}

function storySource(s: JournalStory): Source {
  return { where: s.href, strings: storyStrings(s) }
}

const sources: Source[] = [
  ...contentPages.map(pageSource),
  ...journalStories.map(storySource),
  { where: '/journal', strings: [journalIndex.title, journalIndex.description, journalIndex.intro] },
]

function allLinks(): { where: string; text: string; href: string }[] {
  const links = sources.flatMap((s) => s.strings.flatMap((t) => linksIn(t).map((l) => ({ where: s.where, ...l }))))
  const actions = contentPages.flatMap((p) => (p.actions ?? []).map((a) => ({ where: p.href, text: a.label, href: a.href })))
  return [...links, ...actions]
}

function headingIds(blocks: Block[]): string[] {
  return blocks.flatMap((b) => ((b.type === 'h2' || b.type === 'h3') && b.id ? [b.id] : []))
}

function figures(blocks: Block[]) {
  return blocks.flatMap((b) => (b.type === 'image' ? [b] : b.type === 'gallery' ? b.images : []))
}

const isIsoDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`))

/* ------------------------------------------------------------------------------------------ */
/* Inline links                                                                                */
/* ------------------------------------------------------------------------------------------ */

describe('inline links', () => {
  it('splits text into text and link runs', () => {
    expect(parseInline('Read our [returns policy](/help/returns) first.')).toEqual([
      { kind: 'text', text: 'Read our ' },
      { kind: 'link', text: 'returns policy', href: '/help/returns' },
      { kind: 'text', text: ' first.' },
    ])
    expect(parseInline('[Call us](tel:+912269000418)')).toEqual([{ kind: 'link', text: 'Call us', href: 'tel:+912269000418' }])
    expect(parseInline('No links here.')).toEqual([{ kind: 'text', text: 'No links here.' }])
  })

  it('reads **bold** and _italic_ words, in links too, and leaves other marks as typed', () => {
    expect(parseInline('Free **returns** within _15 days_.')).toEqual([
      { kind: 'text', text: 'Free ' },
      { kind: 'text', text: 'returns', bold: true },
      { kind: 'text', text: ' within ' },
      { kind: 'text', text: '15 days', italic: true },
      { kind: 'text', text: '.' },
    ])
    expect(parseInline('**_Both_**')).toEqual([{ kind: 'text', text: 'Both', bold: true, italic: true }])
    // A link inside bold words, and a bold word inside a link; the address keeps its underscores.
    expect(parseInline('**See [Diwali](/offers/a_b_c)**')).toEqual([
      { kind: 'text', text: 'See ', bold: true },
      { kind: 'link', text: 'Diwali', href: '/offers/a_b_c', runs: [{ text: 'Diwali', bold: true }] },
    ])
    expect(parseInline('[our **new** guide](/help/size-guide)')).toEqual([
      { kind: 'link', text: 'our new guide', href: '/help/size-guide', runs: [{ text: 'our ' }, { text: 'new', bold: true }, { text: ' guide' }] },
    ])
    for (const typed of ['first_last@example.com', '4 ** 5 ** 6', 'A single * and a _ alone', '**', '__', '_ spaced _']) expect(plainText(typed), typed).toBe(typed)
    expect(plainText('A **bold** [_link_](/help/returns)')).toBe('A bold link')
  })

  it('reads link text in place of the syntax', () => {
    expect(plainText('See [Delivery](/help/delivery) and [Returns](/help/returns#refunds).')).toBe('See Delivery and Returns.')
  })

  it('reads an address with round brackets in pairs, wherever links are read', () => {
    const linen = 'https://en.wikipedia.org/wiki/Linen_(disambiguation)'
    const text = `Read about [linen](${linen}), or our own ([our fabrics](/fabrics)).`
    expect(parseInline(text)).toEqual([
      { kind: 'text', text: 'Read about ' },
      { kind: 'link', text: 'linen', href: linen },
      { kind: 'text', text: ', or our own (' },
      { kind: 'link', text: 'our fabrics', href: '/fabrics' },
      { kind: 'text', text: ').' },
    ])
    expect(plainText(text)).toBe('Read about linen, or our own (our fabrics).')
    expect(linksIn(`**[Madras](https://en.wikipedia.org/wiki/Madras_(cloth)#Origin_(1600s)_and_uses)**`)).toEqual([{ text: 'Madras', href: 'https://en.wikipedia.org/wiki/Madras_(cloth)#Origin_(1600s)_and_uses' }])
    expect(withLinkWords(text, (link) => (link.href === linen ? 'the word linen' : null))).toBe(`Read about [the word linen](${linen}), or our own ([our fabrics](/fabrics)).`)
    expect(withOpenLinks('See [the offer](/offers/linen?from=(home)) today.', { linkIsOpen: () => false })).toBe('See the offer today.')
  })

  it('finds what is written like a link and is not read as one', () => {
    for (const [text, found] of [
      ['See [our size guide](our size guide) first.', '[our size guide](our size guide)'],
      ['See [our size guide]() first.', '[our size guide]()'],
      ['See [](/help/size-guide) first.', '[](/help/size-guide)'],
      ['See [our size guide [2025]](/help/size-guide) first.', '[our size guide [2025]](/help/size-guide)'],
      ['See our size guide](/help/size-guide) first.', '](/help/size-guide)'],
      ['[SALE] is on. See [our size guide](/help/size-guide\nand the rest.', '[our size guide](/help/size-guide'],
      ['Our [shirts](/men) and [Madras](https://example.com/a_(b_(c)).', '[Madras](https://example.com/a_(b_(c)'],
    ] as const)
      expect(unreadLink(text), text).toBe(found)
    for (const text of ['Our [shirts](/men), and [Madras](https://example.com/a_(b)).', 'Sizes [38] (S) to [44] (XL)', '[SALE] (until Sunday)', 'No links here.']) expect(unreadLink(text), text).toBeNull()
  })

  it('writes a link that is read back whole, whatever round brackets its address holds', () => {
    for (const [href, read] of [
      ['/help/size-guide', '/help/size-guide'],
      ['https://en.wikipedia.org/wiki/Madras_(cloth)', 'https://en.wikipedia.org/wiki/Madras_(cloth)'],
      ['https://example.com/a_(b_(c))', 'https://example.com/a_%28b_%28c%29%29'],
      ['https://example.com/a)', 'https://example.com/a%29'],
      ['https://example.com/(a', 'https://example.com/%28a'],
    ] as const)
      expect(parseInline(linkWritten('the words', href)), href).toEqual([{ kind: 'link', text: 'the words', href: read }])
  })
})

/* ------------------------------------------------------------------------------------------ */
/* Pages                                                                                       */
/* ------------------------------------------------------------------------------------------ */

describe('content pages', () => {
  it('has every page the footer links to', () => {
    const footerHrefs = store.footer.columns.flatMap((c) => c.links.map((l) => l.href))
    for (const href of footerHrefs.filter((h) => CONTENT_ROUTE.test(h))) {
      expect(getContentPage(href), href).toBeDefined()
    }
    expect(getContentPage(store.announcement.link.href)).toBeDefined()
  })

  it('has unique slugs and paths, each in a known route', () => {
    const hrefs = contentPages.map((p) => p.href)
    expect(new Set(hrefs).size).toBe(hrefs.length)
    for (const p of contentPages) {
      expect(ROUTES.some((r) => r.test(p.href)), p.href).toBe(true)
      expect(p.href.endsWith(`/${p.slug}`) || p.href === `/${p.slug}`, p.href).toBe(true)
    }
  })

  it.each(contentPages.map((p) => [p.href, p] as const))('%s has a title, a description and blocks', (_, p) => {
    expect(p.title.trim().length).toBeGreaterThan(2)
    expect(p.description.length).toBeGreaterThanOrEqual(50)
    expect(p.description.length).toBeLessThanOrEqual(160)
    expect(p.blocks.length).toBeGreaterThan(0)
    if (p.updated !== undefined) expect(isIsoDate(p.updated), p.updated).toBe(true)
    if (p.section === 'legal') expect(p.updated).toBeDefined()
    expect((p.actions ?? []).length).toBeLessThanOrEqual(2)
  })

  it.each(contentPages.map((p) => [p.href, p] as const))('%s has well-formed blocks', (_, p) => {
    const ids = headingIds(p.blocks)
    expect(new Set(ids).size, `duplicate heading ids on ${p.href}`).toBe(ids.length)
    for (const id of ids) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    for (const b of p.blocks) {
      if (b.type === 'h2') expect(b.id).toBeTruthy()
      if (b.type === 'table') {
        expect(b.caption.trim()).not.toBe('')
        for (const row of b.rows) expect(rowCells(row).length).toBe(b.head.length)
        if (b.numeric) expect(b.numeric.length).toBe(b.head.length)
      }
      if (b.type === 'list') expect(b.items.length).toBeGreaterThan(0)
      if (b.type === 'product') expect(productSlugs.has(b.slug), b.slug).toBe(true)
    }
  })

  it('answers between 8 and 13 questions on the FAQs page to start with, and two more once returns have a fee or limits', () => {
    const faqs = getContentPage('/help/faqs')!
    // A question answered in two ways, for returns collected and for those customers send, counts once.
    const later: readonly unknown[] = ['returnFee', 'returnLimits', 'customerSends']
    const count = faqs.blocks.reduce((n, b) => n + (b.type === 'faq' ? b.items.filter((item) => !later.includes(item.offered)).length : 0), 0)
    expect(count).toBeGreaterThanOrEqual(8)
    expect(count).toBeLessThanOrEqual(13)
  })

  it('answers which payment methods the shop accepts, then about UPI and cash on delivery while each is offered', () => {
    const items = (policies: Partial<typeof startingSettings.policies> = {}) => {
      const settings = { ...startingSettings, policies: { ...startingSettings.policies, ...policies } }
      const faqs = helpPagesWith(factValues(settings)).find((p) => p.slug === 'faqs')!
      return faqs.blocks.flatMap((b) => (b.type === 'faq' ? b.items : [])).filter((item) => /payment methods|UPI|cash on delivery/.test(item.question))
    }
    expect(items()).toEqual([
      { question: 'Which payment methods do you accept?', answer: 'You can pay by UPI, credit or debit card, net banking or cash on delivery.' },
      { question: 'Can I pay with UPI?', answer: 'Yes. You can pay with Google Pay, PhonePe, Paytm or any other UPI app on orders up to ₹1,00,000.', offered: 'upi' },
      { question: 'Do you offer cash on delivery?', answer: 'Yes. Cash on delivery is available on orders up to ₹3,000, for a fee of ₹49.', offered: 'cod' },
    ])
    expect(items({ codFee: 0, codMinOrder: 500_00, codExcludedPins: ['79'] })[2]!.answer).toBe('Yes. Cash on delivery is available in most PIN codes on orders from ₹500 to ₹3,000, free of charge.')
    expect(items({ codMaxOrder: 0 })[0]!.answer).toBe('You can pay by UPI, credit or debit card or net banking.')
  })

  it('has every legal page', () => {
    for (const slug of ['terms', 'privacy', 'cookies', 'accessibility', 'grievance']) {
      expect(getContentPage(`/legal/${slug}`), slug).toBeDefined()
    }
  })

  it('promises only what the shop does, and gives what the rules ask of the legal pages', () => {
    const text = (href: string) => JSON.stringify(getContentPage(href)!)
    // Orders are placed on this website only, and no card is saved for later.
    expect(getContentPage('/legal/terms')!.intro).toMatch(/ on this website\. /)
    expect(text('/legal/terms')).not.toMatch(/by phone or on WhatsApp|save a card|tokenised/)
    // Checkout has a GSTIN field: the business's name goes in the billing address.
    for (const href of ['/legal/terms', '/legal/privacy', '/help/faqs']) expect(text(href), href).not.toMatch(/business name at checkout|GSTIN and business name/)
    // A cash on delivery refund's details are asked for with the return, or by phone, and a second
    // return of an exchanged item is arranged by customer care.
    expect(text('/help/returns')).toContain('You can enter the details when you request the return, or we will call you for them.')
    expect(text('/help/returns')).not.toMatch(/return or exchange it within/)
    // The grievance page (E-Commerce Rules 2020, rule 7(1)(f), and their amendment of 2026): a
    // reference number to follow a complaint by, and a copy of the complaint as recorded.
    expect(text('/legal/grievance')).toContain('send you a copy of your complaint as we recorded it')
    expect(text('/legal/grievance')).toContain('You can check the status of your complaint by contacting the Grievance Officer by email or phone and quoting its reference number')
    // The privacy policy (DPDP Rules 2025, rule 3): any language of the Eighth Schedule, and how to complain to the Board.
    expect(text('/legal/privacy')).toContain('any other language listed in the Eighth Schedule')
    expect(text('/legal/privacy')).toContain('The Board accepts complaints online')
    // What is kept: a UPI ID or bank account for either payment back, what is said by phone, the bag and wishlist; and for how long, as the scheduled job deletes it.
    for (const kept of [
      'to receive a cash on delivery refund or the reimbursement of a courier charge.',
      'Messages: what you tell us by phone, and the messages you send us on WhatsApp or by email.',
      '["Saving your bag and wishlist","Bag and wishlist","Provided by you for this purpose"]',
      '["Returns and exchanges","3 years after the return is completed"]',
      '["Complaints and our answers","3 years after we have answered them"]',
      '["Messages with customer care","2 years"]',
      '["Security and access logs","1 year, as required by the rules made under the Act"]',
    ])
      expect(text('/legal/privacy')).toContain(kept)
  })

  it('names on the Credits page the heading font that is in use, with a link to where it comes from', () => {
    const typefaces = (houseFace: HouseFaceKey) => {
      const page = housePagesWith(factValues({ ...startingSettings, appearance: { ...startingSettings.appearance, houseFace } })).find((p) => p.href === '/credits')!
      return pageStrings(page).find((text) => text.startsWith('Headings, product names'))!
    }
    expect(plainText(typefaces('albert-sans'))).toBe(
      'Headings, product names and journal articles are set in Albert Sans by the Albert Sans Project Authors. Other text, prices and navigation are set in Schibsted Grotesk by Schibsted. Both typefaces are used under the SIL Open Font License.',
    )
    for (const { key, label, source } of HOUSE_FACES) {
      expect(typefaces(key)).toContain(`are set in [${label}](${source}) by the ${label} Project Authors.`)
      expect(linksIn(typefaces(key)).map((link) => linkKind(link.href))).toEqual(['https', 'https', 'https'])
    }
  })

  it('calls the material Fabric in every title and heading, never cloth (DESIGN.md §13)', () => {
    const headings = [...contentPages, ...journalStories].flatMap((page) => [
      page.title,
      ...page.blocks.flatMap((block) => (block.type === 'h2' || block.type === 'h3' ? [block.text] : [])),
    ])
    expect(headings).toContain('Fabric and care')
    expect(headings).toContain('Our fabrics')
    for (const heading of headings) expect(heading, heading).not.toMatch(/\bcloths?\b/i)
  })

  it('calls the cookie page Cookies, as there are no preferences to manage, in its title and in the footer', () => {
    const cookies = getContentPage('/legal/cookies')!
    expect(cookies.title).toBe('Cookies')
    expect(cookies.intro).toContain('there are no cookie preferences to manage')
    const links = store.footer.columns.flatMap((c) => c.links.map((l): { label: string; href: string } => ({ label: l.label, href: l.href })))
    expect(links.filter((l) => l.href === '/legal/cookies').map((l) => l.label)).toEqual(['Cookies'])
    expect(JSON.stringify(contentPages)).not.toMatch(/cookie settings/i)
  })
})

/* ------------------------------------------------------------------------------------------ */
/* Journal                                                                                     */
/* ------------------------------------------------------------------------------------------ */

describe('journal stories', () => {
  it('has unique slugs, newest first', () => {
    const slugs = journalStories.map((s) => s.slug)
    expect(new Set(slugs).size).toBe(slugs.length)
    const dates = journalStories.map((s) => s.date)
    expect([...dates].sort().reverse()).toEqual(dates)
  })

  it.each(journalStories.map((s) => [s.slug, s] as const))('%s is complete and consistent', (_, s) => {
    expect(s.href).toBe(`/journal/${s.slug}`)
    expect(s.title.trim()).not.toBe('')
    expect(s.standfirst.trim()).not.toBe('')
    expect(s.description.length).toBeGreaterThanOrEqual(50)
    expect(s.description.length).toBeLessThanOrEqual(160)
    expect(s.author).toBe('Meera Iyer')
    expect(isIsoDate(s.date), s.date).toBe(true)
    expect(s.blocks[0]?.type, 'the first block takes the drop cap').toBe('p')

    const words = wordCount(s.blocks)
    expect(words, 'words').toBeGreaterThanOrEqual(500)
    expect(words, 'words').toBeLessThanOrEqual(1_220)
    expect(s.readMinutes).toBe(readingMinutes(s.blocks))

    expect(s.productSlugs.length).toBeGreaterThanOrEqual(1)
    expect(s.productSlugs.length).toBeLessThanOrEqual(4)
    for (const slug of s.productSlugs) expect(productSlugs.has(slug), slug).toBe(true)
    for (const b of s.blocks) if (b.type === 'product') expect(productSlugs.has(b.slug), b.slug).toBe(true)

    expect(s.readNext).not.toBe(s.slug)
    expect(getStory(s.readNext!), s.readNext).toBeDefined()

    const ids = headingIds(s.blocks)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('shows the reading times worked out from the stories’ words', () => {
    expect(getStory('how-a-shirt-should-fit')?.readMinutes).toBe(5)
    expect(getStory('caring-for-cotton-and-linen')?.readMinutes).toBe(5)
    expect(getStory('oxford-poplin-or-linen')?.readMinutes).toBe(5)
  })

  it('holds exactly three shirt guides, one of each kind, newest first, in place of the coat and knitwear stories (STITCHFORD.md §8)', () => {
    expect(journalStories.map((s) => s.slug)).toEqual(['how-a-shirt-should-fit', 'caring-for-cotton-and-linen', 'oxford-poplin-or-linen'])
    expect(journalStories.map((s) => s.category)).toEqual(['Fit', 'Care', 'Fabric'])
    for (const old of ['making-the-reading-coat', 'wool-that-lasts', 'why-we-cut-one-layer-at-a-time', 'what-happens-at-a-fitting']) expect(getStory(old), old).toBeUndefined()
    // Written properly: 600 to 1,000 words each, under headings.
    for (const s of journalStories) {
      expect(wordCount(s.blocks), s.slug).toBeGreaterThanOrEqual(600)
      expect(wordCount(s.blocks), s.slug).toBeLessThanOrEqual(1_000)
      expect(s.blocks.filter((b) => b.type === 'h2').length, s.slug).toBeGreaterThanOrEqual(4)
    }
    // No coat, knitwear, glove or loden words are left in them.
    expect(journalStories.flatMap(storyStrings).join(' ')).not.toMatch(/\b(coats?|knitwear|knits?|gloves?|loden|lambswool|merino|tweed|moths?)\b/i)
  })

  it('links each guide to the next, offers the shirts it talks about, and opens each with an editorial photograph', () => {
    const fit = getStory('how-a-shirt-should-fit')!
    expect(fit.side).toBe('men')
    expect(fit.productSlugs).toEqual(['the-oxford-shirt', 'the-poplin-shirt', 'the-cuban-collar-shirt'])
    expect(journalStories.map((s) => [s.slug, s.readNext])).toEqual([
      ['how-a-shirt-should-fit', 'oxford-poplin-or-linen'],
      ['caring-for-cotton-and-linen', 'how-a-shirt-should-fit'],
      ['oxford-poplin-or-linen', 'caring-for-cotton-and-linen'],
    ])
    for (const s of journalStories) {
      // A photograph of shirts or shirt fabric (STITCHFORD.md §4.5), credited under it, so the byline
      // names no photographer.
      expect(s.hero.src, s.slug).toMatch(/^\/images\/editorial\//)
      expect(s.photographer, s.slug).toBeUndefined()
      // Every shirt the story names is linked: in its words, beside the text or under Shop the story.
      const words = storyStrings(s).join(' ')
      const linked = new Set([
        ...storyStrings(s).flatMap((t) => linksIn(t).flatMap((l) => (l.href.startsWith('/products/') ? [l.href.slice('/products/'.length)] : []))),
        ...s.productSlugs,
        ...s.blocks.flatMap((b) => (b.type === 'product' ? [b.slug] : [])),
      ])
      const named = PRODUCTS.filter((p) => words.includes(p.name.replace(/^The /, ''))).map((p) => p.slug)
      expect(named.length, s.slug).toBeGreaterThan(0)
      for (const slug of named) expect(linked.has(slug), `${s.slug} names ${slug} without a link`).toBe(true)
    }
  })

  it('gives each side its own stories and the shared ones', () => {
    for (const side of ['women', 'men'] as const) {
      const stories = storiesForSide(side)
      expect(stories.length).toBeGreaterThan(0)
      for (const s of stories) expect([side, 'both']).toContain(s.side)
    }
  })

  it('counts photographs in the reading time', () => {
    const words = (n: number): Block => ({ type: 'p', text: Array.from({ length: n }, () => 'word').join(' ') })
    const photo: Block = { type: 'image', src: '/images/fabrics/denim.jpg', alt: 'Denim' }
    expect(readingMinutes([words(900)], { hero: false })).toBe(5)
    // 900 words at 180 a minute is 5 minutes; the hero and five photographs add 57 seconds.
    expect(readingMinutes([words(900), photo, photo, photo, photo, photo])).toBe(6)
    expect(readingMinutes([words(50)])).toBe(2)
  })
})

/* ------------------------------------------------------------------------------------------ */
/* Links                                                                                       */
/* ------------------------------------------------------------------------------------------ */

describe('links', () => {
  const links = allLinks()

  it('finds links to check', () => {
    expect(links.length).toBeGreaterThan(40)
  })

  it.each(links.map((l) => [`${l.where} → ${l.href}`, l] as const))('%s', (_, l) => {
    expect(l.text.trim(), 'link text').not.toBe('')
    expect(l.text, 'link text describes where it goes').not.toMatch(/^(here|click here|this page|read more|more)$/i)

    if (!l.href.startsWith('/')) {
      expect(l.href).toMatch(/^(https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/\S*)?|tel:\+?\d{3,15}|mailto:[^@\s]+@[^@\s]+\.[a-z]+)$/)
      return
    }

    const [path = '', hash] = l.href.split('#')
    expect(ROUTES.some((r) => r.test(path)), `${path} is not a known route`).toBe(true)

    let blocks: Block[] | undefined
    if (CONTENT_ROUTE.test(path)) {
      const page = getContentPage(path)
      expect(page, `${path} has no content page`).toBeDefined()
      blocks = page?.blocks
    }
    const story = path.match(/^\/journal\/(.+)$/)
    if (story) {
      expect(getStory(story[1]!), path).toBeDefined()
      blocks = getStory(story[1]!)?.blocks
    }
    const product = path.match(/^\/products\/(.+)$/)
    if (product) expect(productSlugs.has(product[1]!), path).toBe(true)
    const category = path.match(/^\/(women|men)\/(.+)$/)
    if (category) {
      const navHrefs = [...store.nav.women, ...store.nav.men].map((n) => n.href as string)
      const known = navHrefs.includes(path) || CATEGORIES.some((c) => c.side === category[1] && c.slug === category[2])
      expect(known, path).toBe(true)
    }
    if (hash !== undefined) {
      expect(blocks, `${l.href}: anchors only on content pages and stories`).toBeDefined()
      expect(headingIds(blocks ?? []), `${l.href}: no heading with this id`).toContain(hash)
    }
  })
})

/* ------------------------------------------------------------------------------------------ */
/* Copy rules (design/DESIGN.md §12–13)                                                        */
/* ------------------------------------------------------------------------------------------ */

const BANNED: [RegExp, string][] = [
  [/·/, 'middot string'],
  [/!/, 'exclamation mark'],
  [/\[|\]/, 'bracket left after links are read (placeholder or broken link)'],
  [/\{\{|\}\}|\$\{/, 'template variable'],
  [/lorem|ipsum/i, 'lorem ipsum'],
  [/\b(TBD|TBC|TODO|FIXME|XXX)\b/, 'unfinished note'],
  [/\bplaceholder\b/i, 'interface word'],
  [/\b(click|tap) here\b/i, 'interface word'],
  [/\bselected\b/i, 'interface word'],
  [/\btoggle\b/i, 'interface word'],
  [/\b(shipping|shipped|ships)\b/i, 'glossary: Delivery'],
  [/\b(basket|cart)\b/i, 'glossary: Bag'],
  [/\bsave for later\b/i, 'glossary: Wishlist'],
  [/\blog ?in\b|\blog-in\b/i, 'glossary: Sign in'],
  [/\b(curated|elevated?|timeless)\b/i, 'copy to avoid'],
  // STITCHFORD.md §2.5, §8: Free is the word for anything without a charge, in prose too.
  [/\bcomplimentary\b/i, 'Free, not Complimentary'],
  // STITCHFORD.md §8: no fittings, alterations, repairs, atelier, careers, gifting or client advisor.
  [/\balterations?\b|\bfittings\b|\b(a|video) fitting\b|\brepairs\b|\bwe (alter|repair)\b|\batelier\b|\bcareers\b|\bclient (advisors?|services)\b|\bdiwali\b|\bgifting\b/i, 'offers what Stitchford does not'],
  [/\bRs\.?\s?\d|\bINR\s?\d|\$\s?\d/, 'amount not written as ₹'],
  [/₹\s\d/, 'space after ₹'],
  [/\b\d{1,2}(:\d{2})?(am|pm)\b/i, 'time without a space ("10 am")'],
  [/\b\d{1,2}[:.]\d{2}\s?(am|pm)?\b(?!\s?(cm|in|g|kg))/i, 'time written with minutes'],
  [new RegExp(`\\b(${MONTHS}) \\d{1,2}\\b`), 'date in the American order ("29 October")'],
  [/\b\d{1,2}(st|nd|rd|th) (of )?(January|February|March|April|May|June|July|August|September|October|November|December)\b/, 'ordinal date'],
  [
    /\b(color|colors|colored|favorite|center|centers|centered|gray|mold|moldy|jewelry|catalog|traveled|traveling|canceled|canceling|realize|organize|organized|apologize|personalize|customize|recognize|authorize|authorized|authorization|prioritize|fiber|fibers|meter|meters|program|programs|enroll|labeled|tire)\b/i,
    'American spelling',
  ],
  [/ {2,}/, 'double space'],
  [/\s[,.;:]/, 'space before punctuation'],
]

describe('copy rules', () => {
  const flagged = (t: string) => BANNED.some(([pattern]) => pattern.test(plainText(t)))

  it('catches the mistakes they are meant to catch', () => {
    const bad = [
      'Size · 1',
      'Order now!',
      'Call us on [PHONE]',
      'Lorem ipsum dolor',
      'Delivery TBD',
      'Free shipping on every order',
      'Add to cart',
      'Log in to continue',
      'From Rs. 500',
      'Order by 1pm',
      'Arrives October 29',
      'Arrives 29th October',
      'Pick a color',
      'Collected at 10:30 am',
      'Hello ${name}',
      'Complimentary gift wrapping on every order.',
      'Sleeve and hem alterations are free within 30 days.',
      'Book a fitting at our atelier.',
      'We repair what we make.',
      'Speak to a client advisor.',
      'Diwali gifts',
    ]
    for (const t of bad) expect(flagged(t), t).toBe(true)
    const good = [
      'Order by 1 pm IST and it arrives on Thursday 29 October.',
      'UPI is available on orders up to ₹1,00,000.',
      'Sign in to see your orders.',
      'Free returns within 30 days, with doorstep pickup.',
      'M (40) fits a chest of 38½ to 40 in (98 to 102 cm).',
      'Read our [returns policy](/help/returns).',
      'Items that have been altered cannot be returned.',
      'Both are far easier to prevent than to repair.',
      'Chat with us on WhatsApp.',
    ]
    for (const t of good) expect(flagged(t), t).toBe(false)
  })

  it.each(sources.map((s) => [s.where, s] as const))('%s follows the house rules', (_, s) => {
    for (const raw of s.strings) {
      const text = plainText(raw)
      for (const [pattern, rule] of BANNED) {
        expect(pattern.test(text), `${rule}: "${text}"`).toBe(false)
      }
    }
  })

  it('writes amounts with Indian digit grouping', () => {
    for (const s of sources) {
      for (const t of s.strings) {
        for (const amount of t.match(/₹\d(?:[\d,]*\d)?/g) ?? []) {
          expect(amount, `${s.where}: ${amount}`).toMatch(/^₹(\d{1,3}|\d{1,2}(,\d{2})*,\d{3})$/)
        }
      }
    }
  })
})

/* ------------------------------------------------------------------------------------------ */
/* Photographs and data                                                                        */
/* ------------------------------------------------------------------------------------------ */

describe('photographs', () => {
  const pageFigures = contentPages.flatMap((p) => figures(p.blocks).map((f) => ({ where: p.href, ...f })))
  const storyFigures = journalStories.flatMap((s) =>
    [s.hero, ...(s.teaser ? [s.teaser] : []), ...figures(s.blocks)].map((f) => ({ where: s.href, ...f })),
  )

  it.each([...pageFigures, ...storyFigures].map((f) => [`${f.where} ${f.src}`, f] as const))('%s', (_, f) => {
    expect(imageKeys.has(f.src), `${f.src} is not in src/data/images.json`).toBe(true)
    expect(f.alt.trim().length, 'alt text').toBeGreaterThan(10)
    expect(f.alt).not.toMatch(/^(image|photo|picture) of/i)
    expect(f.alt).not.toMatch(/\.(jpe?g|png|webp)$/i)
  })

  it('credits every photograph once, with a distinct label, its photographer, its page and its licence', () => {
    const entries = Object.entries(images as Record<string, BuiltInImage>)
    // The store's own pictures (flat-lays, swatches, drawings, the share image) are credited to it
    // and carry no source; every other picture is a photograph with its page.
    const photographs = entries.filter(([, v]) => v.credit !== 'Stitchford')
    expect(photographs.length).toBeGreaterThan(0)
    expect(creditedPhotographs.map((p) => p.src)).toEqual(photographs.map(([src]) => src))

    const labels = creditedPhotographs.map((p) => p.label)
    expect(new Set(labels).size, 'two photographs share a label').toBe(labels.length)
    for (const p of creditedPhotographs) {
      expect(p.label, p.src).not.toMatch(/^\//)
      expect(p.photographer.trim().length, p.src).toBeGreaterThan(1)
      expect(p.url, p.src).toMatch(/^https:\/\/(www\.pexels\.com\/photo\/[a-z0-9-]+-\d+|unsplash\.com\/photos\/[\w-]+)\/?$/)
      expect(Object.keys(LICENCES), p.src).toContain(p.licence)
      expect(p.licenceUrl, p.src).toBe(LICENCES[p.licence])
    }

    // The credits page lists each one, its photographer linked to the page it came from.
    const table = getHousePage('credits')!.blocks.find((b) => b.type === 'table')
    expect(table?.type === 'table' && table.rows.map((r) => (Array.isArray(r) ? r : r.cells))).toEqual(
      creditedPhotographs.map((p) => [p.label, `[${p.photographer}](${p.url})`, `[${p.licence}](${p.licenceUrl})`]),
    )
  })
})

describe('size charts', () => {
  it('agree with the Indian sizes shown in the bag and the size filter', () => {
    for (const r of sizeCharts.shirts) {
      if (SHIRT_INDIAN_SIZES[r.size] !== undefined) expect(SHIRT_INDIAN_SIZES[r.size], r.size).toBe(r.chestIn)
      expect(conversionLine('shirt', r.size)).toBe(`${r.size} (${r.chestIn}) fits a chest of ${formatInches(cmToHalfInch(r.fitsChestCm[0]))} to ${formatInches(cmToHalfInch(r.fitsChestCm[1]))} in (${r.fitsChestCm[0]} to ${r.fitsChestCm[1]} cm).`)
    }
    expect(sizeCharts.shirts.map((r) => `${r.size} (${r.chestIn})`)).toEqual(['S (38)', 'M (40)', 'L (42)', 'XL (44)', 'XXL (46)', '3XL (48)'])
  })

  it('cover every size the catalogue sells', () => {
    // Each product is sized by its own chart: shirts by the shirt chart, T-shirts by theirs (STITCHFORD.md §4.6).
    for (const [system, chart] of [
      ['shirt', sizeCharts.shirts],
      ['t-shirt', sizeCharts.tShirts],
    ] as const) {
      const sizes = [...new Set(PRODUCTS.filter((p) => p.sizeSystem === system).flatMap((p) => p.sizes))]
      expect(sizes.length, system).toBeGreaterThan(0)
      expect(chart.map((r) => r.size), system).toEqual(expect.arrayContaining(sizes))
    }
    for (const p of PRODUCTS) expect(p.sizeSystem, p.slug).toBe(p.category === 't-shirts' ? 't-shirt' : 'shirt')
  })
})
