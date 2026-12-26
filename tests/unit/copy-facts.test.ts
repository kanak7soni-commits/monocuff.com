/**
 * Facts that the copy states in one place and the code decides in another must agree: what the
 * shop does not offer (fittings, alterations, repairs, an atelier, careers, gifting), the fabrics a
 * collection's introduction promises, and what the money rules make free.
 */
import { describe, expect, it } from 'vitest'
import { housePagesWith } from '@/content/about'
import { campaigns, services, servicesWith } from '@/content/campaign'
import { collectionDescription, collectionWordsWith } from '@/content/collections'
import { buildJournalStories, journalIndexWith } from '@/content/journal'
import { contentPagesWith } from '@/content'
import { pageOnShop, pageStrings, plainText, type OffShop } from '@/content/text'
import { FIXED_PAGES, JOURNAL_CATEGORIES } from '@/lib/site/content'
import { FACTS, factValues, startingFacts, tokenFacts, withFacts, wordsOnShop } from '@/lib/site/facts'
import type { SiteSettings } from '@/lib/site/settings'
import { startingSettings } from '@/lib/site/starting-settings'
import { helpPagesWith } from '@/content/help'
import { legalPagesWith } from '@/content/legal'
import * as productPage from '@/lib/product-page'
import { CATEGORIES, FABRICS, PRODUCTS } from '@/server/data/catalogue'

describe('what Stitchford does not offer (STITCHFORD.md §8)', () => {
  const f = startingFacts
  const starting = JSON.stringify([
    housePagesWith(f),
    helpPagesWith(f),
    legalPagesWith(f),
    buildJournalStories(),
    journalIndexWith(f),
    campaigns,
    servicesWith(f),
    collectionWordsWith(f),
    startingSettings,
  ])
  // The offers, not the words around them: "unaltered" and "Items that have been altered" are
  // conditions of a return, and "than to repair" is advice.
  const OFFERED = /\balterations?\b|\bfittings\b|\b(a|video) fitting\b|\brepairs\b|\bwe (alter|repair)\b|\batelier\b|\bcareers\b|\bclient (advisors?|services)\b|\bdiwali\b|\bgifting\b|\bcomplimentary\b/i

  it('is offered nowhere in the starting content: no fitting, alteration, repair, atelier, careers page, gifting band or client advisor', () => {
    const found = [...starting.matchAll(new RegExp(`[^"]{0,40}(?:${OFFERED.source})[^"]{0,40}`, 'gi'))].map((m) => m[0])
    expect(found).toEqual([])
    // The check finds what it is for.
    for (const offer of ['Book a fitting', 'Complimentary sleeve and hem alterations', 'We repair what we make', 'Visit the atelier', 'Careers', 'Chat with a client advisor', 'Diwali gifts', 'the gifting band']) {
      expect(OFFERED.test(offer), offer).toBe(true)
    }
    for (const kept of ['Items that have been altered.', 'unworn, unwashed and unaltered', 'easier to prevent than to repair', 'Returning a gift']) {
      expect(OFFERED.test(kept), kept).toBe(false)
    }
  })

  it('leaves no page, fact, setting or rule behind them', () => {
    const pages = [...housePagesWith(f), ...helpPagesWith(f), ...legalPagesWith(f)].map((page) => page.href)
    for (const href of ['/services/fittings', '/about/atelier', '/about/careers']) expect(pages).not.toContain(href)
    for (const href of ['/services/fittings', '/about/atelier', '/about/careers']) expect(FIXED_PAGES).not.toContain(href)
    expect(JOURNAL_CATEGORIES).not.toContain('Fittings')
    const names = FACTS.map((fact) => fact.name as string)
    for (const name of ['alterationDays', 'alterationTurnaround', 'fittingLength', 'careersEmail', 'atelierName', 'atelierAddress', 'atelierShortAddress', 'atelierArea', 'atelierCity']) {
      expect(names).not.toContain(name)
    }
    expect(startingSettings.policies).not.toHaveProperty('alterationDays')
    for (const key of ['alterationTurnaround', 'fittingLength', 'careersEmail']) expect(startingSettings.policies.promises).not.toHaveProperty(key)
    expect(startingSettings.contact).not.toHaveProperty('atelier')
    expect(startingSettings.menus).not.toHaveProperty('services')
    // The rule that decided which pieces came with free sleeve and hem alterations is gone with them.
    expect(productPage).not.toHaveProperty('offersSleeveAndHemAlterations')
  })

  it('names Customer care where the footer and the help pages said Client services', () => {
    expect(startingSettings.menus.footer.columns.map((column) => column.title)).toContain('Customer care')
    const contact = helpPagesWith(f).find((page) => page.slug === 'contact')!
    expect(contact.blocks).toContainEqual({ type: 'h2', text: 'Customer care', id: 'customer-care' })
  })
})

