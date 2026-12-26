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
import { startingSettings } from '@/lib/site/starting-settings'
import nextConfig from '../../next.config'

/** What pages state of the store: its name, with the drawn icon and share image. */
const STORE = startingSettings.store

beforeEach(() => vi.stubEnv('SITE_URL', 'https://www.stitchford.com'))
afterEach(() => vi.unstubAllEnvs())

describe('siteUrl', () => {
  it('reads SITE_URL without a trailing slash', () => {
    vi.stubEnv('SITE_URL', 'https://www.stitchford.com/')
    expect(siteUrl()).toBe('https://www.stitchford.com')
  })
  it('keeps a base path', () => {
    vi.stubEnv('SITE_URL', 'https://shop.example.in/stitchford/')
    expect(siteUrl()).toBe('https://shop.example.in/stitchford')
  })
  it('falls back to localhost when unset or not a web address', () => {
    vi.stubEnv('SITE_URL', '')
    expect(siteUrl()).toBe(DEFAULT_SITE_URL)
    vi.stubEnv('SITE_URL', 'not a url')
    expect(siteUrl()).toBe(DEFAULT_SITE_URL)
    vi.stubEnv('SITE_URL', 'ftp://stitchford.com')
    expect(siteUrl()).toBe(DEFAULT_SITE_URL)
  })
})

describe('absoluteUrl and canonical URLs', () => {
  it('joins site paths onto the site address', () => {
    expect(absoluteUrl('/men/oxford-shirts')).toBe('https://www.stitchford.com/men/oxford-shirts')
    expect(absoluteUrl('fabrics')).toBe('https://www.stitchford.com/fabrics')
    expect(absoluteUrl('/')).toBe('https://www.stitchford.com/')
    expect(absoluteUrl()).toBe('https://www.stitchford.com/')
  })
  it('leaves absolute addresses alone', () => {
    expect(absoluteUrl('https://wa.me/912269000418')).toBe('https://wa.me/912269000418')
  })
  it('drops query strings, fragments, repeated and trailing slashes', () => {
    expect(canonicalPath('/men/oxford-shirts/?sort=new&size=S#grid')).toBe('/men/oxford-shirts')
    expect(canonicalPath('//products//the-oxford-shirt/')).toBe('/products/the-oxford-shirt')
    expect(canonicalPath('/?side=men')).toBe('/')
    expect(canonicalPath('journal')).toBe('/journal')
    expect(canonicalUrl('/products/the-oxford-shirt?colour=sky')).toBe('https://www.stitchford.com/products/the-oxford-shirt')
  })
})

describe('pageTitle', () => {
  it('adds the store name with the house separator', () => {
    expect(pageTitle('Page not found', 'Stitchford')).toBe('Page not found | Stitchford')
    expect(titleTemplate('Stitchford')).toBe('%s | Stitchford')
    // The store's name is a live setting (Settings, Store details).
    expect(pageTitle('Page not found', 'Loom & Co')).toBe('Page not found | Loom & Co')
    expect(titleTemplate('Loom & Co')).toBe('%s | Loom & Co')
  })
  it('returns the store name alone without a title', () => {
    expect(pageTitle(undefined, 'Stitchford')).toBe('Stitchford')
    expect(pageTitle('  ', 'Stitchford')).toBe('Stitchford')
    expect(pageTitle('Stitchford', 'Stitchford')).toBe('Stitchford')
  })
})

describe('share images', () => {
  it('defaults to the brand’s share image, the wordmark and “Menswear, made in India”, at the size link previews ask for', () => {
    const image = defaultShareImage()
    expect(image.src).toBe('/images/brand/share.png')
    expect([image.width, image.height]).toEqual([1200, 630])
    expect(image.alt).toMatch(/^The wordmark above the words “Menswear, made in India”/)
    expect(openGraphImage()).toMatchObject({ url: 'https://www.stitchford.com/images/brand/share.png', width: 1200, height: 630 })
  })
})

describe('the web app manifest', () => {
  it('names the store, opens at the home page in the page ground’s colour, with the mark as its icons', () => {
    const m = webManifest({ store: STORE, description: 'Men’s shirts in oxford, linen, poplin and denim.', colour: '#eef0ee' })
    expect(m).toMatchObject({ id: '/', name: 'Stitchford', short_name: 'Stitchford', start_url: '/', scope: '/', lang: 'en-IN', theme_color: '#eef0ee', background_color: '#eef0ee' })
    expect(m.description).toBe('Men’s shirts in oxford, linen, poplin and denim.')
    expect(m.icons?.map((icon) => [icon.sizes, icon.purpose])).toEqual([
      ['192x192', 'any'],
      ['512x512', 'any'],
      ['512x512', 'maskable'],
    ])
    for (const icon of m.icons ?? []) expect(icon.src).toMatch(/^\/images\/brand\/icon-[\w-]+\.png$/)
  })
})

