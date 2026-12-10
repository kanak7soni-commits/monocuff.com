import { describe, expect, it } from 'vitest'
import { defaultShareImage, pageMetadata, siteMetadata } from '@/lib/metadata'
import { bagGroupSentence, justUnavailable, NO_LONGER_AVAILABLE, notIncludedNote, unavailableRefusal, wishlistGroupSentence } from '@/lib/no-longer-available'
import { productCrumbs } from '@/lib/product-page'
import { sidesSettingsSchema } from '@/lib/site/settings'
import { isProductShown, isStoryShown } from '@/lib/site/shown'
import { addressShown } from '@/lib/site/home'
import {
  BOTH_OPEN,
  breadcrumbRoot,
  closedSidePage,
  homeSide,
  isSideOpen,
  isStorySideOpen,
  linkIsOpen,
  listedSide,
  NOT_FOUND_LINKS_BOTH,
  notFoundLinks,
  oneSide,
  otherSide,
  scopeForState,
  scopeOf,
  searchTerms,
  sellableSides,
  SHOP_STATES,
  shownIn,
  sideOfPath,
  sidesWith,
  type ShopState,
} from '@/lib/sides'

/*
 * The model of a shop that sells one side or both (spec/SIDES.md §2, §3, §8.1, §10, §12.5, §13,
 * §17): the scope, the sellable rule, addresses and the link guard, the search words, the words of
 * the two 404 pages and the breadcrumbs, the "no longer available" words, and the share image.
 */

const women = scopeForState('women')
const men = scopeForState('men')
const both = scopeForState('both')

describe('the scope (scopeOf, §2.3)', () => {
  it('reads both, Women only and Men only from the setting, and both off as both', () => {
    expect(scopeOf({ women: true, men: true })).toEqual({ state: 'both', open: ['women', 'men'], only: null, closed: null })
    expect(scopeOf({ women: true, men: false })).toEqual({ state: 'women', open: ['women'], only: 'women', closed: 'men' })
    expect(scopeOf({ women: false, men: true })).toEqual({ state: 'men', open: ['men'], only: 'men', closed: 'women' })
    // The schema refuses both off; a stored value that somehow says so reads as the shop as it was.
    expect(scopeOf({ women: false, men: false }).state).toBe('both')
    expect(BOTH_OPEN).toEqual(both)
    for (const state of SHOP_STATES) expect(scopeForState(state).state).toBe(state)
  })

  it('refuses both sides off in the setting’s own words', () => {
    expect(sidesSettingsSchema.safeParse({ women: true, men: false }).success).toBe(true)
    expect(sidesSettingsSchema.safeParse({ women: false, men: true }).success).toBe(true)
    const refused = sidesSettingsSchema.safeParse({ women: false, men: false })
    expect(refused.success).toBe(false)
    expect(refused.error?.issues[0]?.message).toBe('Keep Women or Men open: the shop needs at least one.')
  })

  it('turns one side on or off from the scope as it is (the dialog and its preview)', () => {
    expect(sidesWith(both, 'men', false)).toEqual({ women: true, men: false })
    expect(sidesWith(women, 'men', true)).toEqual({ women: true, men: true })
    expect(sidesWith(men, 'women', true)).toEqual({ women: true, men: true })
    expect(otherSide('women')).toBe('men')
    expect(otherSide('men')).toBe('women')
  })

  it('starts a visitor on the side open, else the side last browsed, else Women (homeSide, §17.3)', () => {
    expect(homeSide(both, null)).toBe('women')
    expect(homeSide(both, 'men')).toBe('men')
    expect(homeSide(women, 'men')).toBe('women')
    expect(homeSide(men, null)).toBe('men')
    expect(homeSide(men, 'women')).toBe('men')
  })
})

