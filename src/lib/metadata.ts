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
 *   })
 *
 * The root layout's title template adds " | Stitchford" to `title`. Next.js replaces `openGraph`
 * and `twitter` wholesale when a page sets them, so `pageMetadata` always fills in the site
 * name, locale and a share image. The store's name is a live setting (Settings, Store details):
 * pages pass it as `siteName` from `getSettings()` (in `generateMetadata`), and the root layout's
 * title template follows it.
 */

import type { Metadata, MetadataRoute } from 'next'
import { hostSiteUrl } from './hosting'
import { staticImage } from './images'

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

const DEFAULT_SHARE_SRC = '/images/brand/share.png'

/**
 * The share image used when a page has no photograph of its own (STITCHFORD.md §2.2): 1200 × 630,
 * the wordmark above "Shirts for every occasion" (the home headline) on the page ground, rendered by
 * scripts/brand/icons.mjs. Products and journal stories share their own photographs.
 */
export function defaultShareImage(): ShareImage {
  const { src, width, height } = staticImage(DEFAULT_SHARE_SRC)
  return { src, width, height, alt: 'The wordmark above the words “Shirts for every occasion” on a pale grey-green background' }
}

/* ───────────────────────── Icons and the web app manifest ───────────────────────── */

/**
 * The manifest's icons, rendered from the mark by scripts/brand/icons.mjs: the button on madras
 * green, and a maskable one with the button inside the safe zone for launchers that crop. The
 * favicon, icon.svg and the Apple icon are files in src/app, which Next.js links from every page.
 */
export const MANIFEST_ICONS = [
  { src: '/images/brand/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
  { src: '/images/brand/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
  { src: '/images/brand/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
] as const

/**
 * /manifest.webmanifest, for a shortcut on a phone's home screen: the store's name and description
 * now, its icons, and the page ground as the colour of the bar and of the screen while it opens.
 * It opens in a plain browser window (minimal-ui): the shop works offline no more than any website.
 */
export function webManifest({ name, description, colour }: { name: string; description: string; colour: string }): MetadataRoute.Manifest {
  return {
    id: '/',
    name,
    short_name: name,
    description,
    start_url: '/',
    scope: '/',
    display: 'minimal-ui',
    lang: 'en-IN',
    dir: 'ltr',
    categories: ['shopping'],
    background_color: colour,
    theme_color: colour,
    icons: MANIFEST_ICONS.map((icon) => ({ ...icon })),
  }
}

/** The Open Graph image object for an image, with an absolute URL. */
export function openGraphImage(image: ShareImage = defaultShareImage()) {
  return { url: absoluteUrl(image.src), width: image.width, height: image.height, alt: image.alt }
}

/**
 * Site-wide defaults for the root layout's `metadata`: the title template, description,
 * `metadataBase`, and Open Graph and Twitter defaults including the share image. `name` and
 * `description` are the store's live settings; `title` is the browser tab's title on a page with
 * none of its own ("Stitchford: men’s clothing").
 */
export function siteMetadata({ name, description, title = name }: { name: string; description: string; title?: string }): Metadata {
  const image = openGraphImage(defaultShareImage())
  return {
    metadataBase: new URL(`${siteUrl()}/`),
    title: { default: title, template: titleTemplate(name) },
    description,
    applicationName: name,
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
  }
}

/* ───────────────────────── Per-page metadata ───────────────────────── */

export interface PageMetadataInput {
  /** The page title without the store name; the layout template adds " | Stitchford". */
  title: string
  /** One or two plain sentences, under 160 characters. */
  description: string
  /** The page's own path, used for the canonical link and og:url. Query strings are dropped. */
  path: string
  /** The share image; defaults to the campaign photograph. */
  image?: ShareImage
  /** `article` for journal stories. */
  type?: 'website' | 'article'
  /** For journal stories: the ISO date, the author and the section. */
  article?: { publishedTime: string; modifiedTime?: string; authors?: string[]; section?: string }
  /** Keeps the page out of search results (account, checkout and payment pages). */
  noIndex?: boolean
  /** The store's name now (`getSettings().store.name`), for og:site_name. */
  siteName: string
}

/** Metadata for one page: title, description, canonical link, Open Graph and Twitter card. */
export function pageMetadata(input: PageMetadataInput): Metadata {
  const url = canonicalUrl(input.path)
  const image = openGraphImage(input.image ?? defaultShareImage())
  const shared = { title: input.title, description: input.description }
  const siteName = input.siteName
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
