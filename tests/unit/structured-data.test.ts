import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { JournalStory } from '@/content'
import { journalStories } from '@/content'
import { rupees } from '@/lib/money'
import { startingSettings as S } from '@/lib/site/starting-settings'
import {
  articleJsonLd,
  availabilityFor,
  breadcrumbJsonLd,
  faqJsonLd,
  organizationJsonLd,
  paiseToDecimal,
  parseOpeningHours,
  postalAddress,
  productJsonLd,
  returnPolicyNode,
  serializeJsonLd,
  siteJsonLd,
  stockUnits,
  websiteJsonLd,
  type ArticleLdInput,
  type ProductLdInput,
} from '@/lib/structured-data'
import type { ProductData } from '@/server/catalog'
import { JsonLd } from '@/ui/JsonLd'

beforeEach(() => vi.stubEnv('SITE_URL', 'https://www.stitchford.com'))
afterEach(() => vi.unstubAllEnvs())

const oxfordShirt: ProductLdInput = {
  slug: 'the-oxford-shirt',
  name: 'The Oxford Shirt',
  fabricLine: 'in Oxford cotton',
  summary: 'A classic button-down shirt in soft Oxford cotton, with a chest pocket and a curved hem.',
  side: 'women',
  price: rupees(68_500),
  priorPrice: null,
  rating: 48,
  reviewCount: 32,
  category: { name: 'Oxford shirts' },
  fabric: { name: 'Oxford cotton' },
  colours: [{ name: 'White' }, { name: 'Sky' }, { name: 'Pink' }],
  details: { styleCode: '0412-09', countryOfOrigin: 'India' },
  images: [
    { src: '/images/products/oxford-shirt/2-front.jpg', role: 'gallery' },
    { src: '/images/products/oxford-shirt/1-full-length.jpg', role: 'main' },
    { src: '/images/products/oxford-shirt/flat.svg', role: 'flat' },
  ],
}

/** Reads a nested field from a builder's output without fighting the loose node type. */
const get = (value: unknown, ...keys: (string | number)[]): unknown =>
  keys.reduce<unknown>((v, k) => (v as Record<string | number, unknown> | undefined)?.[k], value)

describe('serializeJsonLd', () => {
  it('escapes characters that could end the script element', () => {
    const json = serializeJsonLd(
      productJsonLd({ ...oxfordShirt, summary: 'Cotton </script><script>alert(1)</script> & <!-- more' }, S),
    )
    expect(json).not.toMatch(/[<>]/)
    expect(json).not.toContain('&')
    expect(json).toContain('\\u003c/script\\u003e')
    expect(json).toContain('\\u0026')
  })
  it('round-trips to the same value', () => {
    const doc = productJsonLd({ ...oxfordShirt, summary: 'Line one\u2028line two <b>&</b>' }, S)
    expect(JSON.parse(serializeJsonLd(doc))).toEqual(JSON.parse(JSON.stringify(doc)))
    expect(serializeJsonLd(doc)).not.toContain('\u2028')
  })
})

describe('<JsonLd>', () => {
  it('renders one script element whose text cannot close it early', () => {
    const html = renderToStaticMarkup(
      h(JsonLd, { data: productJsonLd({ ...oxfordShirt, name: 'Shirt</script><script>alert(1)</script>' }, S), id: 'product-ld' }),
    )
    expect(html.startsWith('<script id="product-ld" type="application/ld+json">')).toBe(true)
    expect(html.match(/<\/script>/g)).toHaveLength(1)
    expect(html).not.toContain('<script>alert')
    const json = html.replace(/^<script[^>]*>/, '').replace(/<\/script>$/, '')
    expect(JSON.parse(json)).toMatchObject({ '@type': 'Product', name: 'Shirt</script><script>alert(1)</script>' })
  })
})

describe('inputs', () => {
  it('accepts the catalogue product and the journal story as they are', () => {
    // Compile-time checks: wave 3 passes getProduct() and getStory() results straight in.
    const fromCatalogue = (p: ProductData): ProductLdInput => p
    const fromJournal = (s: JournalStory): ArticleLdInput => s
    expect(typeof fromCatalogue).toBe('function')
    expect(typeof fromJournal).toBe('function')
  })
})