describe('collection introductions', () => {
  const MATERIALS = ['wool', 'loden', 'cotton', 'merino', 'lambswool', 'silk', 'linen', 'leather', 'poplin', 'cashmere', 'tweed', 'oxford', 'denim', 'chambray', 'seersucker', 'flannel']

  it('name only fabrics that a piece in the collection is made of', () => {
    const wrong: string[] = []
    for (const c of CATEGORIES) {
      const pieces = PRODUCTS.filter((p) => p.category === c.slug && (p.side === c.side || p.side === 'unisex'))
      // An empty collection says so ("No products available"); its line describes what is to come.
      if (!pieces.length) continue
      const made = pieces.map((p) => `${p.name} ${p.fabricLine} ${p.summary}`.toLowerCase()).join(' ')
      for (const word of MATERIALS) {
        if (new RegExp(`\\b${word}\\b`, 'i').test(c.description) && !made.includes(word)) wrong.push(`${c.side}/${c.slug}: ${word}`)
      }
    }
    expect(wrong).toEqual([])
  })

  it('in the collection words, give every shirt type its own introduction, naming only fabrics its shirts are made of, and how they fit', () => {
    const words = collectionWordsWith(startingFacts)
    const wrong: string[] = []
    for (const c of CATEGORIES) {
      const intro = words.introductions[`${c.side}/${c.slug}`]
      expect(intro, c.slug).toBeTruthy()
      const made = PRODUCTS.filter((p) => p.category === c.slug).map((p) => `${p.name} ${p.fabricLine} ${p.summary} ${p.details.composition ?? ''}`.toLowerCase()).join(' ')
      for (const word of MATERIALS) {
        if (new RegExp(`\\b${word}\\b`, 'i').test(intro!) && !made.includes(word)) wrong.push(`${c.slug}: ${word}`)
      }
      // The fit, as the shirts' own fit lines give it ("Regular fit. We recommend your usual size.").
      for (const p of PRODUCTS.filter((p) => p.category === c.slug)) {
        const fit = p.details.fit?.split('.')[0]?.toLowerCase()
        expect(fit, p.slug).toMatch(/ fit$/)
        expect(intro!.toLowerCase(), `${c.slug}: ${p.name}`).toContain(fit)
      }
    }
    expect(wrong).toEqual([])
  })

  it('promise no kinds of goods the shop does not sell: every collection is of shirts', () => {
    for (const c of CATEGORIES) {
      expect(c.description, c.slug).not.toMatch(/leather goods|bags|belts|scarves|coats?\b|knitwear|trousers|dresses/i)
      expect(c.name, c.slug).toMatch(/shirts$/)
    }
  })
})

describe('the brand package’s sample facts', () => {
  // DESIGN.md §16: facts in the brand samples and mocks wait for the owner to confirm them before any
  // reaches customer copy (a Bengaluru workshop, collar sizes, a three-shirt offer, Oxford washed
  // before cutting, single-needle seams, a model's caption, the labels Pre-washed and Easy iron). The
  // samples' first 2 pm cut-off is gone too: standard orders leave the next working day (STITCHFORD.md §5).
  const UNCONFIRMED = /Bengaluru|collar sizes?\b|2,799|\b2 pm\b|washed before cutting|single-needle|Rohan|pre-washed|easy iron/i

  it('stay out of the starting catalogue: its products, fabrics and shirt types', () => {
    // The photographs' files and descriptions are left out: they name no fact.
    for (const p of PRODUCTS) expect(JSON.stringify({ ...p, images: [] }), p.name).not.toMatch(UNCONFIRMED)
    for (const f of FABRICS) expect(JSON.stringify(f), f.name).not.toMatch(UNCONFIRMED)
    for (const c of CATEGORIES) expect(JSON.stringify(c), c.slug).not.toMatch(UNCONFIRMED)
  })

  it('stay out of the home page’s starting words: the campaign and Our services', () => {
    expect(JSON.stringify(campaigns)).not.toMatch(UNCONFIRMED)
    expect(JSON.stringify(services)).not.toMatch(UNCONFIRMED)
  })
})

