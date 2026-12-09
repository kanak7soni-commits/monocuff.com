import { describe, expect, it } from 'vitest'
import { authoriseCron, cronResponse } from '@/app/api/cron/authorise'

const SECRET = 'a-very-long-cron-secret-for-the-tests-0418'

describe('authoriseCron', () => {
  it('refuses everything when no secret is configured', () => {
    expect(authoriseCron(`Bearer ${SECRET}`, undefined)).toBe('not-configured')
    expect(authoriseCron(`Bearer ${SECRET}`, '')).toBe('not-configured')
  })
  it('accepts the matching bearer token', () => {
    expect(authoriseCron(`Bearer ${SECRET}`, SECRET)).toBe('ok')
    expect(authoriseCron(`bearer ${SECRET}`, SECRET)).toBe('ok')
  })
  it('denies a missing, malformed or wrong token', () => {
    expect(authoriseCron(null, SECRET)).toBe('denied')
    expect(authoriseCron('', SECRET)).toBe('denied')
    expect(authoriseCron(SECRET, SECRET)).toBe('denied')
    expect(authoriseCron(`Basic ${SECRET}`, SECRET)).toBe('denied')
    expect(authoriseCron(`Bearer ${SECRET}x`, SECRET)).toBe('denied')
    expect(authoriseCron('Bearer short', SECRET)).toBe('denied')
  })
})

describe('cronResponse', () => {
  it('is JSON and never cached', async () => {
    const res = cronResponse({ ok: true, expired: 2 })
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.json()).toEqual({ ok: true, expired: 2 })
  })
})
