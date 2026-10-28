import { execSync } from 'node:child_process'
import { eq } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { jar } from './setup'
import { latestOrderAction } from '@/app/actions/auth'
import { db } from '@/server/db/client'
import { users } from '@/server/db/schema'
import { getLatestOrderNote } from '@/server/latest-order'
import { signInAs } from '@/server/session'

/* "Your latest order" in the sign-in drawer's "You are signed in" (SignIn board), from the seeded orders. */

const env = { ...process.env }

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env, stdio: 'pipe' })
})

beforeEach(() => jar.clear())

async function signIn(mobile: string) {
  const [user] = await db.select().from(users).where(eq(users.mobile, mobile))
  if (!user) throw new Error(`no user ${mobile}`)
  await signInAs(user.id)
}

const monday = new Date('2026-10-26T10:00:00+05:30')

describe('the latest order after signing in', () => {
  it('is nothing for a shopper who is not signed in', async () => {
    expect(await getLatestOrderNote(monday)).toBeNull()
    expect(await latestOrderAction()).toBeNull()
  })

  it("is Ananya's parcel on its way, as on the SignIn board", async () => {
    await signIn('+919820041873')
    expect(await getLatestOrderNote(monday)).toEqual({
      number: 'TN-0396',
      item: 'The Field Trench in Loden, size S (UK 8)',
      meta: 'Order TN-0396, placed 21 October. Arrives Tuesday 27 October.',
      href: '/account/orders/TN-0396',
      linkLabel: 'Track this order',
    })
    expect((await latestOrderAction())?.number).toBe('TN-0396')
  })

  it('is nothing for a customer who has not ordered', async () => {
    await signIn('+919811027364')
    expect(await getLatestOrderNote(monday)).toBeNull()
  })
})
