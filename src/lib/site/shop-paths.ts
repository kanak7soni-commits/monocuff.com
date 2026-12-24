/**
 * The form of every address the shop answers to, apart from the office: `*` stands for one part, `**` for any
 * number of them. src/proxy.ts answers any other with the 404 page before rendering starts. Left to the framework, a
 * made-up one (/bag/anything) counts as a collection of the shop: it has begun to answer 200 before the page can say
 * that it does not exist, and keeps the page for good, on the disk of a server of one's own, for each address anybody thinks of.
 * Whether a collection, product, story or page of the right form exists is looked up there.
 * tests/unit/shop-paths.test.ts holds the list to the routes in src/app.
 */
export const SHOP_PATHS = [
  '/men',
  '/men/*',
  '/products/*',
  '/search',
  '/wishlist',
  '/bag',
  '/checkout',
  '/checkout/pay/*',
  '/pay/test/*',
  '/order/*',
  '/sign-in',
  '/account',
  '/account/addresses',
  '/account/details',
  '/account/orders/*',
  '/account/orders/*/return',
  '/account/orders/*/review/*',
  '/invoice/*',
  '/invoice/*/credit-notes/*',
  '/track',
  '/unsubscribe/*',
  '/fabrics',
  '/fabrics/*',
  '/journal',
  '/journal/*',
  '/help/*',
  '/legal/*',
  '/about',
  '/about/*',
  '/credits',
  // Campaign pages (Site, Pages in the office).
  '/offers/*',
  '/styleguide',
  '/styleguide/admin',
  '/styleguide/commerce',
  '/styleguide/sign-in',
  '/api/health',
  '/api/cron/expire-orders',
  // Files: one that does not exist is answered by next.config.ts, and one uploaded in the office by src/app/uploads.
  '/images/**',
  '/textures/**',
  '/uploads/**',
  '/robots.txt',
  '/sitemap.xml',
  // The browser tab's icon (src/app/favicon.ico) and the manifest.
  '/favicon.ico',
  '/manifest.webmanifest',
  '/_not-found',
] as const

const FORMS = SHOP_PATHS.map((path) => path.slice(1).split('/'))

/** Whether an address, in its parts (["products", "the-oxford-shirt"]), has the form of one the shop answers to. */
export function isShopPath(parts: readonly string[]): boolean {
  return FORMS.some((form) => (form.at(-1) === '**' ? parts.length >= form.length : parts.length === form.length) && form.every((part, at) => part === '**' || part === '*' || part === parts[at]))
}
