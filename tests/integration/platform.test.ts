import { execSync } from 'node:child_process'
import { and, eq } from 'drizzle-orm'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { jar } from './setup'
import { db } from '@/server/db/client'
import { orders, products, variants } from '@/server/db/schema'
import { addToBag } from '@/server/cart'
import { placeOrder } from '@/server/orders'

// Outside a Next.js request there is no request store, so connection() is a no-op here.
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => {} }))

const SECRET = 'integration-cron-secret-integration-cron-secret'
const env = { ...process.env }

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env, stdio: 'pipe' })
})
beforeEach(() => jar.clear())
afterEach(() => vi.unstubAllEnvs())

/** The cron route, freshly imported so src/server/env.ts reads the stubbed CRON_SECRET. */
async function cronRoute(secret: string) {
  vi.resetModules()
  vi.stubEnv('CRON_SECRET', secret)
  return import('@/app/api/cron/expire-orders/route')
}

function post(authorization?: string) {
  return new Request('http://localhost/api/cron/expire-orders', {
    method: 'POST',
    headers: authorization ? { authorization } : {},
  })
}

async function placeUnpaidOrder(): Promise<string> {
  const [variant] = await db
    .select({ id: variants.id })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(and(eq(products.slug, 'the-striped-cuban'), eq(variants.size, 'M')))
  await addToBag(variant!.id)
  const result = await placeOrder({
    mobile: '98200 41873',
    email: 'guest.shopper@gmail.com',
    whatsappUpdates: false,
    newsletter: false,
    address: {
      fullName: 'Kabir Mehta',
      pin: '110017',
      line1: 'C-42, Panchsheel Park',
      line2: 'Near Shiv Mandir',
      city: 'New Delhi',
      stateCode: '07',
    },
    billingSame: true,
    deliveryMethod: 'standard',
    payment: { method: 'card' },
  })
  if (!result.ok) throw new Error(result.message)
  await db.update(orders).set({ paymentDueBy: new Date(Date.now() - 60_000) }).where(eq(orders.number, result.orderNumber))
  return result.orderNumber
}

describe('GET /api/health', () => {
  it('answers once the database responds, and is never cached', async () => {
    const { GET } = await import('@/app/api/health/route')
    const res = await GET()
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.json()).toEqual({ ok: true })
  })

  it('answers that the shop is not ready when a setting of the host is invalid', async () => {
    vi.resetModules()
    vi.stubEnv('CRON_SECRET', 'too-short')
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { GET } = await import('@/app/api/health/route')
    const res = await GET()
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ ok: false })
    expect(String(log.mock.calls[0]![1])).toContain('CRON_SECRET must be at least 32 characters')
    log.mockRestore()
  })

  it('has the settings read as the server starts, so an invalid one stops the start with its reason', async () => {
    vi.resetModules()
    vi.stubEnv('NEXT_RUNTIME', 'nodejs')
    vi.stubEnv('CRON_SECRET', 'too-short')
    const { register } = await import('@/instrumentation')
    await expect(register()).rejects.toThrow('CRON_SECRET must be at least 32 characters')
    vi.resetModules()
    vi.stubEnv('CRON_SECRET', SECRET)
    await expect((await import('@/instrumentation')).register()).resolves.toBeUndefined()
  })
})

describe('POST /api/cron/expire-orders', () => {
  it('is switched off when CRON_SECRET is not set', async () => {
    const { POST } = await cronRoute('')
    const res = await POST(post(`Bearer ${SECRET}`))
    expect(res.status).toBe(503)
    expect(await res.json()).toMatchObject({ ok: false })
  })

  it('refuses requests without the bearer token', async () => {
    const { POST } = await cronRoute(SECRET)
    const missing = await POST(post())
    expect(missing.status).toBe(401)
    expect(missing.headers.get('www-authenticate')).toBe('Bearer')
    const wrong = await POST(post('Bearer not-the-secret-not-the-secret-not-the-secret'))
    expect(wrong.status).toBe(401)
  })

  it('cancels unpaid orders whose payment window has closed', async () => {
    const number = await placeUnpaidOrder()
    const { POST } = await cronRoute(SECRET)
    const res = await POST(post(`Bearer ${SECRET}`))
    expect(res.status).toBe(200)
    const body = (await res.json()) as { ok: boolean; expired: number; messagesSent: number }
    expect(body).toMatchObject({ ok: true, messagesSent: 0 })
    expect(body.expired).toBeGreaterThanOrEqual(1)
    const [order] = await db.select({ status: orders.status }).from(orders).where(eq(orders.number, number))
    expect(order!.status).toBe('cancelled')
  })

  it('does the rest when one part of it fails, and says which failed', async () => {
    vi.doMock('@/server/orders', () => ({ expireStaleOrders: () => Promise.reject(new Error('The database is busy.')) }))
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const { POST } = await cronRoute(SECRET)
      const res = await POST(post(`Bearer ${SECRET}`))
      expect(res.status).toBe(500)
      expect(await res.json()).toEqual({
        ok: false,
        message: 'The scheduled job did not finish: expiring orders. See the server log.',
        expired: null,
        messagesSent: 0,
        messagesWaiting: 0,
        notified: expect.any(Number),
        oldData: {
          accessEntries: expect.any(Number),
          complaints: expect.any(Number),
          messages: expect.any(Number),
          notifyRequests: expect.any(Number),
          returns: expect.any(Number),
          sentForms: expect.any(Number),
          sessions: expect.any(Number),
          signInCodes: expect.any(Number),
        },
        pruned: expect.any(Number),
        staffSessionsEnded: expect.any(Number),
        unusedAccounts: { closed: expect.any(Number), noticed: expect.any(Number) },
      })
    } finally {
      vi.doUnmock('@/server/orders')
      log.mockRestore()
    }
  })
})

describe('cron by GET', () => {
  it('accepts GET with the bearer token, for schedulers that cannot POST', async () => {
    const { GET } = await cronRoute(SECRET)
    const res = await GET(new Request('http://localhost/api/cron/expire-orders', { headers: { authorization: `Bearer ${SECRET}` } }))
    expect(res.status).toBe(200)
    const denied = await GET(new Request('http://localhost/api/cron/expire-orders'))
    expect(denied.status).toBe(401)
  })
})
