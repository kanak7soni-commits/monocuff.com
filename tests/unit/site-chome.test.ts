import { describe, expect, it } from 'vitest'
import { campaigns, MAKING_BAND, services } from '@/content/campaign'
import { collectionFieldLabel } from '@/app/(admin)/admin/(office)/site/collections/labels'
import { collectionWordsWith, emptyCollection, emptySentence, lookRowFor, withEmptyWords } from '@/content/collections'
import { collectionsDocumentSchema, earlierBandsSchema, homeDocumentSchema, type HomeDocument, type HomeSection } from '@/lib/site/content'
import { checkCopy, problemsByField } from '@/lib/site/copy-checks'
import { collectionsFields, homeFields } from '@/lib/site/copy-fields'
import { factValues, resolveFacts, startingFacts, tokenFacts, withFacts } from '@/lib/site/facts'
import {
  ADDED_SECTIONS_MAX,
  addressShown,
  BUILT_IN_SECTIONS,
  chalkProblem,
  defaultHomeTitle,
  fabricStoryFor,
  fabricsForm,
  headlineWords,
  heroModelLine,
  homeSections,
  isAddedSection,
  itemsRowForm,
  journalBand,
  lookModelLine,
  NEW_IN_SHOWN,
  newSection,
  primaryLink,
  secondaryLink,
  shownPicks,
  splitHeadline,
} from '@/lib/site/home'
import { isProductShown, isStoryShown } from '@/lib/site/shown'
import { startingSettings } from '@/lib/site/starting-settings'
import { scopeOf } from '@/lib/sides'
import { startingDocument } from '@/server/site/starting-content'
import { store } from '@/theme/store'
import { PRODUCTS } from '@/server/data/catalogue'

/*
 * The home page and collection words as the office stores them (Site, Home page; Site,
 * Collections): the schemas take the starting content and values stored before the new fields; the
 * chalk-marked word; what counts as shown; the picks and their stand-ins (spec/SIDES.md §5.4); the
 * band forms by count (§5, §5.1, §5.2); the one-side words (§5, §6).
 */

const both = scopeOf({ women: true, men: true })
const womenOnly = scopeOf({ women: true, men: false })
const menOnly = scopeOf({ women: false, men: true })

