import { describe, expect, it } from 'vitest'
import { startingSettings } from '@/lib/site/starting-settings'
import { defaultShareImage, pageMetadata, siteMetadata } from '@/lib/metadata'
import { bagGroupSentence, goneItem, justUnavailable, NO_LONGER_AVAILABLE, notIncludedNote, unavailableRefusal, wishlistGroupSentence } from '@/lib/no-longer-available'
import { productCrumbs } from '@/lib/product-page'
import { sidesSettingsSchema } from '@/lib/site/settings'
import { isProductShown, isStoryShown } from '@/lib/site/shown'
import { addressShown } from '@/lib/site/home'
import {
  BOTH_OPEN,
  breadcrumbRoot,
  homeSide,
  isSideOpen,
  isStorySideOpen,
  linkIsOpen,
  listedSide,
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
 * the 404 page and the breadcrumbs, the "no longer available" words, and the share image. The
 * shop sells men only (STITCHFORD.md §3); the machinery stays, pinned to Men, so it is still tested
 * in every state.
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

  // Men is the fallback: the shop sells men only (STITCHFORD.md §3).
  it('starts a visitor on the side open, else the side last browsed, else Men (homeSide, §17.3)', () => {
    expect(homeSide(both, null)).toBe('men')
    expect(homeSide(both, 'women')).toBe('women')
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
        expect(isProductShown({ status: 'active', side, categoryHidden: false }, scopeForState(state))).toBe(table[state][side])
        // An archived or draft piece is never sold, whatever the sides.
        expect(isProductShown({ status: 'archived', side, categoryHidden: false }, scopeForState(state))).toBe(false)
        expect(isProductShown({ status: 'draft', side, categoryHidden: false }, scopeForState(state))).toBe(false)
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

  it('lists a unisex piece under the side open (Men while both are)', () => {
    expect(listedSide('unisex', both)).toBe('men')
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
    const versions = { women: 'Our sizes follow UK and Indian numbering.', men: 'Our shirts are sized by chest in inches.' }
    expect(oneSide('Women’s sizes and men’s sizes.', versions, 'both')).toBe('Women’s sizes and men’s sizes.')
    expect(oneSide('Women’s sizes and men’s sizes.', versions, 'women')).toBe(versions.women)
    expect(oneSide('Women’s sizes and men’s sizes.', versions, 'men')).toBe(versions.men)
    expect(oneSide('Main', { women: '' }, 'women')).toBe('Main')
    expect(oneSide('Main', { women: 'Women only' }, 'men')).toBe('Main')
    expect(oneSide('Main', undefined, 'men')).toBe('Main')
    // Any value, not only words: a link with its one-side version.
    expect(oneSide({ label: 'How a shirt is finished' }, { women: { label: 'How a shirt is cut' } }, 'women')).toEqual({ label: 'How a shirt is cut' })
  })
})

describe('addresses and the link guard (sideOfPath, linkIsOpen, §12.5, §17)', () => {
  it('tells a side’s addresses by their first segment', () => {
    expect(sideOfPath('/women')).toBe('women')
    expect(sideOfPath('/men/oxford-shirts?sort=new#top')).toBe('men')
    expect(sideOfPath('/men/kids')).toBe('men')
    expect(sideOfPath('/menswear')).toBeNull()
    expect(sideOfPath('/products/the-linen-shirt')).toBeNull()
    expect(sideOfPath('/')).toBeNull()
    expect(sideOfPath('https://example.com/men')).toBeNull()
  })

  const lists = {
    products: new Set(['the-oxford-shirt', 'the-chambray-shirt']),
    stories: new Set(['caring-for-cotton-and-linen', 'packing-for-a-winter-city-break']),
    hiddenFabrics: new Set(['denim', 'chambray']),
  }

  it('closes the side that is off, its products, its stories and its fabrics; everything else stays open', () => {
    expect(linkIsOpen('/men', women)).toBe(false)
    expect(linkIsOpen('/men/linen-shirts?sort=new', women)).toBe(false)
    expect(linkIsOpen('/women/new-in', women)).toBe(true)
    expect(linkIsOpen('/products/the-linen-shirt', women, lists)).toBe(false)
    expect(linkIsOpen('/products/the-oxford-shirt#size', women, lists)).toBe(true)
    expect(linkIsOpen('/journal/how-a-shirt-should-fit', women, lists)).toBe(false)
    expect(linkIsOpen('/journal/caring-for-cotton-and-linen', women, lists)).toBe(true)
    expect(linkIsOpen('/fabrics/denim', women, lists)).toBe(false)
    expect(linkIsOpen('/fabrics/irish-linen', women, lists)).toBe(true)
    // Written pages, the shop's own pages, indexes and other sites are open.
    for (const href of ['/help/size-guide#shirts', '/journal', '/fabrics', '/credits', '/', 'https://wa.me/912240001234', 'mailto:care@stitchford.com']) {
      expect(linkIsOpen(href, women, lists), href).toBe(true)
    }
    // A list left out is not looked up.
    expect(linkIsOpen('/products/the-linen-shirt', women)).toBe(true)
  })

  it('opens everything while both sides are open', () => {
    expect(linkIsOpen('/men', both)).toBe(true)
    expect(linkIsOpen('/women/linen-shirts', both)).toBe(true)
    expect(linkIsOpen('/products/the-oxford-shirt', both, { products: new Set(['the-oxford-shirt']) })).toBe(true)
  })

  it('leaves an editor’s link to the closed side out of the home page’s picks (addressShown)', () => {
    const shown = { products: new Set(['the-oxford-shirt']), stories: new Set(['caring-for-cotton-and-linen']), sides: women.open }
    expect(addressShown('/men/new-in', shown)).toBe(false)
    expect(addressShown('/women/new-in', shown)).toBe(true)
    expect(addressShown('/products/the-linen-shirt', shown)).toBe(false)
    expect(addressShown('/journal/caring-for-cotton-and-linen', shown)).toBe(true)
    // Without the sides, every side counts as open (as before).
    expect(addressShown('/men/new-in', { products: shown.products, stories: shown.stories })).toBe(true)
  })
})

describe('words that name a side in a search (searchTerms, §8.1)', () => {
  it('keeps the query as typed while both sides are open', () => {
    expect(searchTerms('Women’s shirts', both)).toEqual({ text: 'Women’s shirts', everything: false })
    expect(searchTerms('  men  ', both)).toEqual({ text: 'men', everything: false })
  })

  it('leaves the accents out, and any other sign as it is typed', () => {
    expect(searchTerms('Écru shirts', both).text).toBe('Ecru shirts')
    expect(searchTerms('men’s piqué', men).text).toBe('pique')
    expect(searchTerms('100% नीला_\\', men).text).toBe('100% नीला_\\')
  })

  it('drops the open side’s words, in any case and with either apostrophe', () => {
    expect(searchTerms("women's shirts", women)).toEqual({ text: 'shirts', everything: false })
    expect(searchTerms('Women’s Shirts', women)).toEqual({ text: 'Shirts', everything: false })
    expect(searchTerms('womens linen shirt', women)).toEqual({ text: 'linen shirt', everything: false })
    expect(searchTerms('ladies oxford', women)).toEqual({ text: 'oxford', everything: false })
    expect(searchTerms("men's denim", men)).toEqual({ text: 'denim', everything: false })
    expect(searchTerms('gents shirt', men)).toEqual({ text: 'shirt', everything: false })
  })

  it('keeps the closed side’s words, so they find nothing', () => {
    expect(searchTerms("men's shirts", women)).toEqual({ text: "men's shirts", everything: false })
    expect(searchTerms('women’s shirts', men)).toEqual({ text: 'women’s shirts', everything: false })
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

describe('the 404 page (§10.3)', () => {
  // One 404 page in every state: /women addresses are unknown ones (STITCHFORD.md §3).
  const shown = [{ slug: 'new-in', name: 'New in' }, { slug: 'sale', name: 'Sale' }]
  it('offers New in, the first category with items, Track an order and customer care', () => {
    expect(notFoundLinks(men, shown, { name: 'Oxford shirts', slug: 'oxford-shirts' })).toEqual([
      { label: 'New in', href: '/men/new-in' },
      { label: 'Oxford shirts', href: '/men/oxford-shirts' },
      { label: 'Track an order', href: '/track' },
      { label: 'Contact customer care', href: '/help/contact' },
    ])
    expect(notFoundLinks(men, shown, null).map((l) => l.href)).toEqual(['/men/new-in', '/men/sale', '/track', '/help/contact'])
    // With both open (never, while women stays off) the links are still the men's.
    expect(notFoundLinks(both, shown, null).map((l) => l.href)).toEqual(['/men/new-in', '/men/sale', '/track', '/help/contact'])
    // A collection hidden from the shop is not offered, and a renamed one goes by its name.
    expect(notFoundLinks(men, [{ slug: 'new-in', name: 'Just arrived' }], null).map((l) => l.label)).toEqual(['Just arrived', 'Track an order', 'Contact customer care'])
    // No side words and no gift cards in any of them.
    for (const scope of [women, men, both]) {
      const links = notFoundLinks(scope, shown, null)
      expect(links).toHaveLength(4)
      expect(links.map((l) => l.label).join(' ')).not.toMatch(/women|men|gift/i)
    }
  })
})

describe('the breadcrumb’s first crumb (§3, §6, §7)', () => {
  it('reads Home, the home page at the bare address', () => {
    expect(breadcrumbRoot()).toEqual({ label: 'Home', href: '/' })
  })

  it('leads a product page to its collection under Men, a unisex piece too', () => {
    const oxford = { name: 'The Oxford Shirt', side: 'men' as const, category: { slug: 'oxford-shirts', name: 'Oxford shirts' } }
    const denim = { name: 'The Denim Shirt', side: 'unisex' as const, category: { slug: 'denim-shirts', name: 'Denim shirts' } }
    expect(productCrumbs(oxford)).toEqual([
      { label: 'Home', href: '/' },
      { label: 'Oxford shirts', href: '/men/oxford-shirts' },
      { label: 'The Oxford Shirt', href: undefined },
    ])
    expect(productCrumbs(oxford, both).map((c) => c.label)).toEqual(['Home', 'Oxford shirts', 'The Oxford Shirt'])
    expect(productCrumbs(denim, both).map((c) => c.href)).toEqual(['/', '/men/denim-shirts', undefined])
    expect(productCrumbs(denim, men)).toEqual([
      { label: 'Home', href: '/' },
      { label: 'Denim shirts', href: '/men/denim-shirts' },
      { label: 'The Denim Shirt', href: undefined },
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
    expect(justUnavailable('The Linen Shirt')).toBe('The Linen Shirt is no longer available, so it is not included in your total.')
  })

  it('names an item with its size when that alone is gone', () => {
    const line = { title: 'The Linen Shirt in White', sizeLabel: 'Size M (40)' }
    expect(goneItem(line)).toBe('The Linen Shirt in White')
    expect(goneItem({ ...line, sizeGone: true })).toBe('The Linen Shirt in White in size M (40)')
  })

  it('notes at checkout what it leaves out', () => {
    expect(notIncludedNote(['The Linen Shirt'])).toBe('Not included: the Linen Shirt, which is no longer available. It stays in your bag until you remove it.')
    expect(notIncludedNote(['The Linen Shirt', 'The Striped Cuban Shirt'])).toBe('Not included: the Linen Shirt and the Striped Cuban Shirt, which are no longer available. They stay in your bag until you remove them.')
  })

  it('refuses Pay with the new total, the amount kept apart for its price span', () => {
    const one = unavailableRefusal(['The Linen Shirt'], 6_850_000)
    expect(one.text).toBe('The Linen Shirt is no longer available, so it is not included in this order. Your total is now ₹68,500. You have not been charged. Please review your order and place it again.')
    expect(one.total).toBe(6_850_000)
    expect(`${one.lead}${one.tail}`).not.toMatch(/₹/)
    expect(unavailableRefusal(['The Linen Shirt', 'The Striped Cuban Shirt'], 6_850_000).text).toBe(
      'The Linen Shirt and the Striped Cuban Shirt are no longer available, so they are not included in this order. Your total is now ₹68,500. You have not been charged. Please review your order and place it again.',
    )
    expect(unavailableRefusal([], null).text).toBe('The items in your bag are no longer available, so your order could not be placed. You have not been charged. Please add other items to your bag to continue.')
    expect(unavailableRefusal([], null).total).toBeNull()
  })
})

describe('the default share image (§5.3, §17.5)', () => {
  // One share image: the shop sells men's clothing only (STITCHFORD.md §3), so it never follows the sides.
  it('is the brand’s share image (the wordmark and “Menswear, made in India”), not a photograph of a person', () => {
    const share = defaultShareImage()
    expect(share.src).toBe('/images/brand/share.png')
    expect(share.alt).toBe('The wordmark above the words “Menswear, made in India” on a pale grey-green background')
    expect(share.width).toBeGreaterThan(0)
    expect(share.height).toBeGreaterThan(0)
  })

  it('is the same in the site’s and a page’s metadata, and a page’s own photograph wins', () => {
    const imageOf = (m: ReturnType<typeof siteMetadata>) => {
      const images = m.openGraph?.images
      const first = Array.isArray(images) ? images[0] : images
      return typeof first === 'object' && first && 'url' in first ? String(first.url) : String(first)
    }
    expect(imageOf(siteMetadata({ store: startingSettings.store, description: 'd' }))).toContain('/images/brand/share.png')
    expect(imageOf(pageMetadata({ title: 'Track an order', description: 'd', path: '/track', store: startingSettings.store }))).toContain('/images/brand/share.png')
    const own = { src: '/images/editorial/folded-shirts-on-shelves.jpg', width: 1600, height: 2000, alt: 'Folded shirts stacked on wooden shelves' }
    expect(imageOf(pageMetadata({ title: 'A story', description: 'd', path: '/journal/x', store: startingSettings.store, image: own }))).toContain('folded-shirts-on-shelves')
    // Canonical addresses are the page's own.
    const a = pageMetadata({ title: 'Oxford shirts', description: 'd', path: '/men/oxford-shirts', store: startingSettings.store })
    expect(a.alternates?.canonical).toMatch(/\/men\/oxford-shirts$/)
  })
})
