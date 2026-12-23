import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { getLegalPage } from '@/content'
import {
  DEFAULT_RETURN_PATH,
  displayMobile,
  formatCountdown,
  formatMobileInput,
  mobileDigits,
  safeReturnPath,
  signInHref,
  signsInWith,
} from '@/lib/sign-in'
import { startingSettings } from '@/lib/site/starting-settings'
import { NewCustomerNote, SIGN_IN_TERMS_LINKS } from '@/ui/SignInForm/notes'
import { signInFor, startSignInWith, takeSignInStart } from '@/ui/SignInForm/start'

vi.mock('next/navigation', () => ({
  usePathname: () => '/women',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}))
vi.mock('@/app/actions/auth', () => ({
  sendCodeAction: vi.fn(),
  verifyCodeAction: vi.fn(),
  signOutAction: vi.fn(),
}))

const { SignInForm } = await import('@/ui/SignInForm')
const { BrandProvider } = await import('@/ui/Brand')
/** The root layout gives every page the store's name; the form states it when the shop cannot be reached. */
const inShop = (child: ReturnType<typeof h>) =>
  h(BrandProvider, {
    brand: { name: 'Stitchford', wordmark: 'Stitchford', logo: null, logoDark: null },
    contact: { phone: '+91 22 6900 0418', phoneHref: 'tel:+912269000418' },
    words: startingSettings.words,
    children: child,
  })
const { ShopChoicesProvider } = await import('@/ui/ShopChoices')
const { STARTING_LOW_STOCK } = await import('@/lib/product-display')
const { AccountButton } = await import('@/ui/AccountButton')
const { SignInLink } = await import('@/ui/SignInDrawer/SignInLink')

describe('safeReturnPath', () => {
  it('keeps paths on this site, with their query and fragment', () => {
    expect(safeReturnPath('/women')).toBe('/women')
    expect(safeReturnPath('/checkout')).toBe('/checkout')
    expect(safeReturnPath('/men/oxford-shirts?size=S&sort=new#grid')).toBe('/men/oxford-shirts?size=S&sort=new#grid')
    expect(safeReturnPath('/account/orders/SF-0396')).toBe('/account/orders/SF-0396')
  })

  it('falls back to the account when there is nothing to return to', () => {
    expect(DEFAULT_RETURN_PATH).toBe('/account')
    expect(safeReturnPath(undefined)).toBe('/account')
    expect(safeReturnPath(null)).toBe('/account')
    expect(safeReturnPath('')).toBe('/account')
    expect(safeReturnPath(42)).toBe('/account')
  })

  it('refuses other sites, however they are written', () => {
    for (const value of [
      'https://evil.example',
      'http://evil.example/women',
      '//evil.example',
      '//evil.example/women',
      '/\\evil.example',
      '/\\/evil.example',
      '/\t/evil.example',
      '/\n/evil.example',
      'javascript:alert(1)',
      'women',
      ' /women',
      '\\\\evil.example',
    ]) {
      expect(safeReturnPath(value), value).toBe('/account')
    }
  })

  it('never returns to the sign-in page itself', () => {
    expect(safeReturnPath('/sign-in')).toBe('/account')
    expect(safeReturnPath('/sign-in?next=/women')).toBe('/account')
    expect(safeReturnPath('/sign-inside')).toBe('/sign-inside')
  })

  it('takes the first of repeated values and honours a custom fallback', () => {
    expect(safeReturnPath(['/men', '/women'])).toBe('/men')
    expect(safeReturnPath('//evil.example', '/')).toBe('/')
  })

  it('normalises dot segments without leaving the site', () => {
    expect(safeReturnPath('/women/../men')).toBe('/men')
    expect(safeReturnPath('/../../etc')).toBe('/etc')
  })

  it('refuses dot segments that resolve to another site', () => {
    for (const value of ['/.//evil.example', '/..//evil.example', '/women/..//evil.example', '/%2e//evil.example', '/%2E%2E//evil.example/women']) {
      expect(safeReturnPath(value), value).toBe('/account')
    }
    // Encoded slashes stay encoded, so the path stays on this site.
    expect(safeReturnPath('/./%2F/evil.example')).toBe('/%2F/evil.example')
  })
})