describe('the stored home pages and collection words', () => {
  it('accept the starting content as stored (with facts) and as shown', () => {
    for (const key of ['home.women', 'home.men'] as const) {
      const parsed = homeDocumentSchema.safeParse(startingDocument(key))
      expect(parsed.success, key).toBe(true)
    }
    expect(homeDocumentSchema.safeParse({ ...campaigns.women, journal: [] }).success).toBe(true)
    expect(collectionsDocumentSchema.safeParse(startingDocument('collections')).success).toBe(true)
    expect(collectionsDocumentSchema.safeParse(collectionWordsWith(startingFacts)).success).toBe(true)
  })

  it('still accept a value stored before the title, one-side words, Our services and empty words were editable', () => {
    const { title, ...older } = startingDocument('home.women')
    expect(title).toBeTruthy()
    expect(homeDocumentSchema.safeParse(older).success).toBe(true)
    // One-side words stored by the shop this one was built from still parse.
    const oneSide = { introOneSide: { women: 'Our shirts.' }, secondaryOneSide: { women: { label: 'How a shirt is cut', href: '/journal/oxford-poplin-or-linen' } } }
    expect(homeDocumentSchema.safeParse({ ...older, ...oneSide }).success).toBe(true)
    // Why choose us and Services were a document of their own, and the sections and New in could not be
    // changed: a page stored without them parses, everything on it shown in the shop's own order.
    const { making, services: band, ...withoutBands } = older
    expect([making, band].every(Boolean)).toBe(true)
    const before = homeDocumentSchema.parse(withoutBands)
    expect([before.making, before.services, before.sections, before.newIn]).toEqual([undefined, undefined, undefined, undefined])
    expect(homeSections(before.sections)).toEqual(['categories', 'fabric', 'making', 'services', 'journal'].map((type) => ({ type, shown: true })))
    const { empty, ...collections } = startingDocument('collections')
    expect(empty).toBeTruthy()
    const parsed = collectionsDocumentSchema.parse(collections)
    // The starting words stand in, on the shop and in the editor.
    expect(withEmptyWords(parsed).empty).toStrictEqual(collectionWordsWith(startingFacts).empty)
  })

  it('still accept a value stored with the gifting band, the atelier band and the gifts, and save it again without them (STITCHFORD.md §8)', () => {
    const { making, services: rows } = startingDocument('home.men')
    const bands = {
      making,
      gifting: { on: true, title: 'Diwali gifts', line: 'Order by Tuesday 3 November.', categoryLabel: 'Diwali gifts', note: 'Exchanged at no charge.' },
      atelier: { image: { src: '/images/editorial/linen-shirts-on-wooden-hangers.jpg', alt: 'Pale linen shirts on wooden hangers along a rail' }, caption: 'Threading a needle.', title: 'Finished by hand', intro: 'Three details.', details: [], services: 'Fittings at our atelier.' },
      services: { ...rows!, fittingLink: 'Book a fitting', alterations: { name: 'Alterations', text: 'Within 30 days.' }, repairs: { name: 'Repairs', text: 'For as long as you own it.' } },
    }
    const parsed = earlierBandsSchema.safeParse(bands)
    expect(parsed.success).toBe(true)
    expect(parsed.data).toStrictEqual({ making, services: rows })
    const home = { ...startingDocument('home.men'), services: bands.services, gifts: ['the-chambray-shirt', 'the-cuban-collar-shirt'] }
    const page = homeDocumentSchema.safeParse(home)
    expect(page.success).toBe(true)
    expect(page.data).not.toHaveProperty('gifts')
    expect(page.data?.services).toStrictEqual(rows)
    expect(homeFields(page.data!).some((f) => f.path.startsWith('gifts'))).toBe(false)
  })

  it('keep the services band, with what Stitchford offers: delivery, returns and size assistance (STITCHFORD.md §8)', () => {
    // The amounts and days follow Settings, Policies as facts. The fitting link and the alterations
    // and repairs rows are gone with the services they offered.
    expect(services).toStrictEqual({
      title: 'Shop with confidence',
      sentence: 'Unsure of your size? Our customer care team will help you choose.',
      whatsappLink: 'Chat with us on WhatsApp',
      // Delivery is free from ₹999 (STITCHFORD.md §5), said in the row, in the shop face.
      delivery: { name: 'Delivery', text: 'Standard delivery is free on orders of ₹999 or more, and ₹79 below that. Orders are dispatched on the next working day.' },
      returns: { name: 'Returns and exchanges', text: 'Free returns and size exchanges within 15\u00a0days of delivery, with doorstep pickup.' },
    })
    const stored = startingDocument('home.men').services!
    expect(stored.returns?.text).toContain('within {{returnDays}}\u00a0days')
    // The delivery rule words itself from the money rules: "free on every order" once delivery costs nothing.
    expect(stored.delivery.text).toContain('{{deliveryCharges}}')
    const dearer = factValues({ ...startingSettings, policies: { ...startingSettings.policies, freeDeliveryFrom: 1_499_00, standardFee: 99_00, returnDays: 21 } })
    expect(resolveFacts(stored, dearer).delivery.text).toBe('Standard delivery is free on orders of ₹1,499 or more, and ₹99 below that. Orders are dispatched on the next working day.')
    expect(resolveFacts(stored, dearer).returns?.text).toContain('within 21\u00a0days')
    for (const change of [{ standardFee: 0 }, { freeDeliveryFrom: 0 }]) {
      const free = factValues({ ...startingSettings, policies: { ...startingSettings.policies, ...change } })
      expect(resolveFacts(stored, free).delivery.text).toBe('Standard delivery is free on every order. Orders are dispatched on the next working day.')
    }
    // Every word of it is checked before saving, and any of them may state an amount.
    const fields = homeFields(startingDocument('home.men')).filter((f) => f.path.startsWith('services.'))
    expect(fields.map((f) => f.path)).toEqual(['services.title', 'services.sentence', 'services.whatsappLink', 'services.delivery.name', 'services.delivery.text', 'services.returns.name', 'services.returns.text'])
    const amount = { ...stored, title: 'Delivery from {{deliveryFee}}' }
    expect(problemsByField(checkCopy(homeFields({ ...startingDocument('home.men'), services: amount }), { facts: startingFacts }))).toEqual({})
    // A value stored before the returns row was editable still parses, and the office fills the row in.
    const older = earlierBandsSchema.parse({ services: { title: 'Our services', sentence: stored.sentence, whatsappLink: stored.whatsappLink, delivery: stored.delivery } })
    expect(older.services?.returns).toBeUndefined()
    expect(older.making).toBeUndefined()
  })

  it('keep the quality band: three reasons true of the whole catalogue, none of the brand package’s unconfirmed facts (DESIGN.md §7, §16)', () => {
    expect(startingDocument('home.men').making).toStrictEqual(MAKING_BAND)
    expect(MAKING_BAND.facts.map((f) => f.title)).toEqual(['Comfortable fabrics', 'Consistent sizing', 'Made in India'])
    expect(JSON.stringify(MAKING_BAND)).not.toMatch(/two-ply|single-needle|thread|green|Bengaluru|washed before cutting/i)
    // Every product's fabric is cotton, or a blend of linen and cotton, and comes in the sizes stated.
    expect(MAKING_BAND.facts[0]!.text).toBe('Breathable cotton and cotton-linen, chosen for the Indian climate.')
    expect(MAKING_BAND.facts[1]!.text).toContain('S to 3XL')
    for (const product of PRODUCTS) expect(product.details.composition, product.slug).toMatch(/^(100% cotton|\d+% linen, \d+% cotton), /)
    // Every word is checked before saving.
    const fields = homeFields(startingDocument('home.men')).filter((f) => f.path.startsWith('making.'))
    expect(fields.length).toBe(7)
    // One to three facts.
    const withFactsOf = (facts: unknown[]) => homeDocumentSchema.safeParse({ ...startingDocument('home.men'), making: { ...MAKING_BAND, facts } })
    expect(withFactsOf([]).error?.issues[0]?.message).toBe('Add at least one point.')
    expect(withFactsOf([...MAKING_BAND.facts, MAKING_BAND.facts[0]]).error?.issues[0]?.message).toBe('Add up to three points.')
    expect(withFactsOf([MAKING_BAND.facts[0]]).success).toBe(true)
  })

  it('carry Stitchford’s starting values (STITCHFORD.md §3, §8): the brand mock’s words, a dormant women’s page with the same neutral words, no gifts and no atelier', () => {
    expect(campaigns.men.title).toBe('Men’s shirts')
    // The approved lines (design/brand/voice.md): the label, the headline with one word underlined, and
    // one photograph cropped two ways (STITCHFORD.md §2.7).
    expect(campaigns.men.label).toBe('Made in India')
    expect(campaigns.men.headline).toEqual({ text: 'Shirts for every occasion', chalk: 'every' })
    expect(campaigns.men.hero.src).toBe('/images/editorial/man-in-a-dark-green-shirt.jpg')
    expect(campaigns.men.phoneHero.src).toBe(campaigns.men.hero.src)
    // The photograph is a stand-in and shows no product of the shop's: its caption says what it shows,
    // names nothing on sale and links to nothing.
    expect(campaigns.men.look).toEqual([])
    expect(campaigns.men.heroTitle).toBe('A dark green shirt, worn untucked with jeans.')
    for (const product of PRODUCTS) expect(campaigns.men.heroTitle).not.toContain(product.name)
    expect(campaigns.men.fabric).toBe('oxford-cotton')
    // The paragraph states facts a buyer can check, and none the shop cannot: no city of making.
    expect(campaigns.men.intro).toMatch(/S to 3XL/)
    expect(campaigns.men.intro).toMatch(/made in India/i)
    expect(campaigns.men.intro).not.toMatch(/Bengaluru|collar sizes|cut and sewn in/)
    expect(campaigns.men).not.toHaveProperty('gifts')
    expect(startingDocument('home.men')).not.toHaveProperty('gifts')
    expect(startingDocument('home.men')).not.toHaveProperty('sections')
    expect(campaigns.men.primary).toEqual({ label: 'Shop new arrivals', href: '/men/new-in' })
    expect(campaigns.men.secondary).toEqual({ label: 'Size guide', href: '/help/size-guide' })
    expect(campaigns.women).toStrictEqual(campaigns.men)
    expect(startingDocument('home.women')).toStrictEqual(startingDocument('home.men'))
    expect(startingDocument('home.men').description).toContain('within {{returnDays}} days')
    expect(campaigns.men.introOneSide).toBeUndefined()
    expect(campaigns.men.secondaryOneSide).toBeUndefined()
    // The announcement states the money rules (STITCHFORD.md §5, §8), its amount and days as facts.
    expect(withFacts(store.announcement.text, startingFacts)).toBe('Free delivery on orders of ₹999 or more, and free returns within 15 days.')
    expect(store.announcement.text).toContain('{{freeDeliveryPromise}}')
    // From ₹0, the announcement on every page never says "orders of ₹0 or more".
    const fromNothing = factValues({ ...startingSettings, policies: { ...startingSettings.policies, freeDeliveryFrom: 0 } })
    expect(withFacts(store.announcement.text, fromNothing)).toBe('Free delivery across India, and free returns within 15 days.')
    expect(withFacts(store.announcement.shortText, fromNothing)).toBe('Free delivery across India')
    expect(defaultHomeTitle()).toBe(campaigns.men.title)
    expect(startingDocument('collections').empty?.categoryOneSide.men).toEqual({ before: 'There are currently no', after: 'available. Please check back soon, or explore our other collections.' })
  })

  it('keep the neck label and the fabric story optional, so a home page stored before them still parses', () => {
    const { label, fabric, ...older } = startingDocument('home.men')
    expect([label, fabric]).toEqual(['Made in India', 'oxford-cotton'])
    const parsed = homeDocumentSchema.parse(older)
    expect(parsed.label).toBeUndefined()
    expect(parsed.fabric).toBeUndefined()
    expect(homeDocumentSchema.safeParse({ ...older, label: 'A neck label far longer than thirty letters' }).success).toBe(false)
    // The label is checked like every word.
    expect(homeFields(homeDocumentSchema.parse(startingDocument('home.men'))).find((f) => f.path === 'label')).toMatchObject({ kind: 'text', text: 'Made in India' })
  })

  it('refuse a piece or a story twice, a fifth story, and a second shop-the-look row for one collection', () => {
    const home = startingDocument('home.women')
    const twice = homeDocumentSchema.safeParse({ ...home, look: ['the-oxford-shirt', 'the-oxford-shirt'] })
    expect(twice.success).toBe(false)
    expect(twice.error?.issues[0]).toMatchObject({ path: ['look', 1], message: 'This product is already in the list.' })
    expect(homeDocumentSchema.safeParse({ ...home, journal: ['a-story', 'a-story'] }).error?.issues[0]?.message).toBe('This story is already in the list.')
    expect(homeDocumentSchema.safeParse({ ...home, journal: ['a1', 'b1', 'c1', 'd1', 'e1'] }).success).toBe(false)
    const collections = startingDocument('collections')
    const second = collectionsDocumentSchema.safeParse({ ...collections, lookRows: [...collections.lookRows, collections.lookRows[0]] })
    expect(second.error?.issues[0]).toMatchObject({ path: ['lookRows', 1, 'slug'], message: 'This collection already has a Shop the look section.' })
  })

  it('check the journal band’s stories against the journal, by name', () => {
    const home = { ...startingDocument('home.women'), journal: ['caring-for-cotton-and-linen', 'not-a-story'] }
    const report = checkCopy(homeFields(homeDocumentSchema.parse(home)), { facts: startingFacts, sitePaths: { paths: ['/journal/caring-for-cotton-and-linen'] } })
    expect(report.problems.filter((p) => p.path.startsWith('journal'))).toEqual([{ path: 'journal.1', message: 'This story is not published. Choose a story from the list.' }])
  })
})

