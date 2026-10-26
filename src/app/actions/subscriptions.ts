'use server'

import { eq } from 'drizzle-orm'
import { cookies } from 'next/headers'
import { z } from 'zod'
import { db } from '@/server/db/client'
import { newsletterSubscribers, notifyRequests, products, variants } from '@/server/db/schema'
import { sendBackInStockRequestConfirmed } from '@/server/messages'
import { normaliseMobile } from '@/server/auth'

export async function subscribeAction(email: string): Promise<{ ok: boolean; message: string }> {
  const parsed = z.string().trim().toLowerCase().email().safeParse(email)
  if (!parsed.success) return { ok: false, message: 'Enter an email address, for example name@example.in.' }
  await db.insert(newsletterSubscribers).values({ email: parsed.data, source: 'footer' }).onConflictDoNothing()
  return { ok: true, message: 'Thank you. The next letter will reach you at the start of the month.' }
}

/** "Notify me" for a sold-out size. Contact is a mobile number or an email address. */
export async function notifyMeAction(variantId: number, contact: string): Promise<{ ok: boolean; message: string }> {
  const trimmed = contact.trim()
  const mobile = normaliseMobile(trimmed)
  const email = z.string().email().safeParse(trimmed).success ? trimmed.toLowerCase() : null
  const value = mobile ?? email
  if (!value) return { ok: false, message: 'Enter a mobile number or an email address.' }
  const [row] = await db
    .select({ name: products.name, size: variants.size })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .where(eq(variants.id, variantId))
  if (!row) return { ok: false, message: 'This item is no longer available.' }
  await db.insert(notifyRequests).values({ variantId, contact: value })
  await sendBackInStockRequestConfirmed(value, row.name, row.size)
  return { ok: true, message: `We will let you know when size ${row.size} is back.` }
}

/** Remembers whether the shopper browses Women or Men. */
export async function setSideAction(side: 'women' | 'men'): Promise<void> {
  ;(await cookies()).set('tenter_side', side, { path: '/', maxAge: 365 * 86_400, sameSite: 'lax' })
}
