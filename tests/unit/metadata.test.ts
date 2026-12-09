import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_SITE_URL,
  absoluteUrl,
  canonicalPath,
  canonicalUrl,
  defaultShareImage,
  openGraphImage,
  pageMetadata,
  pageTitle,
  siteMetadata,
  siteUrl,
  titleTemplate,
} from '@/lib/metadata'

beforeEach(() => vi.stubEnv('SITE_URL', 'https://www.tenter.in'))
afterEach(() => vi.unstubAllEnvs())

describe('siteUrl', () => {
  it('reads SITE_URL without a trailing slash', () => {
    vi.stubEnv('SITE_URL', 'https://www.tenter.in/')
    expect(siteUrl()).toBe('https://www.tenter.in')
  })
  it('keeps a base path', () => {
    vi.stubEnv('SITE_URL', 'https://shop.example.in/tenter/')
    expect(siteUrl()).toBe('https://shop.example.in/tenter')
  })
  it('falls back to localhost when unset or not a web address', () => {
    vi.stubEnv('SITE_URL', '')
    expect(siteUrl()).toBe(DEFAULT_SITE_URL)
    vi.stubEnv('SITE_URL', 'not a url')
    expect(siteUrl()).toBe(DEFAULT_SITE_URL)
    vi.stubEnv('SITE_URL', 'ftp://tenter.in')
    expect(siteUrl()).toBe(DEFAULT_SITE_URL)
  })
})

describe('absoluteUrl and canonical URLs', () => {
  it('joins site paths onto the site address', () => {
    expect(absoluteUrl('/women/coats-jackets')).toBe('https://www.tenter.in/women/coats-jackets')
    expect(absoluteUrl('fabrics')).toBe('https://www.tenter.in/fabrics')
    expect(absoluteUrl('/')).toBe('https://www.tenter.in/')
    expect(absoluteUrl()).toBe('https://www.tenter.in/')
  })
  it('leaves absolute addresses alone', () => {
    expect(absoluteUrl('https://wa.me/912269000418')).toBe('https://wa.me/912269000418')
  })
  it('drops query strings, fragments, repeated and trailing slashes', () => {
    expect(canonicalPath('/women/coats-jackets/?sort=new&size=S#grid')).toBe('/women/coats-jackets')
    expect(canonicalPath('//products//the-ink-coat/')).toBe('/products/the-ink-coat')
    expect(canonicalPath('/?side=men')).toBe('/')
    expect(canonicalPath('journal')).toBe('/journal')
    expect(canonicalUrl('/products/the-ink-coat?colour=loden')).toBe('https://www.tenter.in/products/the-ink-coat')
  })
})

describe('pageTitle', () => {
  it('adds the store name with the house separator', () => {
    expect(pageTitle('Page not found', 'Tenter')).toBe('Page not found | Tenter')
    expect(titleTemplate('Tenter')).toBe('%s | Tenter')
    // The store's name is a live setting (Settings, Store details).
    expect(pageTitle('Page not found', 'Loom & Co')).toBe('Page not found | Loom & Co')
    expect(titleTemplate('Loom & Co')).toBe('%s | Loom & Co')
  })
  it('returns the store name alone without a title', () => {
    expect(pageTitle(undefined, 'Tenter')).toBe('Tenter')
    expect(pageTitle('  ', 'Tenter')).toBe('Tenter')
    expect(pageTitle('Tenter', 'Tenter')).toBe('Tenter')
  })
})

describe('share images', () => {
  it('defaults to the campaign photograph with its real dimensions', () => {
    const image = defaultShareImage()
    expect(image.src).toBe('/images/editorial/women-hero-fog.jpg')
    expect(image.width).toBeGreaterThan(1000)
    expect(image.height).toBeGreaterThan(600)
    expect(image.alt.length).toBeGreaterThan(20)
    expect(openGraphImage()).toMatchObject({ url: 'https://www.tenter.in/images/editorial/women-hero-fog.jpg' })
  })
})

describe('pageMetadata', () => {
  it('sets the canonical link, Open Graph and Twitter card', () => {
    const m = pageMetadata({
      title: "Women's coats & jackets",
      description: 'Wool, loden and cotton coats, cut and sewn in Portugal and finished by hand.',
      path: '/women/coats-jackets?sort=new',
      siteName: 'Tenter',
    })
    expect(m.title).toBe("Women's coats & jackets")
    expect(m.alternates?.canonical).toBe('https://www.tenter.in/women/coats-jackets')
    expect(m.openGraph).toMatchObject({
      type: 'website',
      url: 'https://www.tenter.in/women/coats-jackets',
      siteName: 'Tenter',
      locale: 'en_IN',
      images: [{ url: 'https://www.tenter.in/images/editorial/women-hero-fog.jpg' }],
    })
    expect(m.twitter).toMatchObject({ card: 'summary_large_image' })
    expect(m.robots).toBeUndefined()
  })
  it('uses the page photograph when given', () => {
    const m = pageMetadata({
      title: 'The Ink Coat in double-faced wool',
      description: 'A long, single-breasted coat in double-faced wool.',
      path: '/products/the-ink-coat',
      image: { src: '/images/products/ink-coat/1-full-length.jpg', width: 1200, height: 1800, alt: 'The Ink Coat, full length' },
      siteName: 'Tenter',
    })
    expect(m.openGraph).toMatchObject({
      images: [{ url: 'https://www.tenter.in/images/products/ink-coat/1-full-length.jpg', width: 1200, height: 1800 }],
    })
  })
  it('describes journal stories as articles', () => {
    const m = pageMetadata({
      title: 'Notes from the cutting table',
      description: 'Making the Reading Coat.',
      path: '/journal/making-the-reading-coat',
      type: 'article',
      article: { publishedTime: '2026-10-16', authors: ['Meera Iyer'], section: 'Making' },
      siteName: 'Loom & Co',
    })
    expect(m.openGraph).toMatchObject({ type: 'article', publishedTime: '2026-10-16', authors: ['Meera Iyer'], section: 'Making', siteName: 'Loom & Co' })
  })
  it('keeps private pages out of search results', () => {
    const m = pageMetadata({ title: 'Checkout', description: 'Checkout.', path: '/checkout', noIndex: true, siteName: 'Tenter' })
    expect(m.robots).toEqual({ index: false, follow: true })
  })
})

describe('siteMetadata', () => {
  it('gives the layout a title template, base URL and share image', () => {
    const m = siteMetadata({ name: 'Tenter', description: 'Coats, knitwear and tailoring.', title: 'Tenter: coats, knitwear and tailoring' })
    expect(m.metadataBase?.toString()).toBe('https://www.tenter.in/')
    expect(m.title).toEqual({ default: 'Tenter: coats, knitwear and tailoring', template: '%s | Tenter' })
    expect(m.openGraph).toMatchObject({ siteName: 'Tenter', locale: 'en_IN', images: [{ width: expect.any(Number) }] })
    expect(m.description).toBe('Coats, knitwear and tailoring.')
  })
  it('follows the store’s name, and titles a page without its own with the name alone by default', () => {
    const m = siteMetadata({ name: 'Loom & Co', description: 'Shirts made in Kerala, finished by hand.' })
    expect(m.title).toEqual({ default: 'Loom & Co', template: '%s | Loom & Co' })
    expect(m.applicationName).toBe('Loom & Co')
    expect(m.openGraph).toMatchObject({ siteName: 'Loom & Co', title: 'Loom & Co' })
  })
})