describe('the sections below the first screen', () => {
  const men = (sections: unknown) => homeDocumentSchema.safeParse({ ...startingDocument('home.men'), sections })
  const words = { type: 'words', shown: true, heading: 'Diwali', button: true, place: 'left', ground: 'dark' }
  const items = { type: 'items', shown: true, heading: 'For the festive season', from: 'picked', products: ['the-linen-shirt', 'the-oxford-shirt', 'the-chambray-shirt'], count: 3 }

  it('keep the stored order and what is hidden, and add one of the shop’s own missing from a stored list at the end, shown', () => {
    const stored: HomeSection[] = [
      { type: 'journal', shown: true },
      { type: 'making', shown: false },
      { type: 'categories', shown: true },
      { type: 'services', shown: true },
    ]
    expect(homeSections(stored)).toEqual([...stored, { type: 'fabric', shown: true }])
    expect(homeSections([])).toHaveLength(BUILT_IN_SECTIONS.length)
    // The stored list is left as it was.
    expect(stored).toHaveLength(4)
  })

  it('take each of the shop’s own once, and up to eight added ones', () => {
    expect(men([{ type: 'fabric', shown: true }, { type: 'fabric', shown: false }]).error?.issues[0]).toMatchObject({ path: ['sections', 1], message: 'This section is already on the page.' })
    expect(men(Array.from({ length: ADDED_SECTIONS_MAX }, () => words)).success).toBe(true)
    expect(men(Array.from({ length: ADDED_SECTIONS_MAX + 1 }, () => words)).error?.issues[0]).toMatchObject({ path: ['sections'], message: 'Add up to 8 sections of your own.' })
    expect([words, items].every((s) => isAddedSection(s as HomeSection))).toBe(true)
    expect(isAddedSection({ type: 'fabric', shown: true })).toBe(false)
  })

  it('start an added section empty, to be written before it is saved', () => {
    expect(men([newSection('words')]).error?.issues.map((i) => i.path.join('.'))).toEqual(['sections.0.heading'])
    expect(men([newSection('items')]).error?.issues.map((i) => i.path.join('.'))).toContain('sections.0.heading')
    const written = men([{ ...newSection('words'), heading: 'Diwali', text: ' ', primary: { label: '', href: '' } }])
    expect(written.success).toBe(true)
    expect(written.data?.sections?.[0]).toMatchObject({ heading: 'Diwali', text: undefined, primary: undefined })
  })

  it('ask a row of items for three to six products, or a category', () => {
    expect(men([items]).success).toBe(true)
    expect(men([{ ...items, products: items.products.slice(0, 2) }]).error?.issues[0]).toMatchObject({ path: ['sections', 0, 'products'], message: 'Choose 3 to 6 products.' })
    expect(men([{ ...items, from: 'category', products: [] }]).error?.issues[0]).toMatchObject({ path: ['sections', 0, 'category'], message: 'Choose a category.' })
    expect(men([{ ...items, from: 'category', products: [], category: 'linen-shirts', count: 6 }]).success).toBe(true)
  })

  it('check the words, links, photograph, products and category of an added section, each by its field', () => {
    const home: HomeDocument = homeDocumentSchema.parse({
      ...startingDocument('home.men'),
      sections: [
        { ...words, text: 'From {{nonsense}}', primary: { label: 'Shop linen shirts', href: '/men/linen-shirts' }, secondary: { label: 'Our story', href: '/nowhere' }, photo: { src: '/images/missing.jpg', alt: 'A shirt on a hanger beside a window' } },
        items,
        { ...items, from: 'category', products: [], category: 'kurtas' },
      ],
    })
    const sitePaths = { paths: ['/men/linen-shirts', '/products/the-linen-shirt', '/products/the-oxford-shirt'] }
    const products = new Set(['the-linen-shirt', 'the-oxford-shirt'])
    const problems = problemsByField(checkCopy(homeFields(home).filter((f) => f.path.startsWith('sections.')), { facts: startingFacts, sitePaths, productSlugs: products }))
    expect(Object.keys(problems).sort()).toEqual(['sections.0.photo.src', 'sections.0.secondary.href', 'sections.0.text', 'sections.1.products.2', 'sections.2.category'])
    expect(problems['sections.2.category']).toBe('This category has been removed. Choose another category.')
  })

  it('leave no row of items part empty at any width', () => {
    for (let count = 1; count <= 6; count++) {
      const { columns, phone, tablet, short } = itemsRowForm(count)
      expect(phone % columns.phone, `phones, ${count}`).toBe(0)
      expect(short).toBe(count < 3)
      if (short) continue
      expect(tablet % columns.tablet, `tablets, ${count}`).toBe(0)
      expect(count % columns.desktop, `computers, ${count}`).toBe(0)
    }
  })
})