describe('the sellable rule (§2.4)', () => {
  it('sells a side’s pieces while it is open, and unisex pieces in every state', () => {
    const table: Record<ShopState, Record<'women' | 'men' | 'unisex', boolean>> = {
      both: { women: true, men: true, unisex: true },
      women: { women: true, men: false, unisex: true },
      men: { women: false, men: true, unisex: true },
    }
    for (const state of SHOP_STATES) {
      for (const side of ['women', 'men', 'unisex'] as const) {
        expect(isSideOpen(side, scopeForState(state)), `${side} in ${state}`).toBe(table[state][side])
        expect(isProductShown({ status: 'active', side }, scopeForState(state))).toBe(table[state][side])
        // An archived or draft piece is never sold, whatever the sides.
        expect(isProductShown({ status: 'archived', side }, scopeForState(state))).toBe(false)
        expect(isProductShown({ status: 'draft', side }, scopeForState(state))).toBe(false)
      }
    }
    expect(sellableSides(both)).toEqual(['women', 'men', 'unisex'])
    expect(sellableSides(women)).toEqual(['women', 'unisex'])
    expect(sellableSides(men)).toEqual(['men', 'unisex'])
  })

  it('shows stories for both sides always, and a side’s stories while it is open', () => {
    expect(isStorySideOpen('both', women)).toBe(true)
    expect(isStorySideOpen('both', men)).toBe(true)
    expect(isStorySideOpen('men', women)).toBe(false)
    expect(isStorySideOpen('women', women)).toBe(true)
    expect(isStorySideOpen('women', men)).toBe(false)
    expect(isStoryShown({ published: true, side: 'men' }, both)).toBe(true)
    expect(isStoryShown({ published: true, side: 'men' }, women)).toBe(false)
    expect(isStoryShown({ published: false, side: 'both' }, women)).toBe(false)
  })

  it('lists a unisex piece under the side open (Women while both are)', () => {
    expect(listedSide('unisex', both)).toBe('women')
    expect(listedSide('unisex', women)).toBe('women')
    expect(listedSide('unisex', men)).toBe('men')
    expect(listedSide('men', both)).toBe('men')
    expect(listedSide('women', men)).toBe('women')
  })
})

describe('"Show this when the shop sells" and "Wording for one side" (§12.1, §12.2)', () => {
  /** Every non-empty set of the three states. */
  const subsets: ShopState[][] = []
  for (let mask = 1; mask < 8; mask++) subsets.push(SHOP_STATES.filter((_, i) => mask & (1 << i)))

  it('shows an item in exactly the states ticked, and always without a condition', () => {
    expect(subsets).toHaveLength(7)
    for (const when of subsets) {
      for (const state of SHOP_STATES) expect(shownIn(when, state), `${when.join('+')} in ${state}`).toBe(when.includes(state))
    }
    for (const state of SHOP_STATES) expect(shownIn(undefined, state)).toBe(true)
  })

  it('uses the one-side words only in their state, and the main words when they are empty', () => {
    const versions = { women: 'Our sizes follow UK and Indian numbering.', men: 'Our coats are sized by chest in inches.' }
    expect(oneSide('Women’s sizes and men’s sizes.', versions, 'both')).toBe('Women’s sizes and men’s sizes.')
    expect(oneSide('Women’s sizes and men’s sizes.', versions, 'women')).toBe(versions.women)
    expect(oneSide('Women’s sizes and men’s sizes.', versions, 'men')).toBe(versions.men)
    expect(oneSide('Main', { women: '' }, 'women')).toBe('Main')
    expect(oneSide('Main', { women: 'Women only' }, 'men')).toBe('Main')
    expect(oneSide('Main', undefined, 'men')).toBe('Main')
    // Any value, not only words: a link with its one-side version.
    expect(oneSide({ label: 'How a coat is finished' }, { women: { label: 'How a coat is cut' } }, 'women')).toEqual({ label: 'How a coat is cut' })
  })
})