describe('helpers', () => {
  it('writes paise as a decimal rupee string', () => {
    expect(paiseToDecimal(rupees(68_500))).toBe('68500.00')
    expect(paiseToDecimal(12_345_50)).toBe('12345.50')
    expect(paiseToDecimal(5)).toBe('0.05')
    expect(paiseToDecimal(0)).toBe('0.00')
    expect(paiseToDecimal(-1_50)).toBe('-1.50')
    expect(() => paiseToDecimal(1.5)).toThrow()
  })
  it('maps stock to availability', () => {
    expect(availabilityFor(0, 3)).toBe('OutOfStock')
    expect(availabilityFor(-2, 3)).toBe('OutOfStock')
    expect(availabilityFor(1, 3)).toBe('LimitedAvailability')
    expect(availabilityFor(3, 3)).toBe('LimitedAvailability')
    expect(availabilityFor(4, 3)).toBe('InStock')
  })
  it('totals stock from a count or a map of variants', () => {
    expect(stockUnits(7)).toBe(7)
    expect(stockUnits({ 11: 2, 12: 0, 13: 3 })).toBe(5)
    expect(stockUnits({ 11: -1, 12: 1 })).toBe(1)
  })
  it('reads opening hours from the house-style sentence', () => {
    expect(parseOpeningHours('Monday to Saturday, 10 am to 7 pm IST')).toEqual({
      dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
      opens: '10:00',
      closes: '19:00',
    })
    expect(parseOpeningHours('Saturday to Monday, 9.30 am to 12 noon')).toEqual({
      dayOfWeek: ['Saturday', 'Sunday', 'Monday'],
      opens: '09:30',
      closes: '12:00',
    })
    expect(parseOpeningHours('Every day, all day')).toBeNull()
  })
  it('splits an Indian address into its parts', () => {
    expect(postalAddress('14 Rampart Row, Kala Ghoda, Mumbai, Maharashtra 400001')).toEqual({
      '@type': 'PostalAddress',
      streetAddress: '14 Rampart Row, Kala Ghoda',
      addressLocality: 'Mumbai',
      addressRegion: 'Maharashtra',
      postalCode: '400001',
      addressCountry: 'IN',
    })
    expect(postalAddress('Kala Ghoda, Mumbai')).toEqual({
      '@type': 'PostalAddress',
      streetAddress: 'Kala Ghoda, Mumbai',
      addressCountry: 'IN',
    })
  })
})

describe('organisation and website', () => {
  it('describes the business with Indian contact routes and legal details', () => {
    const org = organizationJsonLd(S)
    expect(org).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'Organization',
      '@id': 'https://www.stitchford.com/#organization',
      name: 'Stitchford',
      legalName: 'Stitchford Clothing Private Limited',
      url: 'https://www.stitchford.com/',
      taxID: '27ABCDE1234F1Z5',
      address: { addressLocality: 'Mumbai', postalCode: '400001', addressCountry: 'IN' },
    })
    expect(get(org, 'contactPoint', 0)).toMatchObject({
      '@type': 'ContactPoint',
      contactType: 'customer service',
      telephone: '+91 22 6900 0418',
      areaServed: 'IN',
      hoursAvailable: { '@type': 'OpeningHoursSpecification', opens: '10:00', closes: '19:00' },
    })
    expect(get(org, 'contactPoint', 1)).toMatchObject({ contactType: 'grievance officer', name: 'Rohan Desai' })
  })
  it('names the store’s own logo and its pages on social media, once there are any', () => {
    expect(organizationJsonLd(S)).not.toHaveProperty('logo')
    expect(organizationJsonLd(S)).not.toHaveProperty('sameAs')
    const social = [{ service: 'instagram' as const, name: '', href: 'https://www.instagram.com/stitchford' }]
    const own = { ...S, store: { ...S.store, logo: { src: '/uploads/brand/logo-1.png', width: 600, height: 100 } }, menus: { ...S.menus, social } }
    expect(organizationJsonLd(own)).toMatchObject({ logo: 'https://www.stitchford.com/uploads/brand/logo-1.png', sameAs: ['https://www.instagram.com/stitchford'] })
  })
  it('offers the site search as a SearchAction', () => {
    const site = websiteJsonLd(S)
    expect(site).toMatchObject({
      '@type': 'WebSite',
      url: 'https://www.stitchford.com/',
      publisher: { '@id': 'https://www.stitchford.com/#organization' },
      potentialAction: {
        '@type': 'SearchAction',
        target: { '@type': 'EntryPoint', urlTemplate: 'https://www.stitchford.com/search?q={search_term_string}' },
        'query-input': 'required name=search_term_string',
      },
    })
  })
  it('puts both in one graph for the layout', () => {
    const graph = get(siteJsonLd(S), '@graph') as { '@type': string }[]
    expect(graph.map((n) => n['@type'])).toEqual(['Organization', 'WebSite'])
  })
})