describe('the chalk-marked word', () => {
  it('is one of the headline’s words, as written, punctuation at the ends left off', () => {
    expect(headlineWords('Shirts for summer and travel')).toEqual(['Shirts', 'for', 'summer', 'and', 'travel'])
    expect(headlineWords('Linen, washed: “softly”. Men’s hand-rolled hems')).toEqual(['Linen', 'washed', 'softly', 'Men’s', 'hand-rolled', 'hems'])
    expect(headlineWords('The shirt, the shirt')).toEqual(['The', 'shirt', 'the'])
    expect(chalkProblem('Shirts for summer and travel', 'travel')).toBeNull()
    expect(chalkProblem('Shirts for summer and travel', 'Travel')).toMatch(/must match a word in the headline/)
    expect(chalkProblem('Shirts for summer and travel', 'trav')).toMatch(/must match a word in the headline/)
    expect(chalkProblem('Shirts for summer and travel', '')).toBe('Choose a word to underline.')
  })

  it('is refused by the schema when it is not a word of the headline', () => {
    const home = startingDocument('home.men')
    expect(homeDocumentSchema.safeParse(home).success).toBe(true)
    const refused = homeDocumentSchema.safeParse({ ...home, headline: { text: 'The linen shirt', chalk: 'denim' } })
    expect(refused.error?.issues[0]?.path).toEqual(['headline', 'chalk'])
  })

  it('marks the first place the word stands whole', () => {
    expect(splitHeadline('Shirts for summer and travel', 'travel')).toEqual({ before: 'Shirts for summer and ', word: 'travel', after: '' })
    expect(splitHeadline('Travelling light, travel far', 'travel')).toEqual({ before: 'Travelling light, ', word: 'travel', after: ' far' })
    expect(splitHeadline('The linen shirt', 'linen')).toEqual({ before: 'The ', word: 'linen', after: ' shirt' })
    expect(splitHeadline('The linen shirt', 'denim')).toBeNull()
  })
})

