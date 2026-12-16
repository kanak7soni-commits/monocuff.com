import { describe, expect, it } from 'vitest'
import { atelier, campaigns, firstSentence, gifting, services } from '@/content/campaign'
import { collectionFieldLabel } from '@/app/(admin)/admin/(office)/site/collections/labels'
import { collectionWordsWith, emptyCollection, emptySentence, lookRowFor, showsFittingsTile, withEmptyWords } from '@/content/collections'
import { collectionsDocumentSchema, homeBandsSchema, homeDocumentSchema } from '@/lib/site/content'
import { checkCopy, problemsByField } from '@/lib/site/copy-checks'
import { homeBandsFields, homeFields } from '@/lib/site/copy-fields'
import { factValues, resolveFacts, startingFacts, tokenFacts, withFacts } from '@/lib/site/facts'
import {
  addressShown,
  chalkProblem,
  defaultHomeTitle,
  fabricsForm,
  giftKicker,
  giftsForm,
  headlineWords,
  heroModelLine,
  journalBand,
  lookModelLine,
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

/*
 * The home pages and collection words as the office stores them (Site, Home pages; Site,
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
    expect(homeBandsSchema.safeParse(startingDocument('home.bands')).success).toBe(true)
    expect(collectionsDocumentSchema.safeParse(startingDocument('collections')).success).toBe(true)
    expect(collectionsDocumentSchema.safeParse(collectionWordsWith(startingFacts)).success).toBe(true)
  })

  it('still accept a value stored before the title, one-side words, gifting line and empty words were editable', () => {
    const { title, ...older } = startingDocument('home.women')
    expect(title).toBeTruthy()
    expect(homeDocumentSchema.safeParse(older).success).toBe(true)
    // One-side words stored by the shop this one was built from still parse.
    const oneSide = { introOneSide: { women: 'Our coats.' }, secondaryOneSide: { women: { label: 'How a coat is cut', href: '/journal/why-we-cut-one-layer-at-a-time' } } }
    expect(homeDocumentSchema.safeParse({ ...older, ...oneSide }).success).toBe(true)
    const bands = startingDocument('home.bands')
    const { on, line, ...gift } = bands.gifting
    expect([on, line].every((v) => v !== undefined)).toBe(true)
    expect(homeBandsSchema.safeParse({ ...bands, gifting: gift }).success).toBe(true)
    // Our services became editable later: a value stored before it reads as the starting words.
    const { services: band, ...withoutServices } = bands
    expect(band).toBeTruthy()
    expect(homeBandsSchema.safeParse(withoutServices).success).toBe(true)
    const { empty, ...collections } = startingDocument('collections')
    expect(empty).toBeTruthy()
    const parsed = collectionsDocumentSchema.parse(collections)
    // The starting words stand in, on the shop and in the editor.
    expect(withEmptyWords(parsed).empty).toStrictEqual(collectionWordsWith(startingFacts).empty)
  })

  it('keep Our services in the bands, its words exactly as the home pages have always shown them', () => {
    // The approved shop (main) wrote these in HomeView; the days follow Settings, Policies as facts.
    expect(services).toStrictEqual({
      title: 'Our services',
      sentence: 'Returns are complimentary across India, as are sleeve and hem alterations within 30\u00a0days. We repair what we make for as long as you wear\u00a0it.',
      fittingLink: 'Book a fitting',
      whatsappLink: 'Chat with a client advisor on WhatsApp',
      // Delivery is free from ₹999 (MONOCUFF.md §5), said in the row, in the shop face.
      delivery: { name: 'Delivery and returns', text: 'Free delivery on orders of ₹999 or more. Free returns within 15\u00a0days, with doorstep pickup.' },
      alterations: { name: 'Alterations', text: 'Complimentary sleeve and hem alterations within 30\u00a0days.' },
      repairs: { name: 'Repairs', text: 'For everything we make, for as long as you own it.' },
    })
    const stored = startingDocument('home.bands').services!
    expect(stored.sentence).toContain('within {{alterationDays}}\u00a0days')
    expect(stored.delivery.text).toContain('within {{returnDays}}\u00a0days')
    // The promise words itself from the money rules: "Free delivery across India" once delivery costs nothing.
    expect(stored.delivery.text).toContain('{{freeDeliveryPromise}}')
    expect(resolveFacts(stored, { ...startingFacts, returnDays: '21', alterationDays: '7', freeDeliveryPromise: 'Free delivery on orders of ₹1,499 or more' }).delivery.text).toBe(
      'Free delivery on orders of ₹1,499 or more. Free returns within 21\u00a0days, with doorstep pickup.',
    )
    const free = factValues({ ...startingSettings, policies: { ...startingSettings.policies, standardFee: 0 } })
    expect(resolveFacts(stored, free).delivery.text).toBe('Free delivery across India. Free returns within 15\u00a0days, with doorstep pickup.')
    // Every word of it is checked before saving: the title and sentence are in the house serif.
    const fields = homeBandsFields(startingDocument('home.bands')).filter((f) => f.path.startsWith('services.'))
    expect(fields.map((f) => f.path)).toEqual([
      'services.title',
      'services.sentence',
      'services.fittingLink',
      'services.whatsappLink',
      'services.delivery.name',
      'services.delivery.text',
      'services.alterations.name',
      'services.alterations.text',
      'services.repairs.name',
      'services.repairs.text',
    ])
    expect(fields.filter((f) => f.face === 'serif').map((f) => f.path)).toEqual(['services.title', 'services.sentence'])
    const amount = { ...stored, sentence: 'Alterations from {{expressFee}}.' }
    expect(problemsByField(checkCopy(homeBandsFields({ ...startingDocument('home.bands'), services: amount }), { facts: startingFacts }))['services.sentence']).toMatch(/house typeface/)
  })

  it('carry monocuff’s starting values (MONOCUFF.md §3): the men’s page, a dormant women’s page with the same neutral words, the atelier alt, the gifting line', () => {
    expect(campaigns.men.title).toBe('Men’s shirts')
    expect(campaigns.men.look).toEqual(['the-oxford-shirt'])
    expect(campaigns.men.gifts).toEqual(['the-chambray-shirt', 'the-cuban-collar-shirt'])
    expect(campaigns.men.primary).toEqual({ label: 'Shop Oxford shirts', href: '/men/oxford-shirts' })
    expect(campaigns.women).toStrictEqual(campaigns.men)
    expect(startingDocument('home.women')).toStrictEqual(startingDocument('home.men'))
    expect(startingDocument('home.men').intro).toContain('within {{returnDays}} days')
    expect(campaigns.men.introOneSide).toBeUndefined()
    expect(campaigns.men.secondaryOneSide).toBeUndefined()
    expect(atelier.image.alt).toBe('A tailor threads a needle at a work table, a tape measure around the neck')
    // The announcement states the money rules (MONOCUFF.md §5, §8), its amount and days as facts.
    expect(gifting.line).toBe('Free delivery on orders of ₹999 or more, and free returns within 15 days.')
    expect(gifting.line).toBe(withFacts(firstSentence(store.announcement.text), startingFacts))
    expect(store.announcement.text).toContain('{{freeDeliveryPromise}}')
    // From ₹0, the announcement on every page never says "orders of ₹0 or more".
    const fromNothing = factValues({ ...startingSettings, policies: { ...startingSettings.policies, freeDeliveryFrom: 0 } })
    expect(withFacts(store.announcement.text, fromNothing)).toBe('Free delivery across India, and free returns within 15 days.')
    expect(withFacts(store.announcement.shortText, fromNothing)).toBe('Free delivery across India')
    expect(gifting.on).toBe(true)
    expect(defaultHomeTitle()).toBe(campaigns.men.title)
    expect(startingDocument('collections').empty?.categoryOneSide.men).toEqual({ before: 'We have no', after: 'in the shop yet.' })
  })

  it('refuse a piece, a gift or a story twice, a fifth story, and a second shop-the-look row for one collection', () => {
    const home = startingDocument('home.women')
    const twice = homeDocumentSchema.safeParse({ ...home, gifts: ['the-oxford-shirt', 'the-oxford-shirt'] })
    expect(twice.success).toBe(false)
    expect(twice.error?.issues[0]).toMatchObject({ path: ['gifts', 1], message: 'This piece is in the list already.' })
    expect(homeDocumentSchema.safeParse({ ...home, journal: ['a-story', 'a-story'] }).error?.issues[0]?.message).toBe('This story is in the list already.')
    expect(homeDocumentSchema.safeParse({ ...home, journal: ['a1', 'b1', 'c1', 'd1', 'e1'] }).success).toBe(false)
    const collections = startingDocument('collections')
    const second = collectionsDocumentSchema.safeParse({ ...collections, lookRows: [...collections.lookRows, collections.lookRows[0]] })
    expect(second.error?.issues[0]).toMatchObject({ path: ['lookRows', 1, 'slug'], message: 'This collection has a shop-the-look row already.' })
  })

  it('check the journal band’s stories against the journal, by name', () => {
    const home = { ...startingDocument('home.women'), journal: ['wool-that-lasts', 'not-a-story'] }
    const report = checkCopy(homeFields(homeDocumentSchema.parse(home)), { facts: startingFacts, sitePaths: { paths: ['/journal/wool-that-lasts'] } })
    expect(report.problems.filter((p) => p.path.startsWith('journal'))).toEqual([{ path: 'journal.1', message: 'That story is not on the journal. Choose one of the stories listed.' }])
  })
})

describe('the chalk-marked word', () => {
  it('is one of the headline’s words, as written, punctuation at the ends left off', () => {
    expect(headlineWords('Coats for winter and travel')).toEqual(['Coats', 'for', 'winter', 'and', 'travel'])
    expect(headlineWords('Wool, washed: “softly”. Women’s hand-felled hems')).toEqual(['Wool', 'washed', 'softly', 'Women’s', 'hand-felled', 'hems'])
    expect(headlineWords('The coat, the coat')).toEqual(['The', 'coat', 'the'])
    expect(chalkProblem('Coats for winter and travel', 'travel')).toBeNull()
    expect(chalkProblem('Coats for winter and travel', 'Travel')).toMatch(/from the headline’s words/)
    expect(chalkProblem('Coats for winter and travel', 'trav')).toMatch(/from the headline’s words/)
    expect(chalkProblem('Coats for winter and travel', '')).toBe('Choose the word the chalk mark goes under.')
  })

  it('is refused by the schema when it is not a word of the headline', () => {
    const home = startingDocument('home.men')
    expect(homeDocumentSchema.safeParse(home).success).toBe(true)
    const refused = homeDocumentSchema.safeParse({ ...home, headline: { text: 'The tweed coat', chalk: 'loden' } })
    expect(refused.error?.issues[0]?.path).toEqual(['headline', 'chalk'])
  })

  it('marks the first place the word stands whole', () => {
    expect(splitHeadline('Coats for winter and travel', 'travel')).toEqual({ before: 'Coats for winter and ', word: 'travel', after: '' })
    expect(splitHeadline('Travelling light, travel far', 'travel')).toEqual({ before: 'Travelling light, ', word: 'travel', after: ' far' })
    expect(splitHeadline('The loden coat', 'loden')).toEqual({ before: 'The ', word: 'loden', after: ' coat' })
    expect(splitHeadline('The loden coat', 'tweed')).toBeNull()
  })
})

describe('what is shown (src/lib/site/shown.ts)', () => {
  it('shows an active product and a published story while their side is open (the sellable rule, SIDES.md §2.4)', () => {
    for (const scope of [both, womenOnly, menOnly]) {
      expect(isProductShown({ status: 'active', side: 'unisex' }, scope)).toBe(true)
      expect(isProductShown({ status: 'archived', side: 'women' }, scope)).toBe(false)
      expect(isProductShown({ status: 'draft', side: 'unisex' }, scope)).toBe(false)
      expect(isStoryShown({ published: true, side: 'both' }, scope)).toBe(true)
      expect(isStoryShown({ published: false, side: 'both' }, scope)).toBe(false)
    }
    // Both open: every active product and published story, as before a side could be turned off.
    expect(isProductShown({ status: 'active', side: 'men' }, both)).toBe(true)
    expect(isProductShown({ status: 'active', side: 'women' }, both)).toBe(true)
    expect(isStoryShown({ published: true, side: 'men' }, both)).toBe(true)
    // One side open: the other side's products and stories are not shown.
    expect(isProductShown({ status: 'active', side: 'men' }, womenOnly)).toBe(false)
    expect(isProductShown({ status: 'active', side: 'women' }, womenOnly)).toBe(true)
    expect(isProductShown({ status: 'active', side: 'women' }, menOnly)).toBe(false)
    expect(isStoryShown({ published: true, side: 'men' }, womenOnly)).toBe(false)
    expect(isStoryShown({ published: true, side: 'women' }, womenOnly)).toBe(true)
    expect(isStoryShown({ published: true, side: 'women' }, menOnly)).toBe(false)
  })
})

describe('picks and their stand-ins (spec/SIDES.md §5.4)', () => {
  const shown = { products: new Set(['the-ink-coat', 'the-driving-gloves', 'the-roll-neck']), stories: new Set(['wool-that-lasts']), collections: new Set(['/women/coats-jackets', '/women/new-in']) }

  it('keeps the picks shown, in order, at most as many as the band holds', () => {
    expect(shownPicks(['the-driving-gloves', 'the-merino-crew', 'the-roll-neck'], shown.products, 2)).toEqual(['the-driving-gloves', 'the-roll-neck'])
    expect(shownPicks(['the-merino-crew'], shown.products, 2)).toEqual([])
    expect(shownPicks(['the-ink-coat', 'the-ink-coat'], shown.products)).toEqual(['the-ink-coat'])
  })

  it('knows which addresses lead somewhere shown', () => {
    expect(addressShown('/products/the-ink-coat', shown)).toBe(true)
    expect(addressShown('/products/the-reading-coat', shown)).toBe(false)
    expect(addressShown('/journal/making-the-reading-coat', shown)).toBe(false)
    expect(addressShown('/journal/wool-that-lasts#care', shown)).toBe(true)
    expect(addressShown('/women/coats-jackets?colour=ink', shown)).toBe(true)
    expect(addressShown('/women/tailoring', shown)).toBe(false)
    expect(addressShown('/help/returns', shown)).toBe(true)
    expect(addressShown('https://example.com', shown)).toBe(true)
  })

  it('keeps one filled button: "Shop new in" stands in for a button whose page is not shown', () => {
    expect(primaryLink({ label: 'Shop women’s coats', href: '/women/coats-jackets' }, 'women', shown)).toEqual({ label: 'Shop women’s coats', href: '/women/coats-jackets', standIn: false })
    expect(primaryLink({ label: 'Shop the Reading Coat', href: '/products/the-reading-coat' }, 'men', shown)).toEqual({ label: 'Shop new in', href: '/men/new-in', standIn: true })
  })

  it('takes the second link’s words for the state, and leaves it out when its page is not shown', () => {
    const link = { label: 'How a coat is finished', href: '/journal/making-the-reading-coat' }
    const oneSide = { women: { label: 'How a coat is cut', href: '/journal/wool-that-lasts' } }
    expect(secondaryLink(link, oneSide, both, { ...shown, stories: new Set(['making-the-reading-coat']) })).toEqual(link)
    expect(secondaryLink(link, oneSide, womenOnly, shown)).toEqual(oneSide.women)
    expect(secondaryLink(link, oneSide, both, shown)).toBeNull()
  })

  it('fills the journal band: the side’s newest leads by default; chosen stories in order, skipped when not shown, topped up to four', () => {
    const stories = [
      { slug: 'packing', side: 'women' as const },
      { slug: 'making', side: 'men' as const },
      { slug: 'wool', side: 'both' as const },
      { slug: 'fitting', side: 'both' as const },
      { slug: 'cutting', side: 'both' as const },
    ]
    const slugs = (band: { lead: { slug: string } | null; rows: { slug: string }[] }) => [band.lead?.slug, ...band.rows.map((s) => s.slug)]
    expect(slugs(journalBand([], stories, 'women'))).toEqual(['packing', 'making', 'wool', 'fitting'])
    expect(slugs(journalBand([], stories, 'men'))).toEqual(['making', 'packing', 'wool', 'fitting'])
    expect(slugs(journalBand(['cutting', 'wool'], stories, 'women'))).toEqual(['cutting', 'wool', 'packing', 'making'])
    // A chosen story no longer shown is skipped; the next chosen one leads.
    expect(slugs(journalBand(['gone', 'fitting'], stories, 'women'))).toEqual(['fitting', 'packing', 'making', 'wool'])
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
  it('lays out the gifts band for two, one and no gifts on sale (§5.1), with kickers only while both sides sell', () => {
    expect([3, 2, 1, 0].map(giftsForm)).toEqual(['two', 'two', 'one', 'none'])
    expect(giftKicker('unisex', both)).toBe('Women and men')
    expect(giftKicker('men', both)).toBe('Men')
    expect(giftKicker('women', both)).toBe('Women')
    expect(giftKicker('unisex', womenOnly)).toBeNull()
    expect(giftKicker('men', menOnly)).toBeNull()
  })

  it('lays out Shop by fabric for one, two or three, and four or more swatches (§5.2)', () => {
    expect([1, 2, 3, 4, 5, 6].map(fabricsForm)).toEqual(['one', 'beside', 'beside', 'grid', 'grid', 'grid'])
  })
})

describe('the collection words', () => {
  const words = collectionWordsWith(startingFacts)

  it('say what an empty collection says, with the one-side words while the shop sells only its side (§6)', () => {
    const linen = { side: 'men' as const, kind: 'category' as const, name: 'Linen shirts' }
    // The shop sells men only, so the men's sentence and its one-side version start the same.
    expect(emptyCollection(linen, words, both)).toEqual({ title: 'Nothing here at the moment', text: 'We have no linen shirts in the shop yet.' })
    expect(emptyCollection(linen, words, menOnly)).toEqual({ title: 'Nothing here at the moment', text: 'We have no linen shirts in the shop yet.' })
    // While one side is open the shop reads that side's one-side sentence, not the main one.
    const edited = { ...words, empty: { ...words.empty!, categoryOneSide: { ...words.empty!.categoryOneSide, men: { before: 'No', after: 'yet.' } } } }
    expect(emptyCollection(linen, edited, menOnly).text).toBe('No linen shirts yet.')
    expect(emptyCollection({ side: 'women', kind: 'category', name: 'Shirts & blouses' }, words, womenOnly).text).toBe('We have no shirts or blouses in the shop yet.')
    expect(emptyCollection({ side: 'women', kind: 'new-in', name: 'New in' }, words, both)).toEqual({ title: 'Nothing here at the moment', text: 'New pieces appear here as they arrive.' })
    expect(emptyCollection({ side: 'men', kind: 'sale', name: 'Sale' }, words, menOnly)).toEqual({ title: 'The sale is not on at the moment', text: 'Sale items appear here when a sale begins.' })
    expect(emptySentence({ before: ' We have no ', after: '' }, 'Knitwear')).toBe('We have no knitwear')
    // Words after the name that start with a full stop follow it without a space.
    expect(emptySentence({ before: 'We are still making', after: '.' }, 'Tailoring')).toBe('We are still making tailoring.')
  })

  it('find a look row for New in and Sale as well as a category, and the fittings tile where the words say', () => {
    expect(lookRowFor('men', 'category', 'denim-shirts', words)?.title).toBe('Denim, dark and light')
    const withNewIn = { ...words, lookRows: [...words.lookRows, { ...words.lookRows[0]!, slug: 'new-in' }] }
    expect(lookRowFor('men', 'new-in', 'new-in', withNewIn)?.slug).toBe('new-in')
    expect(lookRowFor('men', 'sale', 'sale', withNewIn)).toBeNull()
    expect(lookRowFor('women', 'new-in', 'new-in', withNewIn)).toBeNull()
    expect(showsFittingsTile('category', 'accessories', 'men', words)).toBe(false)
    expect(showsFittingsTile('category', 'oxford-shirts', 'men', words)).toBe(true)
    expect(showsFittingsTile('sale', 'sale', 'men', { ...words, fittingsTileHiddenIn: ['men/sale'] })).toBe(false)
  })

  it('store facts as facts, so the season and windows follow the settings', () => {
    const stored = collectionWordsWith(tokenFacts)
    expect(stored.lookRows[0]!.eyebrow).toBe('{{season}}')
    expect(stored.introductions['men/new-in']).toContain('{{season}}')
  })
})

describe('a collection’s editor', () => {
  it('names each field in its notes as staff read it, never by its place in the stored words', () => {
    const notes = checkCopy([{ path: 'introductions.women/coats-jackets', text: 'Click here for coats!', kind: 'text', face: 'shop' }, { path: 'lookRows.0.caption', text: 'Worn together!', kind: 'text', face: 'shop' }], { facts: startingFacts }).notes
    expect(notes.length).toBeGreaterThan(0)
    for (const note of notes) expect(collectionFieldLabel(note.path)).not.toMatch(/introductions\.|lookRows\./)
    expect(collectionFieldLabel('introductions.women/coats-jackets')).toBe('Words beside the heading')
    expect(collectionFieldLabel('lookRows.0.caption')).toBe('Caption')
    expect(collectionFieldLabel('lookRows.1.productSlugs.2')).toBe('The pieces')
    expect(collectionFieldLabel('lookRows.0.image.alt')).toBe('Description of the photograph')
    expect(collectionFieldLabel('lookRows.0')).toBe('Shop the look')
    // A label already written for staff (another collection's problem) stays as it is.
    expect(collectionFieldLabel('The shop-the-look row of Knitwear (Men)')).toBe('The shop-the-look row of Knitwear (Men)')
  })
})
