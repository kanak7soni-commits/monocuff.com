import { afterEach, describe, expect, it, vi } from 'vitest'
import { withoutCookies } from '@/ui/without-cookies'

afterEach(() => vi.unstubAllGlobals())

describe('a browser that keeps no cookies', () => {
  it('is told what they are needed for, before anything is said to be done', () => {
    vi.stubGlobal('navigator', { cookieEnabled: false })
    expect(withoutCookies('keep your bag')).toBe('Your browser does not allow cookies, which are needed to keep your bag. Please allow cookies for this website and try again.')
  })

  it('stands in nobody’s way who keeps them', () => {
    vi.stubGlobal('navigator', { cookieEnabled: true })
    expect(withoutCookies('keep your bag')).toBeUndefined()
  })
})
