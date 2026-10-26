import type { NextConfig } from 'next'

const isDev = process.env.NODE_ENV === 'development'
const isProduction = process.env.NODE_ENV === 'production'
const siteIsHttps = (process.env.SITE_URL ?? '').startsWith('https://')

/*
 * Content-Security-Policy.
 *
 * Trade-off: this is a static policy without nonces. A nonce-based policy needs a fresh nonce
 * in every response, which forces every page to render per request; with Cache Components the
 * static shells (catalogue, journal, help pages) could no longer be prerendered or served from
 * a CDN, and Next.js documents nonces as incompatible with partial prerendering. So:
 *
 * - script-src allows only this origin, plus 'unsafe-inline' for the inline scripts Next.js
 *   writes into prerendered HTML (the React Server Components payload and bootstrap). No
 *   third-party script can load. JSON-LD blocks are data, not script, and are unaffected.
 *   An injected inline script would still run, so user content is never rendered as HTML
 *   (React escapes it, and JSON-LD is escaped by serializeJsonLd).
 * - 'unsafe-eval' only in development, where React uses eval for server error stacks.
 * - style-src needs 'unsafe-inline' for the style attributes next/image and React write.
 * - Fonts are self-hosted by next/font and images are served from this origin (next/image
 *   has no remote patterns), so both stay on 'self' (plus data:/blob: for image placeholders).
 * - frame-ancestors 'none' (with X-Frame-Options DENY for older browsers) blocks framing.
 * - form-action 'self': forms post to Server Actions on this origin. A hosted payment page
 *   (Razorpay, Cashfree, PayU) will need its checkout domains added to script-src, frame-src,
 *   connect-src and form-action when the real gateway is connected.
 * - upgrade-insecure-requests only when the site itself is served over HTTPS, so local and
 *   end-to-end runs on http://localhost keep working.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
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
  "frame-ancestors 'none'",
  ...(isProduction && siteIsHttps ? ['upgrade-insecure-requests'] : []),
].join('; ')

const securityHeaders = [
  { key: 'Content-Security-Policy', value: contentSecurityPolicy },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  // Browsers honour HSTS only over HTTPS; sent in production builds only. Add "preload" once the
  // domain is submitted to the HSTS preload list.
  ...(isProduction ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }] : []),
]

const nextConfig: NextConfig = {
  // Lets several development servers run side by side (one build folder each).
  distDir: process.env.NEXT_DIST_DIR ?? '.next',
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  reactStrictMode: true,
  images: {
    formats: ['image/avif', 'image/webp'],
    qualities: [60, 75, 90],
    deviceSizes: [390, 640, 828, 1080, 1280, 1440, 1920, 2560],
    imageSizes: [48, 64, 96, 128, 256, 384],
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }]
  },
}

export default nextConfig