describe('the store’s own icon and picture for shared links (Settings, Store details)', () => {
  const icon = { src: '/uploads/brand/i-512.png', tab: '/uploads/brand/i-48.png', apple: '/uploads/brand/i-180.png', medium: '/uploads/brand/i-192.png', maskable: '/uploads/brand/i-maskable.png' }
  const sharePicture = { src: '/images/editorial/rail.jpg', alt: 'Oxford shirts on a rail', crop: '50% 20%', file: '/uploads/brand/share-1.jpg' }

  it('links the drawn icons until there is one, then its sizes on every page and in the manifest', () => {
    expect(siteMetadata({ store: STORE, description: 'd' }).icons).toMatchObject({ icon: [{ url: '/images/brand/favicon.ico' }, { url: '/images/brand/icon.svg' }], apple: [{ url: '/images/brand/apple-icon.png' }] })
    const own = { ...STORE, icon }
    expect(siteMetadata({ store: own, description: 'd' }).icons).toMatchObject({ icon: [{ url: icon.tab }, { url: icon.medium }], apple: [{ url: icon.apple }] })
    expect(webManifest({ store: own, description: 'd', colour: '#eef0ee' }).icons?.map((i) => [i.src, i.purpose])).toEqual([
      [icon.medium, 'any'],
      [icon.src, 'any'],
      [icon.maskable, 'maskable'],
    ])
  })

  it('shares the store’s picture for a page without one of its own', () => {
    const store = { ...STORE, sharePicture }
    const shared = { url: 'https://www.stitchford.com/uploads/brand/share-1.jpg', width: 1200, height: 630, alt: 'Oxford shirts on a rail' }
    const page = { title: 'Delivery', description: 'd', path: '/help/delivery', store }
    expect(siteMetadata({ store, description: 'd' }).openGraph).toMatchObject({ images: [shared] })
    expect(pageMetadata(page)).toMatchObject({ openGraph: { images: [shared] }, twitter: { images: [shared] } })
    // A photograph of the page's own comes before it.
    const own = { src: '/images/editorial/folded.jpg', width: 1600, height: 2000, alt: 'Folded shirts' }
    expect(pageMetadata({ ...page, image: own }).openGraph).toMatchObject({ images: [{ url: 'https://www.stitchford.com/_next/image?url=%2Fimages%2Feditorial%2Ffolded.jpg&w=1280&q=75' }] })
  })
})

