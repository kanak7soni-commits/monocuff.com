/**
 * Page metadata helpers: the site address, canonical URLs, document titles and Open Graph
 * defaults. Pure functions (no request data), so they work in `metadata` exports, in
 * `generateMetadata`, in the sitemap and in structured data alike.
 *
 * The site address comes from SITE_URL (see .env.example) and is read on every call, so a
 * deployment can change it without a code change and tests can set it.
 *
 * Usage in a page:
 *
 *   export const metadata = pageMetadata({
 *     title: 'Oxford shirts',
 *     description: 'Oxford cotton shirts for men, made in India, in sizes S to 3XL.',
 *     path: '/men/oxford-shirts',
 *     store: settings.store,
 *   })
 *
 * The root layout's title template adds " | Stitchford" to `title`. Next.js replaces `openGraph`
 * and `twitter` wholesale when a page sets them, so `pageMetadata` always fills in the site
 * name, locale and a share image. The store's name, its icon and its picture for shared links are
 * live settings (Settings, Store details): pages pass `store: settings.store` from `getSettings()`
 * (in `generateMetadata`), and the root layout's title template and icons follow them.
 */

import type { Metadata, MetadataRoute } from 'next'
import type { StoreSettings } from './site/settings'
import { hostSiteUrl } from './hosting'
import { isDrawing, staticImage } from './images'

export const DEFAULT_SITE_URL = 'http://localhost:3000'

/** The separator between a page title and the store name, as on the boards ("Page not found | Stitchford"). */
export const TITLE_SEPARATOR = ' | '

/** For the root layout: `title: { default: …, template: titleTemplate(name) }` ("%s | Stitchford"). */
export function titleTemplate(storeName: string): string {
  return `%s${TITLE_SEPARATOR}${storeName}`
}

/** Open Graph locale for Indian English. */
export const OG_LOCALE = 'en_IN'

/**
 * The site's origin (and base path, if any) without a trailing slash, from SITE_URL (or, on
 * Vercel, the project's production address): "https://www.stitchford.com". Falls back to
 * http://localhost:3000 when neither is set or SITE_URL is not an http(s) address.
 */
export function siteUrl(): string {
  const raw = hostSiteUrl()
  if (!raw) return DEFAULT_SITE_URL
  try {
    const url = new URL(raw)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return DEFAULT_SITE_URL
    const base = url.pathname.replace(/\/+$/, '')
    return `${url.origin}${base}`
  } catch {
    return DEFAULT_SITE_URL
  }
}

/**
 * An absolute address on this site: "/men/oxford-shirts" → "https://www.stitchford.com/men/oxford-shirts".
 * Addresses that are already absolute (http, https) are returned unchanged.
 */