describe('signInHref', () => {
  it('carries a safe return path', () => {
    expect(signInHref('/checkout')).toBe('/sign-in?next=%2Fcheckout')
    expect(signInHref('/women?sort=new')).toBe('/sign-in?next=%2Fwomen%3Fsort%3Dnew')
  })

  it('leaves out the default and anything unsafe', () => {
    expect(signInHref()).toBe('/sign-in')
    expect(signInHref('/account')).toBe('/sign-in')
    expect(signInHref('//evil.example')).toBe('/sign-in')
  })
})

describe('mobile numbers', () => {
  it('reads ten-digit Indian mobile numbers however they are typed', () => {
    expect(mobileDigits('9820041873')).toBe('9820041873')
    expect(mobileDigits('98200 41873')).toBe('9820041873')
    expect(mobileDigits('+91 98200-41873')).toBe('9820041873')
    expect(mobileDigits('919820041873')).toBe('9820041873')
    expect(mobileDigits('09820041873')).toBe('9820041873')
    expect(mobileDigits('0091 98200 41873')).toBe('9820041873')
  })

  it('refuses numbers that are not mobile numbers', () => {
    expect(mobileDigits('')).toBeNull()
    expect(mobileDigits('982004187')).toBeNull()
    expect(mobileDigits('5820041873')).toBeNull()
    expect(mobileDigits('022 6900 0418')).toBeNull()
  })

  it('formats a number for the field and for "Sent to"', () => {
    expect(formatMobileInput('+919820041873')).toBe('98200 41873')
    expect(formatMobileInput('98200')).toBe('98200')
    expect(displayMobile('9820041873')).toBe('+91 98200 41873')
    expect(displayMobile('123')).toBeNull()
  })
})

describe('signsInWith', () => {
  it('names the mobile number, or the email address once a code has confirmed it', () => {
    const customer = { mobile: '+919820041873', email: 'meera@example.in', emailVerifiedAt: null }
    expect(signsInWith(customer)).toBe('+91 98200 41873')
    expect(signsInWith({ ...customer, emailVerifiedAt: new Date() })).toBe('+91 98200 41873')
    expect(signsInWith({ ...customer, mobile: null, emailVerifiedAt: new Date() })).toBe('meera@example.in')
    expect(signsInWith({ ...customer, mobile: null })).toBeNull()
  })
})

describe('formatCountdown', () => {
  it('shows minutes and two-digit seconds', () => {
    expect(formatCountdown(30)).toBe('0:30')
    expect(formatCountdown(24)).toBe('0:24')
    expect(formatCountdown(9)).toBe('0:09')
    expect(formatCountdown(65)).toBe('1:05')
  })

  it('rounds part seconds up and never goes below zero', () => {
    expect(formatCountdown(23.2)).toBe('0:24')
    expect(formatCountdown(0)).toBe('0:00')
    expect(formatCountdown(-3)).toBe('0:00')
  })
})

