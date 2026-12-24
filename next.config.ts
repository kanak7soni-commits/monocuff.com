import { createHmac } from 'node:crypto'
import { networkInterfaces } from 'node:os'
import path from 'node:path'
import type { NextConfig } from 'next'
import { PHASE_PRODUCTION_BUILD } from 'next/constants'
import { hostKeepsPages, hostSiteUrl } from './src/lib/hosting'

const isDev = process.env.NODE_ENV === 'development'
const isProduction = process.env.NODE_ENV === 'production'
const siteIsHttps = (hostSiteUrl() ?? '').startsWith('https://')

/*
 * Content-Security-Policy.
 *
 * Trade-off: this is a static policy without nonces. A nonce-based policy needs a fresh nonce
 * in every response, which forces every page to render per request; with Cache Components the
 * static shells (catalogue, journal, help pages) could no longer be prerendered or served from
 * a CDN, and Next.js documents nonces as incompatible with partial prerendering. So:
 *
 * - script-src allows only this origin, plus 'unsafe-inline' for the inline scripts Next.js
 *   writes into prerendered HTML (the React Server Components payload and bootstrap), and for
 *   the shop's own two (src/ui/ShopForm/early-press.ts, src/ui/LostFiles). No third-party script can load.
 *   JSON-LD blocks are data, not script, and are unaffected.
 *   An injected inline script would still run, so user content is never rendered as HTML
 *   (React escapes it, and JSON-LD is escaped by serializeJsonLd).
 * - 'unsafe-eval' only in development, where React uses eval for server error stacks.
 * - style-src needs 'unsafe-inline' for the style attributes next/image and React write.
 * - Fonts are self-hosted by next/font and stay on 'self'. Images are served from this origin too
 *   (next/image, which fetches uploaded photographs itself), plus data:/blob: for a picture just
 *   chosen, and Vercel Blob for an uploaded photograph opened as it is.
 * - frame-ancestors 'none' (with X-Frame-Options DENY for older browsers) blocks framing; the
 *   office's previews alone may be framed, by this origin.
 * - form-action 'self': forms post to Server Actions on this origin. A hosted payment page
 *   (Razorpay, Cashfree, PayU) will need its checkout domains added to script-src, frame-src,
 *   connect-src and form-action when the real gateway is connected.
 * - upgrade-insecure-requests only when the site itself is served over HTTPS, so local and
 *   end-to-end runs on http://localhost keep working.
 */
const contentSecurityPolicy = (framedBy: "'none'" | "'self'") =>
  [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    // Product photographs uploaded from the office live in Vercel Blob when it is connected.
    "img-src 'self' data: blob: https://*.public.blob.vercel-storage.com",
    "font-src 'self'",
    // 'self' covers same-origin WebSockets in current browsers; ws: is added for the dev server's hot reload.
    `connect-src 'self'${isDev ? ' ws: wss:' : ''}`,
    "media-src 'self'",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "frame-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    `frame-ancestors ${framedBy}`,
    ...(isProduction && siteIsHttps ? ['upgrade-insecure-requests'] : []),
  ].join('; ')

const securityHeaders = [
  { key: 'Content-Security-Policy', value: contentSecurityPolicy("'none'") },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  // Browsers honour HSTS only over HTTPS; sent in production builds only. Add "preload" once the
  // domain is submitted to the HSTS preload list.
  ...(isProduction ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }] : []),
]

/** This computer's own addresses on its networks ("192.168.1.20"). */
const networkAddresses = () =>
  Object.values(networkInterfaces())
    .flatMap((addresses) => addresses ?? [])
    .filter((address) => address.family === 'IPv4' && !address.internal)
    .map((address) => address.address)

const nextConfig: NextConfig = {
  // Lets several development servers run side by side (one build folder each).
  distDir: process.env.NEXT_DIST_DIR ?? '.next',
  // A phone on the same network opens the development site at one of these; Next.js answers no other
  // host's requests for development files, and without them no button works.
  ...(isDev ? { allowedDevOrigins: networkAddresses() } : {}),
  cacheComponents: true,
  partialPrefetching: true,
  // The page cache: Next.js's own, guarded so a page drawn before a side was turned on or off is
  // never served after it (src/server/page-cache.cjs; spec/SIDES.md §18). Not where the host keeps the pages: Vercel is
  // told of a change by a handler of its own, which the framework uses only while none is set here.
  ...(hostKeepsPages() ? {} : { cacheHandler: path.resolve('src/server/page-cache.cjs') }),
  poweredByHeader: false,
  reactStrictMode: true,
  images: {
    // Uploaded product photographs in Vercel Blob (src/server/storage/vercel-blob.ts).
    remotePatterns: [{ protocol: 'https', hostname: '*.public.blob.vercel-storage.com' }],
    formats: ['image/avif', 'image/webp'],
    qualities: [60, 75, 90],
    deviceSizes: [390, 640, 828, 1080, 1280, 1440, 1920, 2560],
    imageSizes: [48, 64, 96, 128, 256, 384],
  },
  /*
   * A picture that does not exist: these come after the files in public, and before the shop's pages, which would take it for a
   * collection of the shop and keep a page for it (src/lib/site/shop-paths.ts).
   */
  async rewrites() {
    return { beforeFiles: [], afterFiles: [{ source: '/:folder(images|textures)/:file*', destination: '/_not-found' }], fallback: [] }
  },
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      // The office's previews may be framed by the site itself: Phone width shows one in a frame (src/ui/admin/PreviewFrame).
      {
        source: '/admin/preview/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: contentSecurityPolicy("'self'") },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
        ],
      },
      /*
       * Prefetches of a route's shared shell (the links in the header and on every page) are
       * answered from the prerendered pages with "s-maxage=60, stale-while-revalidate=3540", which
       * is meant for a CDN. Browsers apply stale-while-revalidate too: on the next page load they
       * reuse a copy up to an hour old and revalidate it in the background, and Chrome keeps those
       * background requests open for 20–30 seconds. The router keeps its own copy of each shell, so
       * the browser is told not to reuse one without asking, and shared caches not to store it.
       */
      { source: '/:path*', has: [{ type: 'header', key: 'next-router-segment-prefetch' }], headers: [{ key: 'Cache-Control', value: 'private, no-cache' }] },
    ]
  },
}

/**
 * The key the framework names the Server Actions with, made from the shop's own secret. Left to itself it takes a
 * new one for every build without the last one's cache, and at the latest every 14 days: on a page open since before
 * such a deployment, no button would work any more. It is written into the build, so only the build sets it.
 */
function nameActions() {
  const { NEXT_SERVER_ACTIONS_ENCRYPTION_KEY: given, SESSION_SECRET: secret } = process.env
  if (!given && secret) process.env.NEXT_SERVER_ACTIONS_ENCRYPTION_KEY = createHmac('sha256', secret).update('server-actions').digest('base64')
}

export default function config(phase: string): NextConfig {
  if (phase === PHASE_PRODUCTION_BUILD) nameActions()
  return nextConfig
}
