'use server'

import { and, eq, isNull, sql } from 'drizzle-orm'
import { cookies } from 'next/headers'
import { z } from 'zod'
import { db } from '@/server/db/client'
import { categories, notifyRequests, productColours, products, variants } from '@/server/db/schema'
import { sendBackInStockRequestConfirmed } from '@/server/messages'
import { leaveNewsletter, subscribe, unsubscribeEmail } from '@/server/newsletter'
import { coloursOffered, variantOffered } from '@/server/off-shop'
import { normaliseMobile } from '@/server/auth'
import { clientAddress, takeRate, waitPhrase } from '@/server/rate-limit'
import { reaches } from '@/server/senders'
import { getViewer } from '@/server/session'
import { getSettings } from '@/server/site'
import { getShopScope } from '@/server/site/sides'
import { isOnSale } from '@/lib/sides'
import { NEWSLETTER_OFF } from '@/lib/site/settings'
import { store } from '@/theme/store'

const HOUR = 3600

/** The browser's session and network address, for the limits below. */
async function requester() {
  const [viewer, address] = await Promise.all([getViewer(), clientAddress()])
  return { session: viewer?.sessionId ?? null, address }
}

/** The newsletter's form in the footer: the same answer for every address, so nobody learns from it who is or was on the list. */
export async function subscribeAction(email: unknown): Promise<{ ok: true } | { ok: false; message: string }> {
  const parsed = z.string().trim().toLowerCase().max(254).email().safeParse(email)
  if (!parsed.success) return { ok: false, message: 'Enter an email address, for example name@example.in.' }
  if (!(await getSettings()).menus.footer.newsletter.on) return { ok: false, message: NEWSLETTER_OFF }
  const { session, address } = await requester()
  const allowed = await takeRate([
    { bucket: 'newsletter:session', key: session, max: 5, windowSeconds: HOUR },
    { bucket: 'newsletter:address', key: address, max: 20, windowSeconds: HOUR },
  ])
  if (!allowed.ok) return { ok: false, message: `We could not complete your subscription. Please try again in ${waitPhrase(allowed.retryInSeconds)}.` }
  await subscribe(db, parsed.data, 'footer')
  return { ok: true }
}

/** The button on /unsubscribe/<link>: the signed link says whose address leaves, so no sign-in is needed. Pressing it twice is no error. */
export async function unsubscribeAction(_previous: unknown, form: FormData): Promise<{ ok: boolean; message: string }> {
  const link = form.get('link')
  const email = typeof link === 'string' ? unsubscribeEmail(link) : null
  if (!email) return { ok: false, message: 'This link is not valid. Please open the link in our most recent email to you.' }
  await db.transaction((tx) => leaveNewsletter(tx, email))
  return { ok: true, message: 'You have been unsubscribed.' }
}

/**
 * "Notify me" for a sold-out size. Contact is a mobile number or an email address, whichever the
 * shop's messages reach (src/server/senders). Each request is
 * confirmed by a message to that contact, so requests are limited for each contact, browser and
 * network address, and asking twice for the same size sends nothing more.
 */
export async function notifyMeAction(variantId: unknown, contact: unknown): Promise<{ ok: boolean; message: string }> {
  const trimmed = typeof contact === 'string' ? contact.trim().slice(0, 254) : ''
  const mobile = reaches('sms') ? normaliseMobile(trimmed) : null
  const email = reaches('email') && z.string().email().safeParse(trimmed).success ? trimmed.toLowerCase() : null
  const value = mobile ?? email
  if (!value) return { ok: false, message: `Enter ${!reaches('sms') ? 'an email address' : reaches('email') ? 'an email address or a 10-digit mobile number' : 'a 10-digit mobile number'}.` }
  if (typeof variantId !== 'number' || !Number.isSafeInteger(variantId) || variantId < 1 || variantId > 2_147_483_647) {
    return { ok: false, message: 'This item is no longer available.' }
  }
  if (!(await getSettings()).policies.notifyOn) return { ok: false, message: 'Back-in-stock messages are currently unavailable.' }
  const { session, address } = await requester()
  const allowed = await takeRate([
    { bucket: 'notify:contact', key: value, max: 10, windowSeconds: 24 * HOUR },
    { bucket: 'notify:session', key: session, max: 20, windowSeconds: HOUR },
    { bucket: 'notify:address', key: address, max: 40, windowSeconds: HOUR },
  ])
  if (!allowed.ok) {
    return { ok: false, message: `We could not save your request. Please try again in ${waitPhrase(allowed.retryInSeconds)}.` }
  }
  const [row] = await db
    .select({
      name: products.name,
      side: products.side,
      categoryHidden: categories.hidden,
      status: products.status,
      size: variants.size,
      colour: productColours.name,
      colours: coloursOffered,
      offered: sql<boolean>`${variantOffered}`,
    })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .innerJoin(productColours, eq(productColours.id, variants.colourId))
    .where(eq(variants.id, variantId))
  // A piece of a side that is off (SIDES.md §16) or a hidden category (STITCHFORD.md §4.6), or a
  // colour or size not offered, is not on sale: no request is taken. Nor for a
  // draft: it has never been on the shop, and the confirmation would name an unreleased piece to
  // anyone who tries its id, so it answers as an id that does not exist. (An archived piece's
  // request waits until it is on sale again, as it always did.)
  if (!row || row.status === 'draft' || !row.offered || !isOnSale(row, await getShopScope())) {
    return { ok: false, message: 'This item is no longer available.' }
  }
  const [asked] = await db
    .select({ id: notifyRequests.id })
    .from(notifyRequests)
    .where(and(eq(notifyRequests.variantId, variantId), eq(notifyRequests.contact, value), isNull(notifyRequests.notifiedAt)))
    .limit(1)
  if (asked) return { ok: true, message: `We will notify you when ${row.size === 'One size' ? 'this item' : `size ${row.size}`} is back in stock.` }
  await db.insert(notifyRequests).values({ variantId, contact: value })
  // Name the colour when the piece comes in more than one, so the message says which.
  await sendBackInStockRequestConfirmed(value, row.name, row.size, row.colours > 1 ? row.colour : null)
  return { ok: true, message: `We will notify you when ${row.size === 'One size' ? 'this item' : `size ${row.size}`} is back in stock.` }
}

/** Remembers whether the shopper browses Women or Men; nothing while one side is off (the cookie then means nothing, SIDES.md §17.3). */
export async function setSideAction(side: 'women' | 'men'): Promise<void> {
  if (side !== 'women' && side !== 'men') return
  if ((await getShopScope()).only) return
  ;(await cookies()).set(store.storageKeys.side, side, { path: '/', maxAge: 365 * 86_400, sameSite: 'lax' })
}