describe('addresses and the link guard (sideOfPath, linkIsOpen, §12.5, §17)', () => {
  it('tells a side’s addresses by their first segment', () => {
    expect(sideOfPath('/women')).toBe('women')
    expect(sideOfPath('/men/coats-jackets?sort=new#top')).toBe('men')
    expect(sideOfPath('/men/kids')).toBe('men')
    expect(sideOfPath('/menswear')).toBeNull()
    expect(sideOfPath('/products/the-reading-coat')).toBeNull()
    expect(sideOfPath('/')).toBeNull()
    expect(sideOfPath('https://example.com/men')).toBeNull()
  })

  const lists = {
    products: new Set(['the-ink-coat', 'the-driving-gloves']),
    stories: new Set(['wool-that-lasts', 'packing-for-a-winter-city-break']),
    hiddenFabrics: new Set(['loden', 'lambswool']),
  }

  it('closes the side that is off, its products, its stories and its fabrics; everything else stays open', () => {
    expect(linkIsOpen('/men', women)).toBe(false)
    expect(linkIsOpen('/men/knitwear?sort=new', women)).toBe(false)
    expect(linkIsOpen('/women/new-in', women)).toBe(true)
    expect(linkIsOpen('/products/the-reading-coat', women, lists)).toBe(false)
    expect(linkIsOpen('/products/the-ink-coat#size', women, lists)).toBe(true)
    expect(linkIsOpen('/journal/making-the-reading-coat', women, lists)).toBe(false)
    expect(linkIsOpen('/journal/wool-that-lasts', women, lists)).toBe(true)
    expect(linkIsOpen('/fabrics/loden', women, lists)).toBe(false)
    expect(linkIsOpen('/fabrics/irish-linen', women, lists)).toBe(true)
    // Written pages, the shop's own pages, indexes and other sites are open.
    for (const href of ['/help/size-guide#men-coats', '/journal', '/fabrics', '/gift-cards', '/', 'https://wa.me/912240001234', 'mailto:care@monocuff.com']) {
      expect(linkIsOpen(href, women, lists), href).toBe(true)
    }
    // A list left out is not looked up.
    expect(linkIsOpen('/products/the-reading-coat', women)).toBe(true)
  })

  it('opens everything while both sides are open', () => {
    expect(linkIsOpen('/men', both)).toBe(true)
    expect(linkIsOpen('/women/knitwear', both)).toBe(true)
    expect(linkIsOpen('/products/the-ink-coat', both, { products: new Set(['the-ink-coat']) })).toBe(true)
  })

  it('leaves an editor’s link to the closed side out of the home page’s picks (addressShown)', () => {
    const shown = { products: new Set(['the-ink-coat']), stories: new Set(['wool-that-lasts']), sides: women.open }
    expect(addressShown('/men/new-in', shown)).toBe(false)
    expect(addressShown('/women/new-in', shown)).toBe(true)
    expect(addressShown('/products/the-reading-coat', shown)).toBe(false)
    expect(addressShown('/journal/wool-that-lasts', shown)).toBe(true)
    // Without the sides, every side counts as open (as before).
    expect(addressShown('/men/new-in', { products: shown.products, stories: shown.stories })).toBe(true)
  })
})

describe('words that name a side in a search (searchTerms, §8.1)', () => {
  it('keeps the query as typed while both sides are open', () => {
    expect(searchTerms('Women’s coats', both)).toEqual({ text: 'Women’s coats', everything: false })
    expect(searchTerms('  men  ', both)).toEqual({ text: 'men', everything: false })
  })

  it('drops the open side’s words, in any case and with either apostrophe', () => {
    expect(searchTerms("women's coats", women)).toEqual({ text: 'coats', everything: false })
    expect(searchTerms('Women’s Coats', women)).toEqual({ text: 'Coats', everything: false })
    expect(searchTerms('womens wool coat', women)).toEqual({ text: 'wool coat', everything: false })
    expect(searchTerms('ladies trench', women)).toEqual({ text: 'trench', everything: false })
    expect(searchTerms("men's knitwear", men)).toEqual({ text: 'knitwear', everything: false })
    expect(searchTerms('gents coat', men)).toEqual({ text: 'coat', everything: false })
  })

  it('keeps the closed side’s words, so they find nothing', () => {
    expect(searchTerms("men's coats", women)).toEqual({ text: "men's coats", everything: false })
    expect(searchTerms('women’s coats', men)).toEqual({ text: 'women’s coats', everything: false })
  })

  it('lists everything on sale for a query made only of the open side’s words', () => {
    expect(searchTerms('women', women)).toEqual({ text: '', everything: true })
    expect(searchTerms("Women's", women)).toEqual({ text: '', everything: true })
    expect(searchTerms('men', men)).toEqual({ text: '', everything: true })
    expect(searchTerms('', women)).toEqual({ text: '', everything: false })
  })

  it('never takes a word that only contains a side’s name', () => {
    expect(searchTerms('menswear womenswear', women).text).toBe('menswear womenswear')
    expect(searchTerms('manhattan', men).text).toBe('manhattan')
  })
})