describe('what the returns pages promise to pay back', () => {
  const pages = [...helpPagesWith(startingFacts), ...legalPagesWith(startingFacts)]
  const words = pages.flatMap((page) => page.blocks.map((block) => JSON.stringify(block))).join(' ')

  it('pays the courier charge for a return sent by the customer apart from the refund, which can be no more than was paid', () => {
    // The office refunds no more than an order took (src/server/admin/refunds.ts), so a courier
    // charge promised "with your refund" could not be paid once the items had been refunded.
    expect(words).not.toMatch(/courier charge[^.]*with your refund/i)
    expect(words).toMatch(/reimburse the courier charge, up to ₹[\d,]+, separately from your refund/)
  })

  it('refunds to the original payment, never to a store credit nothing could be spent on (STITCHFORD.md §5)', () => {
    // The terms once listed the store's credit as a way to pay, spent "with our client advisors or at our atelier".
    expect(words).not.toMatch(/ credit instead of a refund|credit for its value|spent on orders placed with/i)
    const terms = legalPagesWith(startingFacts).find((page) => page.slug === 'terms')!
    const ways = terms.blocks.flatMap((block) => (block.type === 'list' ? block.items.map((item) => (typeof item === 'string' ? item : item.text)) : []))
    expect(ways.some((item) => /^Cash on delivery/.test(item))).toBe(true)
    expect(ways.filter((item) => /\bcredit$/i.test(item))).toEqual([])
  })

  it('gives the delivery charge and the cash on delivery fee back for a faulty item, as the return page says', () => {
    expect(words).toMatch(/refund you in full, including any delivery charge and cash on delivery fee/)
    expect(words).toMatch(/not refunded on a return, unless (the|an) item is damaged, faulty, not as described or not what you ordered/)
  })
})

/** Nothing hidden, and returns free with no items sold on other terms, as the shop starts: the sentences about a fee are left out. */
const AT_FIRST: OffShop = { categoryShown: () => true, products: new Set(), photographs: new Set(), isOffered: (key) => key !== 'returnFee' && key !== 'returnLimits', linkIsOpen: () => true }

describe('the free-delivery rule in the starting pages', () => {
  const words = (settings: typeof startingSettings) => {
    const f = factValues(settings)
    return [...helpPagesWith(f), ...legalPagesWith(f)].map((page) => pageOnShop(page, AT_FIRST)).flatMap((page) => [page.description ?? '', page.intro ?? '', ...page.blocks.map((block) => JSON.stringify(block))]).join(' ')
  }

  it('states the threshold and the fee as the settings have them', () => {
    expect(words(startingSettings)).toMatch(/Standard delivery is free on orders of ₹999 or more, and ₹79 below that/)
  })

  it('says delivery is free on every order once the fee or the threshold is ₹0, never "₹0 or more" or "₹0 below that"', () => {
    // The pages once read "free on orders of ₹0 or more, and ₹79 on smaller orders".
    for (const change of [{ standardFee: 0 }, { freeDeliveryFrom: 0 }]) {
      const text = words({ ...startingSettings, policies: { ...startingSettings.policies, ...change } })
      expect(text).toMatch(/Standard delivery is free on every order/)
      expect(text).not.toMatch(/₹0\b/)
    }
  })
})

describe('cash on delivery in the starting pages', () => {
  const words = (settings: typeof startingSettings) => {
    const f = factValues(settings)
    return [...helpPagesWith(f), ...legalPagesWith(f)].map((page) => pageOnShop(page, AT_FIRST)).map((page) => JSON.stringify(page)).join(' ')
  }

  it('states the limit and the fee as the settings have them, and reads right when either is ₹0', () => {
    expect(words(startingSettings)).toMatch(/Cash on delivery is available on orders up to ₹3,000, for a fee of ₹49/)
    const free = words({ ...startingSettings, policies: { ...startingSettings.policies, codFee: 0 } })
    expect(free).toMatch(/Cash on delivery is available on orders up to ₹3,000, free of charge/)
    expect(free).not.toMatch(/fee of ₹0\b/)
    const off = words({ ...startingSettings, policies: { ...startingSettings.policies, codMaxOrder: 0 } })
    expect(off).not.toMatch(/up to ₹0\b/)
  })
})

describe('refunds in the starting pages while cash on delivery is the only way to pay', () => {
  const { policies } = startingSettings
  const settings: SiteSettings = { ...startingSettings, policies: { ...policies, payMethods: policies.payMethods.map((way) => ({ ...way, on: way.method === 'cod' })) } }
  const words = (pages: ReturnType<typeof helpPagesWith>) => wordsOnShop(pages, settings).flatMap(pageStrings).map(plainText).join('\n')

  it('are promised to an account of the customer’s, not to the payment method of an order paid in cash', () => {
    const help = words(helpPagesWith(tokenFacts))
    expect(help).not.toMatch(/original payment method/)
    expect(help).toContain('with doorstep pickup. Refunds are made to a UPI ID or bank account in your name.')
    expect(help).toContain('Refunds are made to a UPI ID or bank account in your name. We check returned items')
    expect(help.match(/Refunds are made to a UPI ID or bank account in your name once we receive the item, within 3 working days for UPI and within 5 to 7 working days for bank accounts\./g)).toHaveLength(2)
    // The terms hold for the orders placed before too: the rule, then what is done for cash.
    expect(words(legalPagesWith(tokenFacts))).toContain('Refunds for cash on delivery orders are made to a UPI ID or bank account in your name.')
  })
})