export function absoluteUrl(path = '/'): string {
  if (/^https?:\/\//i.test(path)) return path
  const clean = path.startsWith('/') ? path : `/${path}`
  return clean === '/' ? `${siteUrl()}/` : `${siteUrl()}${clean}`
}

/**
 * The canonical form of a site path: no query string or fragment, no repeated slashes and no
 * trailing slash (except the home page). "/men/oxford-shirts/?sort=new#top" → "/men/oxford-shirts".
 * Filtered and sorted collection views therefore all point at the one indexable page.
 */
export function canonicalPath(path: string): string {
  const bare = path.split(/[?#]/, 1)[0] ?? ''
  const collapsed = `/${bare}`.replace(/\/{2,}/g, '/')
  return collapsed.length > 1 ? collapsed.replace(/\/+$/, '') : '/'
}

/** The absolute canonical URL for a site path. */
export function canonicalUrl(path: string): string {
  return absoluteUrl(canonicalPath(path))
}

/**
 * A full document title: "The Oxford Shirt in Oxford cotton | Stitchford". Use it where the root
 * layout's template does not apply (`title.absolute`, the global error page). Without a title,
 * or when the title is already the store name, it returns the store name alone.
 */
export function pageTitle(title: string | null | undefined, storeName: string): string {
  const t = title?.trim()
  if (!t || t === storeName) return storeName
  return `${t}${TITLE_SEPARATOR}${storeName}`
}

/* ───────────────────────── Open Graph images ───────────────────────── */

export interface ShareImage {
  /** A site path ("/images/…") or an absolute URL. */
  src: string
  width: number
  height: number
  /** What is in the frame. */
  alt: string
}

/** The size shared links are shown in: the drawn share image, and the file cut from the owner's photograph. */
export const SHARE_SIZE = { width: 1200, height: 630 } as const

export const DEFAULT_SHARE_SRC = '/images/brand/share.png'

/**
 * The share image used when a page has no photograph of its own (STITCHFORD.md §2.2): 1200 × 630,
 * the wordmark above "Menswear, made in India" on the page ground, rendered by
 * scripts/brand/icons.mjs. Products and journal stories share their own photographs.
 */
export function defaultShareImage(): ShareImage {
  const { src, width, height } = staticImage(DEFAULT_SHARE_SRC)
  return { src, width, height, alt: 'The wordmark above the words “Menswear, made in India” on a pale grey-green background' }
}

/** The share image of a page without a picture of its own: the owner's (Settings, Store details), else the drawn one. */
export function storeShareImage({ sharePicture }: Pick<StoreSettings, 'sharePicture'>): ShareImage {
  return sharePicture ? { src: sharePicture.file, ...SHARE_SIZE, alt: sharePicture.alt } : defaultShareImage()
}

/** The width and quality a page's own photograph is shared at, of those next.config.ts allows the picture service. */
const SHARED_WIDTH = 1280
const SHARED_QUALITY = 75

/**
 * A page's own photograph as it goes out under a shared link. WhatsApp leaves out a picture of more than 600 kB, and a
 * photograph as it is stored can be nearer a megabyte: one with more points than the shop's 1200 × 1500 goes through the
 * picture service, as it does on the page.
 */
function sharedPhotograph(image: ShareImage): ShareImage {
  if (image.width * image.height <= 1200 * 1500) return image
  const width = Math.min(image.width, SHARED_WIDTH)
  const src = `/_next/image?url=${encodeURIComponent(image.src)}&w=${SHARED_WIDTH}&q=${SHARED_QUALITY}`
  return { ...image, src, width, height: Math.round((image.height * width) / image.width) }
}

/* ───────────────────────── Icons and the web app manifest ───────────────────────── */

/**
 * The manifest's icons, rendered from the mark by scripts/brand/icons.mjs: the button on madras
 * green, and a maskable one with the button inside the safe zone for launchers that crop.
 */
export const MANIFEST_ICONS = [
  { src: '/images/brand/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
  { src: '/images/brand/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
  { src: '/images/brand/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
] as const

/** The drawn mark at 16, 32 and 48 px (scripts/brand/icons.mjs). */
export const DRAWN_FAVICON = '/images/brand/favicon.ico'

/**
 * The icons every page links to for the browser tab and home screens: the store's own (Settings,
 * Store details), else the drawn mark. /favicon.ico (src/app/favicon.ico/route.ts), which browsers
 * ask for unprompted, follows the same choice.
 */
export function siteIcons({ icon }: Pick<StoreSettings, 'icon'>): NonNullable<Metadata['icons']> {
  if (icon) {
    return {
      icon: [
        { url: icon.tab, type: 'image/png', sizes: '48x48' },
        { url: icon.medium, type: 'image/png', sizes: '192x192' },
      ],
      apple: [{ url: icon.apple, type: 'image/png', sizes: '180x180' }],
    }
  }
  return {
    icon: [
      { url: DRAWN_FAVICON, sizes: '48x48', type: 'image/x-icon' },
      { url: '/images/brand/icon.svg', sizes: 'any', type: 'image/svg+xml' },
    ],
    apple: [{ url: '/images/brand/apple-icon.png', sizes: '180x180', type: 'image/png' }],
  }
}

/** The manifest's icons: the store's own, else the drawn ones. */
function manifestIcons({ icon }: Pick<StoreSettings, 'icon'>): NonNullable<MetadataRoute.Manifest['icons']> {
  if (!icon) return MANIFEST_ICONS.map((drawn) => ({ ...drawn }))
  return [
    { src: icon.medium, sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: icon.src, sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: icon.maskable, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ]
}

/**
 * /manifest.webmanifest, for a shortcut on a phone's home screen: the store's name and description
 * now, its icons, and the page ground as the colour of the bar and of the screen while it opens.
 * It opens in a plain browser window (minimal-ui): the shop works offline no more than any website.
 */
export function webManifest({ store, description, colour }: { store: Pick<StoreSettings, 'name' | 'icon'>; description: string; colour: string }): MetadataRoute.Manifest {
  return {
    id: '/',
    name: store.name,
    short_name: store.name,
    description,
    start_url: '/',
    scope: '/',
    display: 'minimal-ui',
    lang: 'en-IN',
    dir: 'ltr',
    categories: ['shopping'],
    background_color: colour,
    theme_color: colour,
    icons: manifestIcons(store),
  }
}

/** The Open Graph image object for an image, with an absolute URL. */
export function openGraphImage(image: ShareImage = defaultShareImage()) {
  return { url: absoluteUrl(image.src), width: image.width, height: image.height, alt: image.alt }
}

/**
 * Site-wide defaults for the root layout's `metadata`: the title template, description,
 * `metadataBase`, the icons, and Open Graph and Twitter defaults including the share image. `store`
 * and `description` are the store's live settings, its verification codes for Google and Meta
 * included; `title` is the browser tab's title on a page with none of its own ("Stitchford: men’s
 * shirts").
 */
export function siteMetadata({ store, description, title = store.name }: { store: PageStore & Pick<StoreSettings, 'verification'>; description: string; title?: string }): Metadata {
  const { name, verification } = store
  const image = openGraphImage(storeShareImage(store))
  return {
    metadataBase: new URL(`${siteUrl()}/`),
    title: { default: title, template: titleTemplate(name) },
    description,
    applicationName: name,
    icons: siteIcons(store),
    openGraph: {
      type: 'website',
      siteName: name,
      locale: OG_LOCALE,
      url: absoluteUrl('/'),
      title: name,
      description,
      images: [image],
    },
    twitter: { card: 'summary_large_image', title: name, description, images: [image] },
    formatDetection: { telephone: false },
    verification: {
      ...(verification.google ? { google: verification.google } : {}),
      ...(verification.meta ? { other: { 'facebook-domain-verification': verification.meta } } : {}),
    },
  }
}

/**
 * The home page's metadata: the store's own title and description (Settings, Store details), with
 * the title whole, not followed by the store's name again.
 */
export function homeMetadata({ store, title, description }: { store: PageStore; title: string; description: string }): Metadata {
  return { ...pageMetadata({ title, description, path: '/', store }), title: { absolute: title } }
}

/* ───────────────────────── Per-page metadata ───────────────────────── */

/** What pages state of the store (Settings, Store details): its name, its icon and its picture for shared links. */
export type PageStore = Pick<StoreSettings, 'name' | 'icon' | 'sharePicture'>

export interface PageMetadataInput {
  /** The page title without the store name; the layout template adds " | Stitchford". */
  title: string
  /** One or two plain sentences, under 160 characters. */
  description: string
  /** The page's own path, used for the canonical link and og:url. Query strings are dropped. */
  path: string
  /** The page's own photograph; without one, or with a drawing, which no app shows under a link, the store's (`storeShareImage`). */
  image?: ShareImage
  /** `article` for journal stories. */
  type?: 'website' | 'article'
  /** For journal stories: the ISO date, the author and the section. */
  article?: { publishedTime: string; modifiedTime?: string; authors?: string[]; section?: string }
  /** Keeps the page out of search results (account, checkout and payment pages). */
  noIndex?: boolean
  /** The store's details now (`getSettings().store`): og:site_name, and the share image of a page without its own. */
  store: PageStore
}

/** Metadata for one page: title, description, canonical link, Open Graph and Twitter card. */
export function pageMetadata(input: PageMetadataInput): Metadata {
  const url = canonicalUrl(input.path)
  const image = openGraphImage(input.image && !isDrawing(input.image.src) ? sharedPhotograph(input.image) : storeShareImage(input.store))
  // A text the owner typed in lines is one line in a search result and under a shared link.
  const shared = { title: input.title, description: input.description.replace(/\s+/g, ' ') }
  const siteName = input.store.name
  const openGraph: Metadata['openGraph'] =
    input.type === 'article'
      ? {
          ...shared,
          type: 'article',
          url,
          siteName,
          locale: OG_LOCALE,
          images: [image],
          publishedTime: input.article?.publishedTime,
          modifiedTime: input.article?.modifiedTime,
          authors: input.article?.authors,
          section: input.article?.section,
        }
      : { ...shared, type: 'website', url, siteName, locale: OG_LOCALE, images: [image] }

  return {
    ...shared,
    alternates: { canonical: url },
    openGraph,
    twitter: { card: 'summary_large_image', ...shared, images: [image] },
    ...(input.noIndex ? { robots: { index: false, follow: true } } : {}),
  }
}