describe('what is shown (src/lib/site/shown.ts)', () => {
  it('shows an active product and a published story while their side is open (the sellable rule, SIDES.md §2.4)', () => {
    for (const scope of [both, womenOnly, menOnly]) {
      expect(isProductShown({ status: 'active', side: 'unisex', categoryHidden: false }, scope)).toBe(true)
      expect(isProductShown({ status: 'archived', side: 'women', categoryHidden: false }, scope)).toBe(false)
      expect(isProductShown({ status: 'draft', side: 'unisex', categoryHidden: false }, scope)).toBe(false)
      expect(isStoryShown({ published: true, side: 'both' }, scope)).toBe(true)
      expect(isStoryShown({ published: false, side: 'both' }, scope)).toBe(false)
    }
    // Both open: every active product and published story, as before a side could be turned off.
    expect(isProductShown({ status: 'active', side: 'men', categoryHidden: false }, both)).toBe(true)
    expect(isProductShown({ status: 'active', side: 'women', categoryHidden: false }, both)).toBe(true)
    expect(isStoryShown({ published: true, side: 'men' }, both)).toBe(true)
    // One side open: the other side's products and stories are not shown.
    expect(isProductShown({ status: 'active', side: 'men', categoryHidden: false }, womenOnly)).toBe(false)
    expect(isProductShown({ status: 'active', side: 'women', categoryHidden: false }, womenOnly)).toBe(true)
    expect(isProductShown({ status: 'active', side: 'women', categoryHidden: false }, menOnly)).toBe(false)
    expect(isStoryShown({ published: true, side: 'men' }, womenOnly)).toBe(false)
    expect(isStoryShown({ published: true, side: 'women' }, womenOnly)).toBe(true)
    expect(isStoryShown({ published: true, side: 'women' }, menOnly)).toBe(false)
  })
})