describe('sign-in notes', () => {
  it('links the terms line to legal pages that exist, by their own titles', () => {
    for (const link of Object.values(SIGN_IN_TERMS_LINKS)) {
      const slug = link.href.replace(/^\/legal\//, '')
      const page = getLegalPage(slug)
      expect(page, link.href).toBeDefined()
      expect(page?.href).toBe(link.href)
      expect(page?.title).toBe(link.label)
    }
  })

  it('lists the three benefits from the SignIn board', () => {
    const html = renderToStaticMarkup(h(NewCustomerNote, { storeName: 'Stitchford', words: startingSettings.words.signIn }))
    for (const benefit of ['Track orders and returns', 'Keep your wishlist on every device', 'Check out faster']) expect(html).toContain(`<li>${benefit}</li>`)
  })

  it('leaves the note out when the owner has emptied it', () => {
    expect(renderToStaticMarkup(h(NewCustomerNote, { storeName: 'Stitchford', words: { heading: 'Sign in', text: '', benefits: [] } }))).toBe('')
  })
})

describe('sign-in components, as first drawn', () => {
  it('starts with the mobile number, +91 and the SMS hint', () => {
    const html = renderToStaticMarkup(inShop(h(SignInForm, { variant: 'page' })))
    expect(html).toContain('>Mobile number</label>')
    expect(html).toContain('>+91</span>')
    expect(html).toMatch(/type="tel"[^>]*inputMode="numeric"[^>]*autoComplete="tel-national"/)
    expect(html).toContain('We will send a 6-digit code by SMS.')
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*>.*Send code/)
    expect(html).toMatch(/<button[^>]*type="button"[^>]*>Use your email address instead<\/button>/)
    // A form action, not a plain form: pressed before the page is interactive, React keeps the
    // press for later instead of the browser sending the number in the address.
    expect(html).toMatch(/<form[^>]*action="javascript:throw/)
    expect(html).not.toMatch(/<form[^>]*method="get"/i)
    // The page lets the browser place focus; only the drawer marks its first field.
    expect(html).not.toContain('data-autofocus')
    expect(renderToStaticMarkup(inShop(h(SignInForm, { variant: 'drawer' })))).toContain('data-autofocus')
  })

  it('starts with the email address, and offers nothing else, while the shop sends no SMS', () => {
    const choices = { low: STARTING_LOW_STOCK, notify: true, guests: true, percentOff: false, sends: { sms: false, email: true } }
    const html = renderToStaticMarkup(inShop(h(ShopChoicesProvider, { choices, children: h(SignInForm, { variant: 'page' }) })))
    expect(html).toContain('>Email address</label>')
    expect(html).toMatch(/type="email"[^>]*autoComplete="email"/)
    expect(html).toContain('We will send a 6-digit code to this address.')
    expect(html).not.toMatch(/SMS|[Mm]obile number|\+91/)
  })

  it('opens with what the guest ordered with, once, where a code can be sent to it', () => {
    const order = { mobile: '9820012345', email: 'meera@example.in' }
    expect(signInFor(order, true)).toEqual({ way: 'mobile', address: '9820012345' })
    expect(signInFor(order, false)).toEqual({ way: 'email', address: 'meera@example.in' })
    // An order staff added for a customer without an email address, while no code can be sent to the number.
    expect(signInFor({ ...order, email: '' }, false)).toBeNull()

    expect(takeSignInStart()).toBeNull()
    startSignInWith(signInFor(order, false)!)
    expect(takeSignInStart()).toEqual({ way: 'email', address: 'meera@example.in' })
    expect(takeSignInStart()).toBeNull()
  })

  it('draws Account alike signed out (a button for the drawer) and signed in (a link)', () => {
    const out = renderToStaticMarkup(h(AccountButton, { signedIn: false }))
    expect(out).toMatch(/^<button type="button" class="([^"]+)" aria-haspopup="dialog" aria-expanded="false">Account<\/button>$/)
    const signedIn = renderToStaticMarkup(h(AccountButton, { signedIn: true, firstName: 'Ananya' }))
    expect(signedIn).toMatch(/^<a class="([^"]+)" aria-label="Account, signed in as Ananya" href="\/account">Account<\/a>$/)
    expect(out.match(/class="([^"]+)"/)?.[1]).toBe(signedIn.match(/class="([^"]+)"/)?.[1])
    expect(renderToStaticMarkup(h(AccountButton, { signedIn: true }))).not.toContain('aria-label')
  })

  it('renders Sign in as a link to the sign-in page until the page is interactive', () => {
    const html = renderToStaticMarkup(h(SignInLink, { next: '/checkout' }))
    expect(html).toMatch(/^<a class="[^"]+" href="\/sign-in\?next=%2Fcheckout">Sign in<\/a>$/)
    expect(renderToStaticMarkup(h(SignInLink, { next: '/checkout' }, 'Sign in to your account'))).toContain('>Sign in to your account</a>')
  })
})
