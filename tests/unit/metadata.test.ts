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
  webManifest,
} from '@/lib/metadata'

beforeEach(() => vi.stubEnv('SITE_URL', 'https://www.monocuff.com'))
afterEach(() => vi.unstubAllEnvs())

describe('siteUrl', () => {
  it('reads SITE_URL without a trailing slash', () => {
    vi.stubEnv('SITE_URL', 'https://www.monocuff.com/')
    expect(siteUrl()).toBe('https://www.monocuff.com')
  })
  it('keeps a base path', () => {
    vi.stubEnv('SITE_URL', 'https://shop.example.in/monocuff/')
    expect(siteUrl()).toBe('https://shop.example.in/monocuff')
  })
  it('falls back to localhost when unset or not a web address', () => {
    vi.stubEnv('SITE_URL', '')
    expect(siteUrl()).toBe(DEFAULT_SITE_URL)
    vi.stubEnv('SITE_URL', 'not a url')
    expect(siteUrl()).toBe(DEFAULT_SITE_URL)
    vi.stubEnv('SITE_URL', 'ftp://monocuff.com')
    expect(siteUrl()).toBe(DEFAULT_SITE_URL)
  })
})

describe('absoluteUrl and canonical URLs', () => {
  it('joins site paths onto the site address', () => {
    expect(absoluteUrl('/women/coats-jackets')).toBe('https://www.monocuff.com/women/coats-jackets')
    expect(absoluteUrl('fabrics')).toBe('https://www.monocuff.com/fabrics')
    expect(absoluteUrl('/')).toBe('https://www.monocuff.com/')
    expect(absoluteUrl()).toBe('https://www.monocuff.com/')
  })
  it('leaves absolute addresses alone', () => {
    expect(absoluteUrl('https://wa.me/912269000418')).toBe('https://wa.me/912269000418')
  })
  it('drops query strings, fragments, repeated and trailing slashes', () => {
    expect(canonicalPath('/women/coats-jackets/?sort=new&size=S#grid')).toBe('/women/coats-jackets')
    expect(canonicalPath('//products//the-oxford-shirt/')).toBe('/products/the-oxford-shirt')
    expect(canonicalPath('/?side=men')).toBe('/')
    expect(canonicalPath('journal')).toBe('/journal')
    expect(canonicalUrl('/products/the-oxford-shirt?colour=loden')).toBe('https://www.monocuff.com/products/the-oxford-shirt')
  })
})

describe('pageTitle', () => {
  it('adds the store name with the house separator', () => {
    expect(pageTitle('Page not found', 'monocuff')).toBe('Page not found | monocuff')
    expect(titleTemplate('monocuff')).toBe('%s | monocuff')
    // The store's name is a live setting (Settings, Store details).
    expect(pageTitle('Page not found', 'Loom & Co')).toBe('Page not found | Loom & Co')
    expect(titleTemplate('Loom & Co')).toBe('%s | Loom & Co')
  })
  it('returns the store name alone without a title', () => {
    expect(pageTitle(undefined, 'monocuff')).toBe('monocuff')
    expect(pageTitle('  ', 'monocuff')).toBe('monocuff')
    expect(pageTitle('monocuff', 'monocuff')).toBe('monocuff')
  })
})

describe('share images', () => {
  it('defaults to the brand’s share image, the wordmark and “We only make shirts.”, at the size link previews ask for', () => {
    const image = defaultShareImage()
    expect(image.src).toBe('/images/brand/share.png')
    expect([image.width, image.height]).toEqual([1200, 630])
    expect(image.alt).toMatch(/^The wordmark above the words “We only make shirts\.”/)
    expect(openGraphImage()).toMatchObject({ url: 'https://www.monocuff.com/images/brand/share.png', width: 1200, height: 630 })
  })
})