describe('picks and their stand-ins (spec/SIDES.md §5.4)', () => {
  const shown = { products: new Set(['the-oxford-shirt', 'the-chambray-shirt', 'the-band-collar-linen']), stories: new Set(['caring-for-cotton-and-linen']), collections: new Set(['/women/oxford-shirts', '/women/new-in']) }

  it('keeps the picks shown, in order, at most as many as the band holds', () => {
    expect(shownPicks(['the-chambray-shirt', 'the-missing-shirt', 'the-band-collar-linen'], shown.products, 2)).toEqual(['the-chambray-shirt', 'the-band-collar-linen'])
    expect(shownPicks(['the-missing-shirt'], shown.products, 2)).toEqual([])
    expect(shownPicks(['the-oxford-shirt', 'the-oxford-shirt'], shown.products)).toEqual(['the-oxford-shirt'])
  })

  it('knows which addresses lead somewhere shown', () => {
    expect(addressShown('/products/the-oxford-shirt', shown)).toBe(true)
    expect(addressShown('/products/the-linen-shirt', shown)).toBe(false)
    expect(addressShown('/journal/how-a-shirt-should-fit', shown)).toBe(false)
    expect(addressShown('/journal/caring-for-cotton-and-linen#care', shown)).toBe(true)
    expect(addressShown('/women/oxford-shirts?colour=sky', shown)).toBe(true)
    expect(addressShown('/women/tailoring', shown)).toBe(false)
    expect(addressShown('/help/returns', shown)).toBe(true)
    expect(addressShown('https://example.com', shown)).toBe(true)
  })

  it('keeps one filled button: "Shop new arrivals" stands in for a button whose page is not shown', () => {
    expect(primaryLink({ label: 'Shop Oxford shirts', href: '/women/oxford-shirts' }, 'women', shown)).toEqual({ label: 'Shop Oxford shirts', href: '/women/oxford-shirts', standIn: false })
    expect(primaryLink({ label: 'Shop the Linen Shirt', href: '/products/the-linen-shirt' }, 'men', shown)).toEqual({ label: 'Shop new arrivals', href: '/men/new-in', standIn: true })
  })

  it('takes the second link’s words for the state, and leaves it out when its page is not shown', () => {
    const link = { label: 'How a shirt is finished', href: '/journal/how-a-shirt-should-fit' }
    const oneSide = { women: { label: 'How a shirt is cut', href: '/journal/caring-for-cotton-and-linen' } }
    expect(secondaryLink(link, oneSide, both, { ...shown, stories: new Set(['how-a-shirt-should-fit']) })).toEqual(link)
    expect(secondaryLink(link, oneSide, womenOnly, shown)).toEqual(oneSide.women)
    expect(secondaryLink(link, oneSide, both, shown)).toBeNull()
  })

  it('fills the journal band: the side’s newest leads by default; chosen stories in order, skipped when not shown, topped up to four', () => {
    const stories = [
      { slug: 'packing', side: 'women' as const },
      { slug: 'making', side: 'men' as const },
      { slug: 'linen', side: 'both' as const },
      { slug: 'sizing', side: 'both' as const },
      { slug: 'cutting', side: 'both' as const },
    ]
    const slugs = (band: { lead: { slug: string } | null; rows: { slug: string }[] }) => [band.lead?.slug, ...band.rows.map((s) => s.slug)]
    expect(slugs(journalBand([], stories, 'women'))).toEqual(['packing', 'making', 'linen', 'sizing'])
    expect(slugs(journalBand([], stories, 'men'))).toEqual(['making', 'packing', 'linen', 'sizing'])
    expect(slugs(journalBand(['cutting', 'linen'], stories, 'women'))).toEqual(['cutting', 'linen', 'packing', 'making'])
    // A chosen story no longer shown is skipped; the next chosen one leads.
    expect(slugs(journalBand(['gone', 'sizing'], stories, 'women'))).toEqual(['sizing', 'packing', 'making', 'linen'])
    // One story in all: the lead alone, no rows (it takes the band's full width).
    expect(journalBand(['gone'], [stories[2]!], 'men')).toEqual({ lead: stories[2], rows: [] })
    expect(journalBand([], [], 'men')).toEqual({ lead: null, rows: [] })
  })

  it('says the model’s height and size from the first piece shown, and in a look row only when the pieces share them', () => {
    expect(heroModelLine({ heightCm: 177, size: 'S' })).toBe('The model is 5 ft 10 in (177 cm) and wears size S.')
    expect(heroModelLine(null)).toBeNull()
    const s = { heightCm: 172, size: 'S' }
    expect(lookModelLine([s, s])).toBe('The model is 5 ft 8 in (172 cm) and wears size S in both.')
    expect(lookModelLine([s, s, s])).toMatch(/in each\.$/)
    expect(lookModelLine([s])).toBe('The model is 5 ft 8 in (172 cm) and wears size S.')
    expect(lookModelLine([s, { heightCm: 172, size: 'M' }])).toBeNull()
    expect(lookModelLine([s, null])).toBeNull()
    expect(lookModelLine([])).toBeNull()
  })
})

