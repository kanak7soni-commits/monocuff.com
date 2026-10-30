import { execSync } from 'node:child_process'
import { eq } from 'drizzle-orm'
import { beforeAll, describe, expect, it } from 'vitest'
import { db } from '@/server/db/client'
import { orders, shipments } from '@/server/db/schema'

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: process.env, stdio: 'pipe' })
})

describe('shipments', () => {
  it('refuse a second parcel with the same carrier and AWB', async () => {
    const [shipped] = await db.select().from(shipments).limit(1)
    const [other] = await db.select({ id: orders.id }).from(orders).where(eq(orders.number, 'TN-0371'))
    expect(shipped).toBeDefined()
    await expect(
      db.insert(shipments).values({ orderId: other!.id, carrier: shipped!.carrier, awb: shipped!.awb, events: [] }),
    ).rejects.toMatchObject({ cause: { code: '23505' } })
  })
})