describe('the two 404 pages (§10.3, §10.4)', () => {
  it('offers the board’s four links with both sides open', () => {
    expect(notFoundLinks(both)).toEqual([...NOT_FOUND_LINKS_BOTH])
    expect(notFoundLinks(both).map((l) => l.label)).toEqual(['New in for women', 'New in for men', 'Women’s coats & jackets', 'Contact client services'])
  })

  it('offers New in, the first category with items, Gift cards and client services with one side open', () => {
    expect(notFoundLinks(women, { name: 'Coats & jackets', slug: 'coats-jackets' })).toEqual([
      { label: 'New in', href: '/women/new-in' },
      { label: 'Coats & jackets', href: '/women/coats-jackets' },
      { label: 'Gift cards', href: '/gift-cards' },
      { label: 'Contact client services', href: '/help/contact' },
    ])
    expect(notFoundLinks(men, { name: 'Coats & jackets', slug: 'coats-jackets' }).map((l) => l.href)).toEqual(['/men/new-in', '/men/coats-jackets', '/gift-cards', '/help/contact'])
    // Four rows always, so the layout never changes; no side words in any of them.
    for (const scope of [women, men]) {
      const links = notFoundLinks(scope, null)
      expect(links).toHaveLength(4)
      expect(links.map((l) => l.label).join(' ')).not.toMatch(/women|men/i)
    }
  })

  it('names the closed side on its own page, and offers the side open, Gift cards, Track an order and client services', () => {
    const page = closedSidePage('men')
    expect(page.title).toBe('This page is not available')
    expect(page.description).toBe('We are not selling men’s clothing at present.')
    expect(page.lede).toBe('We are not selling men’s clothing at present. Orders already placed are delivered, returned and repaired as usual.')
    expect(page.links).toEqual([
      { label: 'Shop women’s clothing', href: '/women' },
      { label: 'Gift cards', href: '/gift-cards' },
      { label: 'Track an order', href: '/track' },
      { label: 'Contact client services', href: '/help/contact' },
    ])
    const other = closedSidePage('women')
    expect(other.lede).toBe('We are not selling women’s clothing at present. Orders already placed are delivered, returned and repaired as usual.')
    expect(other.links[0]).toEqual({ label: 'Shop men’s clothing', href: '/men' })
  })
})

describe('the breadcrumb’s first crumb (§3, §6, §7)', () => {
  it('names the side while both are open, and reads Home with one', () => {
    expect(breadcrumbRoot('women', both)).toEqual({ label: 'Women', href: '/women' })
    expect(breadcrumbRoot('men', both)).toEqual({ label: 'Men', href: '/men' })
    expect(breadcrumbRoot('women', women)).toEqual({ label: 'Home', href: '/women' })
    expect(breadcrumbRoot('men', men)).toEqual({ label: 'Home', href: '/men' })
  })

  it('leads a product page to its collection, the gloves to the side open', () => {
    const ink = { name: 'The Ink Coat', side: 'women' as const, category: { slug: 'coats-jackets', name: 'Coats & jackets' } }
    const gloves = { name: 'The Driving Gloves', side: 'unisex' as const, category: { slug: 'accessories', name: 'Accessories' } }
    expect(productCrumbs(ink)).toEqual([
      { label: 'Women', href: '/women' },
      { label: 'Coats & jackets', href: '/women/coats-jackets' },
      { label: 'The Ink Coat', href: undefined },
    ])
    expect(productCrumbs(ink, women).map((c) => c.label)).toEqual(['Home', 'Coats & jackets', 'The Ink Coat'])
    expect(productCrumbs(gloves, both).map((c) => c.href)).toEqual(['/women', '/women/accessories', undefined])
    expect(productCrumbs(gloves, men)).toEqual([
      { label: 'Home', href: '/men' },
      { label: 'Accessories', href: '/men/accessories' },
      { label: 'The Driving Gloves', href: undefined },
    ])
  })
})

