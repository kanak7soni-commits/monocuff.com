/**
 * The commerce style guide (/styleguide/commerce) is a development aid: served by `next dev` and
 * by local test builds, never by a deployed store.
 */
import { describe, expect, it } from 'vitest'
import { commerceStyleguideAvailable } from '@/app/(internal)/styleguide/commerce/available'

describe('commerce style guide', () => {
  it('is served in development', () => {
    expect(commerceStyleguideAvailable({ NODE_ENV: 'development' })).toBe(true)
    expect(commerceStyleguideAvailable({ NODE_ENV: 'test' })).toBe(true)
  })

  it('is served by a local test build with the test payment gateway', () => {
    expect(commerceStyleguideAvailable({ NODE_ENV: 'production', PAYMENT_PROVIDER: 'test', SITE_URL: 'http://localhost:3212' })).toBe(true)
    expect(commerceStyleguideAvailable({ NODE_ENV: 'production', PAYMENT_PROVIDER: 'test', SITE_URL: 'http://127.0.0.1:3000/' })).toBe(true)
  })

  it('is not found on a deployed store', () => {
    expect(commerceStyleguideAvailable({ NODE_ENV: 'production', PAYMENT_PROVIDER: 'test', SITE_URL: 'https://www.stitchford.com' })).toBe(false)
    expect(commerceStyleguideAvailable({ NODE_ENV: 'production', PAYMENT_PROVIDER: 'razorpay', SITE_URL: 'http://localhost:3000' })).toBe(false)
    expect(commerceStyleguideAvailable({ NODE_ENV: 'production', PAYMENT_PROVIDER: 'test', SITE_URL: 'http://localhost.example.com' })).toBe(false)
    expect(commerceStyleguideAvailable({ NODE_ENV: 'production' })).toBe(false)
  })
})