describe('band forms by count', () => {
  it('lays out Shop by fabric for one, two or three, and four or more swatches (§5.2)', () => {
    expect([1, 2, 3, 4, 5, 6].map(fabricsForm)).toEqual(['one', 'beside', 'beside', 'grid', 'grid', 'grid'])
  })
})

describe('the collection words', () => {
  const words = collectionWordsWith(startingFacts)

  it('say what an empty collection says, with the one-side words while the shop sells only its side (§6)', () => {
    const linen = { side: 'men' as const, kind: 'category' as const, name: 'Linen shirts' }
    // The shop sells men only, so the men's sentence and its one-side version start the same.
    expect(emptyCollection(linen, words, both)).toEqual({ title: 'No products available', text: 'There are currently no linen shirts available. Please check back soon, or explore our other collections.' })
    expect(emptyCollection(linen, words, menOnly)).toEqual({ title: 'No products available', text: 'There are currently no linen shirts available. Please check back soon, or explore our other collections.' })
    // While one side is open the shop reads that side's one-side sentence, not the main one.
    const edited = { ...words, empty: { ...words.empty!, categoryOneSide: { ...words.empty!.categoryOneSide, men: { before: 'No', after: 'yet.' } } } }
    expect(emptyCollection(linen, edited, menOnly).text).toBe('No linen shirts yet.')
    expect(emptyCollection({ side: 'women', kind: 'category', name: 'Shirts & blouses' }, words, womenOnly).text).toBe('There are currently no shirts or blouses available. Please check back soon, or explore our other collections.')
    expect(emptyCollection({ side: 'women', kind: 'new-in', name: 'New in' }, words, both)).toEqual({ title: 'No products available', text: 'There are currently no new arrivals. Please check back soon, or explore our other collections.' })
    expect(emptyCollection({ side: 'men', kind: 'sale', name: 'Sale' }, words, menOnly)).toEqual({ title: 'No sale items available', text: 'There are currently no items on sale. Please check back soon, or explore our other collections.' })
    // A name reads as it does inside any sentence: a place’s capital stays (Oxford, Cuban).
    expect(emptySentence(words.empty!.category.men, 'Oxford shirts')).toBe('There are currently no Oxford shirts available. Please check back soon, or explore our other collections.')
    expect(emptySentence({ before: ' There are no ', after: '' }, 'Overshirts')).toBe('There are no overshirts')
    // Words after the name that start with a full stop follow it without a space.
    expect(emptySentence({ before: 'We are still making', after: '.' }, 'Tailoring')).toBe('We are still making tailoring.')
  })

  it('find a look row for New in and Sale as well as a category', () => {
    expect(lookRowFor('men', 'category', 'denim-shirts', words)?.title).toBe('Denim and chambray')
    const withNewIn = { ...words, lookRows: [...words.lookRows, { ...words.lookRows[0]!, slug: 'new-in' }] }
    expect(lookRowFor('men', 'new-in', 'new-in', withNewIn)?.slug).toBe('new-in')
    expect(lookRowFor('men', 'sale', 'sale', withNewIn)).toBeNull()
    expect(lookRowFor('women', 'new-in', 'new-in', withNewIn)).toBeNull()
  })

  it('have no fittings tile: a value stored with one still parses, and is saved again without it (STITCHFORD.md §8)', () => {
    const stored = {
      ...startingDocument('collections'),
      fittingsTile: { eyebrow: 'Fittings at the atelier', title: 'Free alterations', text: 'In person or by video.', link: { label: 'Book a fitting', href: '/services/fittings' }, image: { src: '/images/editorial/linen-shirts-on-wooden-hangers.jpg', alt: 'Pale linen shirts on wooden hangers along a rail' } },
      fittingsTileHiddenIn: ['men/accessories'],
    }
    const parsed = collectionsDocumentSchema.safeParse(stored)
    expect(parsed.success).toBe(true)
    expect(parsed.data).not.toHaveProperty('fittingsTile')
    expect(parsed.data).not.toHaveProperty('fittingsTileHiddenIn')
    expect(collectionsFields(parsed.data!).some((f) => f.path.startsWith('fittingsTile'))).toBe(false)
  })

  it('store facts as facts, so the season and windows follow the settings', () => {
    const stored = collectionWordsWith(tokenFacts)
    expect(stored.lookRows[0]!.eyebrow).toBe('{{season}}')
    expect(stored.introductions['men/new-in']).toContain('{{season}}')
  })
})

