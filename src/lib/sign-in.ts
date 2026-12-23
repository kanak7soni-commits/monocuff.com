/**
 * Pure helpers for signing in, shared by the sign-in form (client), the sign-in page (server) and
 * anything that sends a customer to /sign-in?next=… . No request data, no database.
 */

/** Where a customer goes after signing in when nothing else is asked for. */
export const DEFAULT_RETURN_PATH = '/account'

const BASE = 'https://shop.invalid'

/**
 * A safe address to return to after signing in, from an untrusted `?next=` value.
 *
 * Only paths on this site are accepted: the value must begin with "/" but not "//" or "/\"
 * (browsers read both as another site), may not hold control characters or backslashes (a tab
 * or newline is dropped by URL parsers, so "/\t/evil.example" would become "//evil.example"),
 * and may not point back at the sign-in page itself. The path is checked again once dot
 * segments are resolved. Anything else gives the fallback.
 *
 *   safeReturnPath('/women?sort=new') → '/women?sort=new'
 *   safeReturnPath('//evil.example')  → '/account'
 */
export function safeReturnPath(raw: unknown, fallback: string = DEFAULT_RETURN_PATH): string {
  const value = Array.isArray(raw) ? raw[0] : raw
  if (typeof value !== 'string' || value.length > 2048) return fallback
  if (!value.startsWith('/') || value.startsWith('//')) return fallback
  if (/[\u0000-\u001f\u007f\\]/.test(value)) return fallback

  let url: URL
  try {
    url = new URL(value, BASE)
  } catch {
    return fallback
  }
  if (url.origin !== BASE) return fallback
  // Removing dot segments can itself produce "//": "/.//evil.example" and "/a/..//evil.example"
  // both normalise to "//evil.example", which a browser would read as another site.
  if (url.pathname.startsWith('//')) return fallback
  if (url.pathname === '/sign-in' || url.pathname.startsWith('/sign-in/')) return fallback
  return `${url.pathname}${url.search}${url.hash}`
}

/** The address of the sign-in page that returns to `next` afterwards: "/sign-in?next=%2Fcheckout". */
export function signInHref(next?: string | null): string {
  const path = next ? safeReturnPath(next, '') : ''
  return path && path !== DEFAULT_RETURN_PATH ? `/sign-in?next=${encodeURIComponent(path)}` : '/sign-in'
}

/**
 * The ten digits of an Indian mobile number as typed, without +91, 0091, 91 or a leading 0, or null
 * when it is not a mobile number (ten digits beginning 6–9). Mirrors the server's own check, so
 * the form can show "+91 98200 41873" back to the customer.
 */
export function mobileDigits(raw: string): string | null {
  const digits = raw.replace(/\D/g, '').replace(/^(0091|91|0)(?=\d{10}$)/, '')
  return /^[6-9]\d{9}$/.test(digits) ? digits : null
}

/** "9820041873" or "+91 98200-41873" → "98200 41873"; anything else is returned as typed. */
export function formatMobileInput(raw: string): string {
  const digits = mobileDigits(raw)
  return digits ? `${digits.slice(0, 5)} ${digits.slice(5)}` : raw
}

/** "+91 98200 41873" for a number the customer typed, or null when it is not a mobile number. */
export function displayMobile(raw: string): string | null {
  const digits = mobileDigits(raw)
  return digits ? `+91 ${digits.slice(0, 5)} ${digits.slice(5)}` : null
}

/**
 * What a customer signs in with, for "Signed in as …": their mobile number, else their email address
 * once a code has confirmed it. An address that was only typed in the account signs no one in.
 */
export function signsInWith({ mobile, email, emailVerifiedAt }: { mobile: string | null; email: string | null; emailVerifiedAt: Date | null }): string | null {
  return mobile ? displayMobile(mobile) : emailVerifiedAt ? email : null
}

/** Seconds as "0:24" or "1:05", for "Resend code in 0:24". */
export function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
