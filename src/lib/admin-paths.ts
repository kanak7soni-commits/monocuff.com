/**
 * Addresses in the office (/admin), shared by the proxy, the sign-in page and form, and the
 * session checks. Pure: no request data, no database, safe in Client Components.
 */

import { safeReturnPath } from './sign-in'

export const ADMIN_HOME = '/admin'
export const ADMIN_SIGN_IN = '/admin/sign-in'
/** Where a staff member is sent for a page their role does not include. */
export const ADMIN_NO_ACCESS = '/admin/no-access'
/** Where a staff member chooses a new password (and must, after a temporary one). */
export const ADMIN_PASSWORD = '/admin/password'
/** Forgotten password: an owner sets a new one with a recovery code, signed out. */
export const ADMIN_RECOVER = '/admin/recover'
/**
 * Signing out: a plain form POST to a route handler, so the browser loads the sign-in page afresh
 * and no office page (customers' details, an order) stays in memory for the next person at a
 * shared packing computer.
 */
export const ADMIN_SIGN_OUT = '/admin/sign-out'

/** "/admin" and everything under it, not "/administer". */
export function isAdminPath(pathname: string): boolean {
  return pathname === ADMIN_HOME || pathname.startsWith(`${ADMIN_HOME}/`)
}

/**
 * Where to go after signing in to the office, from an untrusted `?next=` value: a path in the
 * office on this site (checked as safeReturnPath checks the shop's), never the sign-in page
 * itself; anything else gives the overview.
 *
 *   safeAdminPath('/admin/orders?status=packed') → '/admin/orders?status=packed'
 *   safeAdminPath('/account')                    → '/admin'
 *   safeAdminPath('//evil.example/admin')        → '/admin'
 */
export function safeAdminPath(raw: unknown): string {
  const path = safeReturnPath(raw, '')
  if (!path) return ADMIN_HOME
  const pathname = path.split(/[?#]/, 1)[0] ?? ''
  if (!isAdminPath(pathname)) return ADMIN_HOME
  if (pathname === ADMIN_SIGN_IN || pathname.startsWith(`${ADMIN_SIGN_IN}/`) || pathname === ADMIN_RECOVER || pathname === ADMIN_SIGN_OUT) return ADMIN_HOME
  return path
}

/** The files the office downloads, each below the page it is downloaded from: a list as a spreadsheet, a customer's data. */
const FILES = [/^(\/admin\/.+)\/export$/, /^(\/admin\/products\/spreadsheet)\/file$/, /^(\/admin\/customers\/[^/]+)\/data$/]

/**
 * Where someone who was signed out goes on after signing in: the address they asked for or, for a file,
 * the page it is downloaded from, with the same filters.
 *
 *   adminPageOf('/admin/orders/export?status=packed') → '/admin/orders?status=packed'
 */
export function adminPageOf(path: string): string {
  const [pathname = '', ...query] = path.split('?')
  const page = FILES.map((file) => file.exec(pathname)?.[1]).find(Boolean)
  return page ? [page, ...query].join('?') : path
}

/** The office's sign-in page, returning to `next` afterwards: "/admin/sign-in?next=%2Fadmin%2Forders". */
export function adminSignInHref(next?: string | null): string {
  const path = next ? safeAdminPath(next) : ADMIN_HOME
  return path === ADMIN_HOME ? ADMIN_SIGN_IN : `${ADMIN_SIGN_IN}?next=${encodeURIComponent(path)}`
}

/**
 * Whether `pathname` is a section's page or below it, for the navigation's `aria-current`:
 * "/admin/orders/SF-0421" is in Orders; the overview ("/admin") matches only itself.
 */
export function isInSection(href: string, pathname: string): boolean {
  const path = pathname.replace(/\/+$/, '') || '/'
  if (href === ADMIN_HOME) return path === ADMIN_HOME
  return path === href || path.startsWith(`${href}/`)
}
