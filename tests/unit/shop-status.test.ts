import { describe, expect, it } from 'vitest'
import { statusSettingsSchema } from '@/lib/site/settings'
import { statusFromForm, statusToForm } from '@/lib/site/settings-forms'
import {
  answersWhileClosed,
  istDateTimeFrom,
  istDateTimeValue,
  opensAgainLine,
  opensIn,
  retryAfterSeconds,
  statusAt,
  STANDARD_MESSAGES,
  type ShopStatus,
} from '@/lib/site/shop-status'
import { startingSettings } from '@/lib/site/starting-settings'

/** Monday 28 December 2026, 10 am in India. */
const TEN = '2026-12-28T04:30:00.000Z'
const closed: ShopStatus = { mode: 'closed', message: 'Our online shop is closed for a short while.', opensAt: TEN }
const paused: ShopStatus = { ...closed, mode: 'paused' }
const before = new Date('2026-12-28T04:29:59Z')
const after = new Date(TEN)

describe('whether the shop is open', () => {
  it('starts open, and opens by itself when the time comes', () => {
    expect(startingSettings.status.mode).toBe('open')
    expect(statusAt(closed, before).mode).toBe('closed')
    expect(statusAt(closed, after).mode).toBe('open')
    expect(statusAt(paused, after).mode).toBe('open')
    // Without a time it stays as it is until someone opens it.
    expect(statusAt({ ...closed, opensAt: null }, new Date('2030-01-01')).mode).toBe('closed')
    expect(opensIn(closed, before)).toBe(1000)
    expect(opensIn(closed, new Date('2027-01-01'))).toBe(0)
    expect(opensIn({ ...closed, opensAt: null }, before)).toBeNull()
    expect(opensIn({ ...closed, mode: 'open' }, before)).toBeNull()
  })

  it('says when it opens again, in Indian time', () => {
    expect(opensAgainLine(closed)).toBe('We will open again on Monday 28 December at 10 am.')
    expect(opensAgainLine(paused)).toBe('We will accept orders again from Monday 28 December at 10 am.')
    expect(opensAgainLine({ ...paused, opensAt: null })).toBeNull()
    expect(opensAgainLine({ ...paused, mode: 'open' })).toBeNull()
  })

  it('asks search engines to come back when it opens, within a week, and hourly when no time is set', () => {
    expect(retryAfterSeconds(closed, new Date('2026-12-28T04:00:00Z'))).toBe(1800)
    expect(retryAfterSeconds(closed, before)).toBe(60)
    expect(retryAfterSeconds(closed, new Date('2026-11-01T00:00:00Z'))).toBe(7 * 86_400)
    expect(retryAfterSeconds({ ...closed, opensAt: null }, before)).toBe(3600)
  })

  it('keeps what an order already placed needs, the help and legal pages, and the office, while closed', () => {
    for (const path of ['/account', '/account/orders/SF-0419', '/track', '/order/SF-0419', '/invoice/SF-0419', '/sign-in', '/pay/x', '/checkout/pay/x', '/admin/orders', '/api/cron/expire-orders', '/images/a.jpg', '/robots.txt', '/help/returns', '/help/contact', '/legal/terms', '/legal/privacy']) {
      expect(answersWhileClosed(path), path).toBe(true)
    }
    for (const path of ['/', '/men/oxford-shirts', '/products/the-oxford-shirt', '/bag', '/wishlist', '/checkout', '/helpful', '/journal', '/nothing']) {
      expect(answersWhileClosed(path), path).toBe(false)
    }
  })
})

describe('the office’s form', () => {
  it('holds the date and time in Indian time, both ways', () => {
    expect(istDateTimeValue(TEN)).toBe('2026-12-28T10:00')
    expect(istDateTimeFrom('2026-12-28T10:00')).toBe(TEN)
    expect(istDateTimeFrom('  ')).toBeNull()
    expect(statusSettingsSchema.parse(statusFromForm(statusToForm(closed)))).toEqual(closed)
  })

  it('drops the time of an open shop, and refuses a date it cannot read', () => {
    expect(statusFromForm({ mode: 'open', message: closed.message, opensAt: '2026-12-28T10:00' })).toEqual({ ...closed, mode: 'open', opensAt: null })
    const bad = statusSettingsSchema.safeParse(statusFromForm({ mode: 'closed', message: closed.message, opensAt: 'Monday' }))
    expect(bad.error?.issues[0]).toMatchObject({ path: ['opensAt'], message: 'Enter the date and time, or leave the field blank.' })
    expect(statusSettingsSchema.safeParse({ mode: 'shut', message: closed.message, opensAt: null }).success).toBe(false)
    expect(statusSettingsSchema.safeParse({ ...closed, message: ' ' }).success).toBe(false)
  })

  it('offers messages that can be saved as they are', () => {
    for (const [mode, message] of Object.entries(STANDARD_MESSAGES)) expect(statusSettingsSchema.safeParse({ mode, message, opensAt: null }).success).toBe(true)
  })
})