describe('pageMetadata', () => {
  it('sets the canonical link, Open Graph and Twitter card', () => {
    const m = pageMetadata({
      title: 'Oxford shirts',
      description: 'Oxford cotton shirts for men, cut and sewn in Bengaluru, in sizes S to 3XL.',
      path: '/men/oxford-shirts?sort=new',
      store: STORE,
    })
    expect(m.title).toBe('Oxford shirts')
    expect(m.alternates?.canonical).toBe('https://www.stitchford.com/men/oxford-shirts')
    expect(m.openGraph).toMatchObject({
      type: 'website',
      url: 'https://www.stitchford.com/men/oxford-shirts',
      siteName: 'Stitchford',
      locale: 'en_IN',
      images: [{ url: 'https://www.stitchford.com/images/brand/share.png' }],
    })
    expect(m.twitter).toMatchObject({ card: 'summary_large_image' })
    expect(m.robots).toBeUndefined()
  })
  it('gives a description on one line, whatever lines it was typed in', () => {
    const m = pageMetadata({ title: 'Oxford', description: 'Woven in Ahmedabad.\r\nSoft from the first wash.', path: '/fabrics/oxford', store: STORE })
    for (const part of [m, m.openGraph, m.twitter]) expect(part?.description).toBe('Woven in Ahmedabad. Soft from the first wash.')
  })
  const SHIRT = { title: 'The Oxford Shirt in Oxford cotton', description: 'A classic button-down shirt in soft Oxford cotton.', path: '/products/the-oxford-shirt', store: STORE }

  it('uses the page photograph when given', () => {
    const m = pageMetadata({ ...SHIRT, image: { src: '/images/products/oxford-shirt/1-full-length.jpg', width: 1200, height: 1500, alt: 'The Oxford Shirt, full length' } })
    expect(m.openGraph).toMatchObject({
      images: [{ url: 'https://www.stitchford.com/_next/image?url=%2Fimages%2Fproducts%2Foxford-shirt%2F1-full-length.jpg&w=1280&q=75', width: 1200, height: 1500 }],
    })
  })

  it('shares every photograph at a size WhatsApp shows, through the picture service, as one stored small can be heavy too', () => {
    // The fabric photographs are 1200 points square, and one of them 850 kB.
    const shared = (src: string, width: number, height: number) => (pageMetadata({ ...SHIRT, image: { src, width, height, alt: 'Folded shirts' } }).openGraph as { images: { url: string; width: number; height: number }[] }).images[0]!
    expect(shared('/images/editorial/folded.jpg', 2000, 2500)).toMatchObject({ url: 'https://www.stitchford.com/_next/image?url=%2Fimages%2Feditorial%2Ffolded.jpg&w=1280&q=75', width: 1280, height: 1600, alt: 'Folded shirts' })
    // One stored on another host, and one that is tall but no wider than what is asked for, which the service does not enlarge.
    expect(shared('https://a1.public.blob.vercel-storage.com/shirt 1.jpg', 1100, 3300)).toMatchObject({
      url: 'https://www.stitchford.com/_next/image?url=https%3A%2F%2Fa1.public.blob.vercel-storage.com%2Fshirt%201.jpg&w=1280&q=75',
      width: 1100,
      height: 3300,
    })
    // The service answers only the widths and qualities it is set up for.
    const asked = new URL(shared('/images/editorial/folded.jpg', 2000, 2500).url).searchParams
    const { images } = nextConfig('phase-production-server')
    expect(images!.deviceSizes).toContain(Number(asked.get('w')))
    expect(images!.qualities).toContain(Number(asked.get('q')))
  })

  it('shares the store’s picture for a page whose own is a drawing, which no app shows', () => {
    const m = pageMetadata({ ...SHIRT, image: { src: '/images/products/the-oxford-shirt/flat.svg', width: 1600, height: 2400, alt: 'Technical drawing' } })
    expect(m.openGraph).toMatchObject({ images: [{ url: 'https://www.stitchford.com/images/brand/share.png' }] })
  })
  it('describes journal stories as articles', () => {
    const m = pageMetadata({
      title: 'Notes from the cutting table',
      description: 'Making the Linen Shirt.',
      path: '/journal/how-a-shirt-should-fit',
      type: 'article',
      article: { publishedTime: '2026-10-16', authors: ['Meera Iyer'], section: 'Making' },
      store: { ...STORE, name: 'Loom & Co' },
    })
    expect(m.openGraph).toMatchObject({ type: 'article', publishedTime: '2026-10-16', authors: ['Meera Iyer'], section: 'Making', siteName: 'Loom & Co' })
  })
  it('keeps private pages out of search results', () => {
    const m = pageMetadata({ title: 'Checkout', description: 'Checkout.', path: '/checkout', noIndex: true, store: STORE })
    expect(m.robots).toEqual({ index: false, follow: true })
  })
})

describe('siteMetadata', () => {
  it('gives the layout a title template, base URL and share image', () => {
    const m = siteMetadata({ store: STORE, description: 'Men’s shirts in oxford, linen, poplin and denim.', title: 'Stitchford: men’s clothing' })
    expect(m.metadataBase?.toString()).toBe('https://www.stitchford.com/')
    expect(m.title).toEqual({ default: 'Stitchford: men’s clothing', template: '%s | Stitchford' })
    expect(m.openGraph).toMatchObject({ siteName: 'Stitchford', locale: 'en_IN', images: [{ width: expect.any(Number) }] })
    expect(m.description).toBe('Men’s shirts in oxford, linen, poplin and denim.')
  })
  it('follows the store’s name, and titles a page without its own with the name alone by default', () => {
    const m = siteMetadata({ store: { ...STORE, name: 'Loom & Co' }, description: 'Shirts made in Kerala, finished by hand.' })
    expect(m.title).toEqual({ default: 'Loom & Co', template: '%s | Loom & Co' })
    expect(m.applicationName).toBe('Loom & Co')
    expect(m.openGraph).toMatchObject({ siteName: 'Loom & Co', title: 'Loom & Co' })
  })
})