describe('the web app manifest', () => {
  it('names the store, opens at the home page in the page ground’s colour, with the mark as its icons', () => {
    const m = webManifest({ name: 'monocuff', description: 'Men’s shirts in oxford, linen, poplin and denim.', colour: '#eef0ee' })
    expect(m).toMatchObject({ id: '/', name: 'monocuff', short_name: 'monocuff', start_url: '/', scope: '/', lang: 'en-IN', theme_color: '#eef0ee', background_color: '#eef0ee' })
    expect(m.description).toBe('Men’s shirts in oxford, linen, poplin and denim.')
    expect(m.icons?.map((icon) => [icon.sizes, icon.purpose])).toEqual([
      ['192x192', 'any'],
      ['512x512', 'any'],
      ['512x512', 'maskable'],
    ])
    for (const icon of m.icons ?? []) expect(icon.src).toMatch(/^\/images\/brand\/icon-[\w-]+\.png$/)
  })
})

describe('pageMetadata', () => {
  it('sets the canonical link, Open Graph and Twitter card', () => {
    const m = pageMetadata({
      title: 'Oxford shirts',
      description: 'Oxford cotton shirts for men, cut and sewn in Bengaluru, in sizes S to 3XL.',
      path: '/men/oxford-shirts?sort=new',
      siteName: 'monocuff',
    })
    expect(m.title).toBe('Oxford shirts')
    expect(m.alternates?.canonical).toBe('https://www.monocuff.com/men/oxford-shirts')
    expect(m.openGraph).toMatchObject({
      type: 'website',
      url: 'https://www.monocuff.com/men/oxford-shirts',
      siteName: 'monocuff',
      locale: 'en_IN',
      images: [{ url: 'https://www.monocuff.com/images/brand/share.png' }],
    })
    expect(m.twitter).toMatchObject({ card: 'summary_large_image' })
    expect(m.robots).toBeUndefined()
  })
  it('uses the page photograph when given', () => {
    const m = pageMetadata({
      title: 'The Oxford Shirt in double-faced wool',
      description: 'A long, single-breasted coat in double-faced wool.',
      path: '/products/the-oxford-shirt',
      image: { src: '/images/products/oxford-shirt/1-full-length.jpg', width: 1200, height: 1800, alt: 'The Oxford Shirt, full length' },
      siteName: 'monocuff',
    })
    expect(m.openGraph).toMatchObject({
      images: [{ url: 'https://www.monocuff.com/images/products/oxford-shirt/1-full-length.jpg', width: 1200, height: 1800 }],
    })
  })
  it('describes journal stories as articles', () => {
    const m = pageMetadata({
      title: 'Notes from the cutting table',
      description: 'Making the Linen Shirt.',
      path: '/journal/how-a-shirt-should-fit',
      type: 'article',
      article: { publishedTime: '2026-10-16', authors: ['Meera Iyer'], section: 'Making' },
      siteName: 'Loom & Co',
    })
    expect(m.openGraph).toMatchObject({ type: 'article', publishedTime: '2026-10-16', authors: ['Meera Iyer'], section: 'Making', siteName: 'Loom & Co' })
  })
  it('keeps private pages out of search results', () => {
    const m = pageMetadata({ title: 'Checkout', description: 'Checkout.', path: '/checkout', noIndex: true, siteName: 'monocuff' })
    expect(m.robots).toEqual({ index: false, follow: true })
  })
})

describe('siteMetadata', () => {
  it('gives the layout a title template, base URL and share image', () => {
    const m = siteMetadata({ name: 'monocuff', description: 'Men’s shirts in oxford, linen, poplin and denim.', title: 'monocuff: men’s shirts' })
    expect(m.metadataBase?.toString()).toBe('https://www.monocuff.com/')
    expect(m.title).toEqual({ default: 'monocuff: men’s shirts', template: '%s | monocuff' })
    expect(m.openGraph).toMatchObject({ siteName: 'monocuff', locale: 'en_IN', images: [{ width: expect.any(Number) }] })
    expect(m.description).toBe('Men’s shirts in oxford, linen, poplin and denim.')
  })
  it('follows the store’s name, and titles a page without its own with the name alone by default', () => {
    const m = siteMetadata({ name: 'Loom & Co', description: 'Shirts made in Kerala, finished by hand.' })
    expect(m.title).toEqual({ default: 'Loom & Co', template: '%s | Loom & Co' })
    expect(m.applicationName).toBe('Loom & Co')
    expect(m.openGraph).toMatchObject({ siteName: 'Loom & Co', title: 'Loom & Co' })
  })
})