describe('a collection’s editor', () => {
  it('names each field in its notes as staff read it, never by its place in the stored words', () => {
    const notes = checkCopy([{ path: 'introductions.women/oxford-shirts', text: 'Click here for shirts!', kind: 'text' }, { path: 'lookRows.0.caption', text: 'Worn together!', kind: 'text' }], { facts: startingFacts }).notes
    expect(notes.length).toBeGreaterThan(0)
    for (const note of notes) expect(collectionFieldLabel(note.path)).not.toMatch(/introductions\.|lookRows\./)
    expect(collectionFieldLabel('introductions.women/oxford-shirts')).toBe('Introduction')
    expect(collectionFieldLabel('lookRows.0.caption')).toBe('Caption')
    expect(collectionFieldLabel('lookRows.1.productSlugs.2')).toBe('Products')
    expect(collectionFieldLabel('lookRows.0.image.alt')).toBe('Description of the photograph')
    expect(collectionFieldLabel('lookRows.0')).toBe('Shop the look')
    // A label already written for staff (another collection's problem) stays as it is.
    expect(collectionFieldLabel('Shop the look: Linen shirts')).toBe('Shop the look: Linen shirts')
  })
})

describe('the fabric story and New in', () => {
  const fabrics = [
    { slug: 'oxford-cotton', count: 2 },
    { slug: 'cotton-poplin', count: 0 },
    { slug: 'cotton-linen', count: 3 },
  ]

  it('tells the fabric chosen in the office while a shirt is on sale in it', () => {
    expect(fabricStoryFor('cotton-linen', fabrics)?.slug).toBe('cotton-linen')
    expect(fabricStoryFor('oxford-cotton', fabrics)?.slug).toBe('oxford-cotton')
  })

  it('tells the first fabric with a shirt on sale when none is chosen, or the chosen one has none or is gone', () => {
    expect(fabricStoryFor(undefined, fabrics)?.slug).toBe('oxford-cotton')
    expect(fabricStoryFor('cotton-poplin', fabrics)?.slug).toBe('oxford-cotton')
    expect(fabricStoryFor('washed-silk', fabrics)?.slug).toBe('oxford-cotton')
    expect(fabricStoryFor('cotton-poplin', [{ slug: 'cotton-poplin', count: 0 }, { slug: 'denim', count: 1 }])?.slug).toBe('denim')
  })

  it('leaves the band out while no fabric has a shirt on sale', () => {
    expect(fabricStoryFor('oxford-cotton', [{ slug: 'oxford-cotton', count: 0 }])).toBeNull()
    expect(fabricStoryFor(undefined, [])).toBeNull()
  })

  it('shows three new shirts beside the headline, as the brand’s mock does', () => {
    expect(NEW_IN_SHOWN).toBe(3)
  })
})