describe('productJsonLd', () => {
  it('describes the product and its offer in rupees', () => {
    const doc = productJsonLd(oxfordShirt, S, { stock: 18 })
    expect(doc).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: 'The Oxford Shirt',
      url: 'https://www.stitchford.com/products/the-oxford-shirt',
      sku: '0412-09',
      brand: { '@type': 'Brand', name: 'Stitchford' },
      material: 'Oxford cotton',
      color: 'White, Sky, Pink',
      countryOfOrigin: { '@type': 'Country', name: 'India' },
      audience: { suggestedGender: 'female' },
      offers: {
        '@type': 'Offer',
        url: 'https://www.stitchford.com/products/the-oxford-shirt',
        priceCurrency: 'INR',
        price: '68500.00',
        availability: 'https://schema.org/InStock',
        itemCondition: 'https://schema.org/NewCondition',
        seller: { '@type': 'Organization', '@id': 'https://www.stitchford.com/#organization', name: 'Stitchford' },
        hasMerchantReturnPolicy: { merchantReturnDays: 15, returnFees: 'https://schema.org/FreeReturn' },
        // Free standard delivery at ₹999 or more (STITCHFORD.md §5).
        shippingDetails: { shippingRate: { value: '0.00', currency: 'INR' } },
      },
    })
    // One shirt below the threshold carries the standard fee.
    expect(get(productJsonLd({ ...oxfordShirt, price: 699_00, priorPrice: null }, S), 'offers', 'shippingDetails')).toMatchObject({
      shippingRate: { value: '79.00', currency: 'INR' },
      deliveryTime: { handlingTime: { minValue: 1, maxValue: 1 } },
    })
    expect(get(doc, 'offers', 'priceSpecification')).toEqual([
      { '@type': 'UnitPriceSpecification', price: '68500.00', priceCurrency: 'INR', valueAddedTaxIncluded: true },
    ])
  })
  it('says what a return costs and who sends it, as the shop does it', () => {
    const policy = (change: Partial<typeof S.policies>) => returnPolicyNode({ policies: { ...S.policies, ...change } })
    const free = 'https://schema.org/FreeReturn'
    expect(policy({})).toMatchObject({ returnMethod: 'https://schema.org/ReturnByMail', returnFees: free, description: 'Free returns within 15 days, with doorstep pickup.' })
    expect(policy({ returnFee: 99_00 })).toMatchObject({
      returnFees: 'https://schema.org/ReturnShippingFees',
      returnShippingFeesAmount: { value: '99.00', currency: 'INR' },
      itemDefectReturnFees: free,
    })
    // The customer pays the courier first, so the return is theirs to pay for, whatever the shop repays afterwards.
    const sent = policy({ returnsBy: 'customer', returnFee: 99_00 })
    expect(sent).toMatchObject({
      returnFees: 'https://schema.org/ReturnFeesCustomerResponsibility',
      returnLabelSource: 'https://schema.org/ReturnLabelCustomerResponsibility',
      restockingFee: { value: '99.00', currency: 'INR' },
      itemDefectReturnFees: free,
      description: expect.stringMatching(/^Returns within 15 days for a fee of ₹99\. You will need to send the parcel to us by tracked courier, and we will reimburse the courier charge, up to ₹500\./),
    })
    expect(sent.returnShippingFeesAmount).toBeUndefined()
    expect(policy({ returnsBy: 'customer' }).restockingFee).toBeUndefined()
    expect(returnPolicyNode(S, { exchangeOnly: true })).toEqual({ '@type': 'MerchantReturnPolicy', applicableCountry: 'IN', returnPolicyCategory: 'https://schema.org/MerchantReturnNotPermitted' })
  })
  it('lists photographs only, main image first, as absolute URLs', () => {
    expect(get(productJsonLd(oxfordShirt, S), 'image')).toEqual([
      'https://www.stitchford.com/images/products/oxford-shirt/1-full-length.jpg',
      'https://www.stitchford.com/images/products/oxford-shirt/2-front.jpg',
    ])
  })
  it('includes the rating out of five when there are reviews', () => {
    expect(get(productJsonLd(oxfordShirt, S), 'aggregateRating')).toEqual({
      '@type': 'AggregateRating',
      ratingValue: '4.8',
      bestRating: '5',
      worstRating: '1',
      reviewCount: 32,
    })
    expect(get(productJsonLd({ ...oxfordShirt, rating: null, reviewCount: 0 }, S), 'aggregateRating')).toBeUndefined()
    expect(get(productJsonLd({ ...oxfordShirt, rating: 45, reviewCount: 0 }, S), 'aggregateRating')).toBeUndefined()
  })
  it('lists the published reviews the page shows, signed as the page signs them', () => {
    const reviews = [
      { rating: 5, title: 'Keeps its shape', body: 'The collar stays neat after several washes.', name: 'Meera I.', writtenAt: new Date('2026-11-02T04:30:00Z') },
      { rating: 3, title: null, body: 'Comfortable, but one button was loose.', name: 'Rohan D.', writtenAt: new Date('2026-10-02T04:30:00Z') },
    ]
    expect(get(productJsonLd(oxfordShirt, S, { reviews }), 'review')).toEqual([
      {
        '@type': 'Review',
        reviewRating: { '@type': 'Rating', ratingValue: '5', bestRating: '5', worstRating: '1' },
        author: { '@type': 'Person', name: 'Meera I.' },
        datePublished: '2026-11-02T04:30:00.000Z',
        name: 'Keeps its shape',
        reviewBody: 'The collar stays neat after several washes.',
      },
      {
        '@type': 'Review',
        reviewRating: { '@type': 'Rating', ratingValue: '3', bestRating: '5', worstRating: '1' },
        author: { '@type': 'Person', name: 'Rohan D.' },
        datePublished: '2026-10-02T04:30:00.000Z',
        reviewBody: 'Comfortable, but one button was loose.',
      },
    ])
    expect(get(productJsonLd(oxfordShirt, S), 'review')).toBeUndefined()
    // Without an average there is nothing to claim, whatever is passed.
    expect(get(productJsonLd({ ...oxfordShirt, rating: null, reviewCount: 0 }, S, { reviews }), 'review')).toBeUndefined()
  })
  it('follows live stock for availability', () => {
    expect(get(productJsonLd(oxfordShirt, S, { stock: { 1: 0, 2: 0 } }), 'offers', 'availability')).toBe('https://schema.org/OutOfStock')
    expect(get(productJsonLd(oxfordShirt, S, { stock: { 1: 2, 2: 0 } }), 'offers', 'availability')).toBe(
      'https://schema.org/LimitedAvailability',
    )
    expect(get(productJsonLd(oxfordShirt, S), 'offers', 'availability')).toBeUndefined()
  })
  it('shows the sale price with the earlier price struck through', () => {
    const doc = productJsonLd({ ...oxfordShirt, price: rupees(47_950), priorPrice: rupees(68_500) }, S)
    expect(get(doc, 'offers', 'price')).toBe('47950.00')
    expect(get(doc, 'offers', 'priceSpecification', 1)).toEqual({
      '@type': 'UnitPriceSpecification',
      priceType: 'https://schema.org/StrikethroughPrice',
      price: '68500.00',
      priceCurrency: 'INR',
      valueAddedTaxIncluded: true,
    })
  })
  it('marks men’s and unisex pieces', () => {
    expect(get(productJsonLd({ ...oxfordShirt, side: 'men' }, S), 'audience', 'suggestedGender')).toBe('male')
    expect(get(productJsonLd({ ...oxfordShirt, side: 'unisex' }, S), 'audience', 'suggestedGender')).toBe('unisex')
  })
})