describe('pieces no longer available (§13, §14)', () => {
  it('refuses every step with one sentence', () => {
    expect(NO_LONGER_AVAILABLE).toBe('This item is no longer available.')
  })

  it('says what the bag and the wishlist groups hold, one or several', () => {
    expect(bagGroupSentence(1)).toBe('This item is no longer available, so it is not included in your total.')
    expect(bagGroupSentence(2)).toBe('These items are no longer available, so they are not included in your total.')
    expect(wishlistGroupSentence(1)).toBe('This item is no longer available. It stays in your wishlist until you remove it.')
    expect(wishlistGroupSentence(3)).toBe('These items are no longer available. They stay in your wishlist until you remove them.')
    expect(justUnavailable('The Reading Coat')).toBe('The Reading Coat is no longer available, so it is not included in your total.')
  })

  it('notes at checkout what it leaves out', () => {
    expect(notIncludedNote(['The Reading Coat'])).toBe('Not included: the Reading Coat, which is no longer available. It stays in your bag until you remove it.')
    expect(notIncludedNote(['The Reading Coat', 'The Moss Crew'])).toBe('Not included: the Reading Coat and the Moss Crew, which are no longer available. They stay in your bag until you remove them.')
  })

  it('refuses Pay with the new total, the amount kept apart for its price span', () => {
    const one = unavailableRefusal(['The Reading Coat'], 6_850_000)
    expect(one.text).toBe('The Reading Coat is no longer available, so it is not part of this order. Your total is now ₹68,500. No money has been taken.')
    expect(one.total).toBe(6_850_000)
    expect(`${one.lead}${one.tail}`).not.toMatch(/₹/)
    expect(unavailableRefusal(['The Reading Coat', 'The Moss Crew'], 6_850_000).text).toBe(
      'The Reading Coat and the Moss Crew are no longer available, so they are not part of this order. Your total is now ₹68,500. No money has been taken.',
    )
    expect(unavailableRefusal([], null).text).toBe('The items in your bag are no longer available, so there is nothing to order. No money has been taken.')
    expect(unavailableRefusal([], null).total).toBeNull()
  })
})

describe('the default share image (§5.3, §17.5)', () => {
  it('is the women’s hero with both sides and Women only, and the men’s hero with Men only', () => {
    expect(defaultShareImage().src).toBe('/images/editorial/women-hero-fog.jpg')
    expect(defaultShareImage({ women: true, men: true }).src).toBe('/images/editorial/women-hero-fog.jpg')
    expect(defaultShareImage({ women: true, men: false }).src).toBe('/images/editorial/women-hero-fog.jpg')
    const menShare = defaultShareImage({ women: false, men: true })
    expect(menShare.src).toBe('/images/editorial/reading-coat-wide.jpg')
    expect(menShare.alt).toMatch(/^A man in a long loden overcoat/)
    expect(menShare.width).toBeGreaterThan(0)
  })

  it('follows the sides in the site’s and a page’s metadata, and a page’s own photograph wins', () => {
    const imageOf = (m: ReturnType<typeof siteMetadata>) => {
      const images = m.openGraph?.images
      const first = Array.isArray(images) ? images[0] : images
      return typeof first === 'object' && first && 'url' in first ? String(first.url) : String(first)
    }
    expect(imageOf(siteMetadata({ name: 'monocuff', description: 'd', sides: { women: false, men: true } }))).toContain('reading-coat-wide')
    expect(imageOf(siteMetadata({ name: 'monocuff', description: 'd', sides: { women: true, men: true } }))).toContain('women-hero-fog')
    expect(imageOf(pageMetadata({ title: 'Gift cards', description: 'd', path: '/gift-cards', siteName: 'monocuff', sides: { women: false, men: true } }))).toContain('reading-coat-wide')
    const own = { src: '/images/editorial/layered-for-evening.jpg', width: 1600, height: 1067, alt: 'A photograph' }
    expect(imageOf(pageMetadata({ title: 'A story', description: 'd', path: '/journal/x', siteName: 'monocuff', image: own, sides: { women: false, men: true } }))).toContain('layered-for-evening')
    // Canonical addresses never change with the sides.
    const a = pageMetadata({ title: 'Coats', description: 'd', path: '/women/coats-jackets', siteName: 'monocuff', sides: { women: true, men: false } })
    const b = pageMetadata({ title: 'Coats', description: 'd', path: '/women/coats-jackets', siteName: 'monocuff' })
    expect(a.alternates?.canonical).toEqual(b.alternates?.canonical)
  })
})