describe('a number from Settings in words, when it is 1 and when it is more', () => {
  const { policies, delivery } = startingSettings
  /** The settings with every number a text counts something by set to `n`. */
  const counting = (n: number, standardDays = { metro: n, sameState: n, rest: n, remote: n }): SiteSettings => ({
    ...startingSettings,
    policies: {
      ...policies,
      maxPerItem: n,
      promises: { ...policies.promises, returnCheckDays: n, damageReportHours: n, faultMonths: n, deliveryAttempts: n, accessibilityReplyDays: n, inactiveAccountYears: n },
    },
    delivery: { ...delivery, standardDays },
  })
  /** The written pages as the shop reads them: stored with facts, filled in from the settings. */
  const pages = (settings: SiteSettings) => wordsOnShop(contentPagesWith(tokenFacts), settings).flatMap(pageStrings).map(plainText).join('\n')

  it('agrees with what it counts in every written page', () => {
    const one = pages(counting(1))
    expect(one.match(/\b1 (?:[a-z]+ )?(?:days|hours|months|years|attempts)\b.{0,30}/g)).toBeNull()
    for (const words of [
      'We check returned items within 1 working day of receiving them, and will email you',
      'please contact us within 1 hour of delivery',
      'please notify us within 1 hour of delivery',
      'If a manufacturing defect appears within 1 month of delivery',
      'We will send you a full reply within 1 working day, explaining',
      'placed an order for 1 year, we delete the account',
      'Up to 1 working day',
      'standard delivery takes 1 working day to Mumbai, Delhi NCR, Bengaluru and the rest of Maharashtra, 1 to the rest of India, and up to 1 working day to the North East',
    ])
      expect(one).toContain(words)
    const two = pages(counting(2))
    expect(two.match(/\b2 (?:[a-z]+ )?(?:day|hour|month|year|attempt)\b.{0,30}/g)).toBeNull()
    expect(two).toContain('takes 2 working days to Mumbai, Delhi NCR, Bengaluru and the rest of Maharashtra, 2 to the rest of India, and up to 2 working days to the North East')
  })

  it('speaks of another delivery attempt only while there is one', () => {
    expect(pages(counting(1))).toContain('If no one is available to receive the parcel, it will be returned to us, and we will contact you to arrange another delivery or a full refund.')
    expect(pages(counting(1))).not.toMatch(/attempt/i)
    expect(pages(counting(2))).toContain(
      'If no one is available to receive the parcel, the courier will call you and attempt delivery again on the next working day. After 2 unsuccessful attempts, the parcel will be returned to us, and we will contact you to arrange another delivery or a full refund.',
    )
  })

  it('agrees with it in the owner’s own words too, where the unit follows the fact', () => {
    const [one, two] = [factValues(counting(1)), factValues(counting(2))]
    // The fact is the number alone, so words saved with the unit after it keep reading.
    expect([one.returnCheckDays, two.returnCheckDays]).toEqual(['1', '2'])
    for (const [text, at1, at2] of [
      ['Checked within {{returnCheckDays}} working days.', 'Checked within 1 working day.', 'Checked within 2 working days.'],
      ['Report it within **{{ damageReportHours }}** hours or **{{damageReportHours}} hours**', 'Report it within **1** hour or **1 hour**', 'Report it within **2** hours or **2 hours**'],
      ['{{faultMonths}}\u00a0months of cover', '1\u00a0month of cover', '2\u00a0months of cover'],
      ['We give {{damageReportHours}} hours’ notice', 'We give 1 hour’s notice', 'We give 2 hours’ notice'],
      ['After {{deliveryAttempts}} failed delivery attempts', 'After 1 failed delivery attempt', 'After 2 failed delivery attempts'],
      // What it does not count stays as written.
      ['Up to {{maxPerItem}} of these items', 'Up to 1 of these items', 'Up to 2 of these items'],
      ['{{inactiveAccountYears}} or more years', '1 or more years', '2 or more years'],
    ] as const) {
      expect(withFacts(text, one)).toBe(at1)
      expect(withFacts(text, two)).toBe(at2)
    }
  })

  it('names the days the shop works and delivers, however many there are', () => {
    const days = (weekdays: number[]) => pages({ ...startingSettings, delivery: { ...delivery, dispatchDays: weekdays, courierDays: weekdays } })
    for (const [weekdays, words] of [
      [[3], 'Wednesdays'],
      [[2, 4], 'Tuesday and Thursday'],
      [[1, 2, 3, 4, 5, 6], 'Monday to Saturday'],
    ] as const) {
      expect(days([...weekdays])).toContain(`Our working days are ${words}, except holidays.`)
      expect(days([...weekdays])).toContain(`Our delivery days are ${words}, except holidays, and the delivery date shown for your PIN code allows for this.`)
    }
  })

  it('says the unit of the delivery times once, and again where one day and several stand together', () => {
    const times = (metro: number, sameState: number, rest: number) => factValues(counting(2, { metro, sameState, rest, remote: 9 })).standardTimes
    expect(times(3, 3, 5)).toBe('3 working days to Mumbai, Delhi NCR, Bengaluru and the rest of Maharashtra, 5 to the rest of India')
    expect(times(1, 1, 5)).toBe('1 working day to Mumbai, Delhi NCR, Bengaluru and the rest of Maharashtra, 5 working days to the rest of India')
    expect(times(1, 3, 5)).toBe('1 working day to Mumbai, Delhi NCR and Bengaluru, 3 working days to the rest of Maharashtra, 5 to the rest of India')
    expect(times(2, 4, 5)).toBe('2 working days to Mumbai, Delhi NCR and Bengaluru, 4 to the rest of Maharashtra, 5 to the rest of India')
  })

  it('speaks of the rest of the home state only where an express city lies in it', () => {
    const registered = (gstin: string, sameState = 3) => {
      const settings = { ...counting(2, { metro: 3, sameState, rest: 5, remote: 9 }), contact: { ...startingSettings.contact, gstin } }
      return { ...factValues(settings), page: pages(settings) }
    }
    const jaipur = registered('08ABCDE1234F1Z5')
    expect(jaipur.standardTimes).toBe('3 working days to Mumbai, Delhi NCR, Bengaluru and Rajasthan, 5 to the rest of India')
    expect(registered('08ABCDE1234F1Z5', 4).standardTimes).toBe('3 working days to Mumbai, Delhi NCR and Bengaluru, 4 to Rajasthan, 5 to the rest of India')
    expect(jaipur.homeStateArea).toBe('Rajasthan')
    expect(jaipur.page).not.toMatch(/rest of Rajasthan/i)
    // Bengaluru is one of the cities, and so are Noida and Gurugram, of Delhi NCR.
    expect(registered('29ABCDE1234F1Z5').homeStateArea).toBe('Rest of Karnataka')
    expect(registered('09ABCDE1234F1Z5').homeStateArea).toBe('Rest of Uttar Pradesh')
    expect(startingFacts.homeStateArea).toBe('Rest of Maharashtra')
    // All of Delhi lies in Delhi NCR: nothing of it is left to name, in the phrase or on a row of its own.
    for (const days of [3, 4]) expect(registered('07ABCDE1234F1Z5', days).standardTimes).toBe('3 working days to Mumbai, Delhi NCR and Bengaluru, 5 to the rest of India')
    expect(registered('07ABCDE1234F1Z5').homeStateArea).toBe('Delhi')
    // Nor of Assam, all of it among the remote areas, which have a row and a time of their own.
    expect(registered('18ABCDE1234F1Z5').standardTimes).toBe('3 working days to Mumbai, Delhi NCR and Bengaluru, 5 to the rest of India')
    const [row] = helpPagesWith(startingFacts).flatMap((page) => page.blocks.flatMap((block) => (block.type === 'table' ? block.rows : []))).filter((r) => JSON.stringify(r).includes('Rest of Maharashtra'))
    expect(row).toEqual({ cells: ['Rest of Maharashtra', '3 working days'], offered: 'homeState' })
  })
})

describe('a collection’s description for search results', () => {
  it('falls back to words no setting can make untrue: delivery across India, not what it or a return costs (STITCHFORD.md §5)', () => {
    const fallback = collectionDescription(null, 'Linen shirts', 'Stitchford')
    expect(fallback).toBe('Linen shirts from Stitchford, delivered across India.')
    expect(fallback).not.toMatch(/free/i)
    // An introduction long enough to describe the collection is used instead.
    expect(collectionDescription('Linen shirts woven in Kerala and cut for the heat. More below.', 'Linen shirts', 'Stitchford')).toBe(
      'Linen shirts woven in Kerala and cut for the heat.',
    )
  })
})