describe('breadcrumbJsonLd', () => {
  it('numbers the trail and links every step that has a page', () => {
    const doc = breadcrumbJsonLd([
      { label: 'Women', href: '/women' },
      { label: 'Oxford shirts', href: '/men/oxford-shirts' },
      { label: 'The Oxford Shirt' },
    ])
    expect(get(doc, 'itemListElement')).toEqual([
      { '@type': 'ListItem', position: 1, name: 'Women', item: 'https://www.stitchford.com/women' },
      { '@type': 'ListItem', position: 2, name: 'Oxford shirts', item: 'https://www.stitchford.com/men/oxford-shirts' },
      { '@type': 'ListItem', position: 3, name: 'The Oxford Shirt', item: undefined },
    ])
  })
})

describe('articleJsonLd', () => {
  it('describes a journal story', () => {
    const story = journalStories.find((s) => s.slug === 'how-a-shirt-should-fit')!
    const doc = articleJsonLd(story)
    expect(doc).toMatchObject({
      '@type': 'Article',
      headline: story.title,
      url: `https://www.stitchford.com${story.href}`,
      mainEntityOfPage: { '@type': 'WebPage', '@id': `https://www.stitchford.com${story.href}` },
      image: [`https://www.stitchford.com${story.hero.src}`],
      datePublished: story.date,
      dateModified: story.date,
      author: [{ '@type': 'Person', name: story.author }],
      publisher: { '@id': 'https://www.stitchford.com/#organization' },
      articleSection: story.category,
    })
  })
  it('keeps headlines within 110 characters', () => {
    const doc = articleJsonLd({
      href: '/journal/long',
      title: 'A'.repeat(140),
      description: 'Long.',
      date: '2026-10-16',
      author: 'Meera Iyer',
      hero: { src: '/images/editorial/fastening-a-shirt-cuff.jpg' },
    })
    expect((get(doc, 'headline') as string).length).toBeLessThanOrEqual(110)
  })
})

describe('faqJsonLd', () => {
  it('pairs questions with answers', () => {
    expect(get(faqJsonLd([{ question: 'Is delivery free?', answer: 'Standard delivery is free across India.' }]), 'mainEntity')).toEqual([
      {
        '@type': 'Question',
        name: 'Is delivery free?',
        acceptedAnswer: { '@type': 'Answer', text: 'Standard delivery is free across India.' },
      },
    ])
  })
})
