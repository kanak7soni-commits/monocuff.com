import 'server-only'

import { and, eq, isNotNull, ne, sql, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import { customerRef, guestRef, maskedMobile } from '@/lib/admin-customers'
import { maskedEmail } from '@/lib/admin-newsletter'
import { asSeen } from '@/lib/admin-products'
import { invalid, refused, type AdminFailure, type AdminResult } from '@/lib/admin-result'
import { EXAMPLE_ORDER_NUMBER } from '@/lib/ids'
import { formerContactsAfter } from '@/lib/former-contacts'
import { customerTold, isReached } from '@/lib/updates'
import { normaliseMobile } from '../auth'
import { codBlocked, offerCod, stopCod } from '../cod-blocks'
import { customerPerson, eraseCustomer, guestOrdersOf, guestOrdersOfAccounts, stillNeeded, whoseNumber, type CustomerPerson } from '../customer-data'
import { customerReach } from '../customer-reach'
import type { Tx } from '../db/client'
import { customerNotes, orders, otpChallenges, sessions, users } from '../db/schema'
import { sendEmailChanged, sendMobileChanged } from '../messages'
import { leaveNewsletter, setAccountNewsletter } from '../newsletter'
import { transactOnce } from '../once'
import { stopWhatsappOnOrders } from '../order-updates'
import { expireReviews } from '../reviews'
import { getSettings } from '../site'
import { normaliseOrderNumber } from '../track'
import { recordAction } from './audit'
import { can, type Permission } from './permissions'
import type { Actor } from './refunds'
import { refusalFor } from './session'
import { Refusal, transact } from './tx'

/*
 * What staff change about a customer (Shop, Customers): their name, mobile number and email address,
 * cash on delivery, a consent withdrawn at their request, notes, and closing the account and erasing
 * the data. A customer is an account (by id) or a guest (by mobile number). History keeps numbers and
 * addresses masked, as it outlives the data.
 */

const NOT_FOUND = 'This customer could not be found. Please reload the page.'
const ORDER_NUMBER_PROBLEM = `Enter an order number, for example ${EXAMPLE_ORDER_NUMBER}.`
const customer = z.string().transform((raw, ctx) => {
  const ref = customerRef(raw)
  if (!ref) ctx.addIssue({ code: 'custom', message: NOT_FOUND })
  return ref ?? z.NEVER
})

function denied(actor: Actor, permission: Permission): AdminResult | null {
  return can(actor.role, permission) ? null : refused(refusalFor(permission))
}

/** The customer, with the account's row locked, or a refusal. `confirmed`: with all that is held for what they only typed (`customerPerson`). */
async function find(tx: Tx, raw: z.output<typeof customer>, confirmed = false): Promise<CustomerPerson> {
  const who = raw.kind === 'account' ? { userId: raw.id } : await whoseNumber(tx, raw.mobile)
  if ('userId' in who) await tx.select({ id: users.id }).from(users).where(eq(users.id, who.userId)).for('update')
  const person = await customerPerson(tx, who, { confirmed })
  if (!person) throw new Refusal(refused(NOT_FOUND))
  return person
}

/** What History calls them: the account's id, or the guest's number. */
const entityOf = (person: CustomerPerson) => person.userId ?? guestRef(person.mobile!)
const whoIs = (person: { mobile: string | null; email: string | null }) => (person.mobile ? maskedMobile(person.mobile) : person.email ? maskedEmail(person.email) : null)

/* ───────────────────────── Name, mobile number and email address ───────────────────────── */

const editSchema = z.object({
  customer,
  /** The name, number and address the form was opened with (`asSeen`): the customer's page always sends them. */
  seen: z.string().optional(),
  name: z.string().trim().max(80, 'Use 80 characters or fewer.'),
  mobile: z
    .string()
    .trim()
    .transform((v, ctx) => {
      if (!v) return null
      const mobile = normaliseMobile(v)
      if (!mobile) ctx.addIssue({ code: 'custom', message: 'Enter a 10-digit mobile number, for example 98200 41873.' })
      return mobile
    }),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254)
    .refine((v) => !v || z.string().email().safeParse(v).success, 'Enter an email address, for example name@example.in.')
    .transform((v) => v || null),
  reason: z.string().trim().min(3, 'Enter the reason for the change.').max(300, 'Use 300 characters or fewer.'),
})

const beside = (field: string, message: string) => new Refusal({ ok: false, message: 'Please check the details.', fieldErrors: { [field]: message } })

/**
 * Changes an account's name, mobile number or email address (customers.edit), with the reason kept in
 * History. What the customer signs in with (the mobile number; the email address once a code sent to it
 * was confirmed) can be changed but not removed, and belongs to one account; an address that only
 * receives messages may be given on several. Changing either signs the customer out everywhere, and
 * they are told at the old and the new one, or staff that they are to tell them by phone when no message about
 * a new number can reach them. What they had before is kept with the account, and erased with it.
 * Refused when the details have changed since the page was opened (`seen`), by a colleague or by the
 * customer in their account: an old page would put the old number back.
 */
export async function editCustomer(actor: Actor, raw: unknown): Promise<AdminResult> {
  const no = denied(actor, 'customers.edit')
  if (no) return no
  const parsed = editSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const { seen, name, mobile, email, reason } = parsed.data
  return transact(async (tx): Promise<AdminResult> => {
    const person = await find(tx, parsed.data.customer)
    if (!person.userId) return refused('A guest has no account to edit.')
    const [user] = await tx.select().from(users).where(eq(users.id, person.userId))
    if (seen !== undefined && seen !== asSeen(user!.name, user!.mobile, user!.email?.toLowerCase() ?? null)) {
      return { ok: false, conflict: true, message: 'These details have been changed since you opened them. Open the latest version to see the changes.' }
    }
    if (user!.mobile && !mobile) throw beside('mobile', 'Enter the mobile number. The customer uses it to sign in.')
    const emailSignsIn = Boolean(user!.email && user!.emailVerifiedAt)
    if (emailSignsIn && !email) throw beside('email', 'Enter the email address. The customer uses it to sign in.')
    const changed = { name: (name || null) !== user!.name, mobile: mobile !== user!.mobile, email: email !== (user!.email?.toLowerCase() ?? null) }
    if (!changed.name && !changed.mobile && !changed.email) return refused('No details have been changed.')
    const taken = async (field: 'mobile' | 'email', value: string) => {
      const same = field === 'mobile' ? eq(users.mobile, value) : and(eq(sql`lower(${users.email})`, value), isNotNull(users.emailVerifiedAt))
      const [other] = await tx.select({ id: users.id }).from(users).where(and(same, ne(users.id, user!.id))).limit(1)
      if (other) throw beside(field, field === 'mobile' ? 'This mobile number belongs to another account.' : 'This email address belongs to another account.')
    }
    if (changed.mobile && mobile) await taken('mobile', mobile)
    if (changed.email && email && emailSignsIn) await taken('email', email)
    const noCash = await codBlocked([user!.mobile, user!.email], tx)
    const now = new Date()

    await tx
      .update(users)
      .set({ name: name || null, mobile, email, formerContacts: formerContactsAfter(user!, { mobile, email }, now), ...(changed.email && emailSignsIn ? { emailVerifiedAt: now } : {}) })
      .where(eq(users.id, user!.id))
    // Notes made on the number, when they ordered as a guest, are kept on the account.
    if (changed.mobile && user!.mobile) await tx.update(customerNotes).set({ userId: user!.id, mobile: null }).where(eq(customerNotes.mobile, user!.mobile))
    // The choice about cash on delivery stays with the customer.
    if (noCash) {
      await offerCod(tx, person)
      await stopCod(tx, [mobile, email])
    }
    const signedOut = changed.mobile || (changed.email && emailSignsIn)
    if (signedOut) await tx.delete(sessions).where(eq(sessions.userId, user!.id))
    if (changed.mobile) {
      if (user!.mobile) await tx.delete(otpChallenges).where(eq(otpChallenges.mobile, user!.mobile))
      await sendMobileChanged({ was: user!.mobile, now: mobile!, email }, tx)
    }
    if (changed.email) {
      if (user!.email) await tx.delete(otpChallenges).where(eq(otpChallenges.email, user!.email.toLowerCase()))
      if (email) await sendEmailChanged({ was: user!.email, now: email, signsIn: emailSignsIn }, tx)
    }
    const newsletter = changed.email ? await setAccountNewsletter(tx, user!, { email, now }) : null
    await recordAction(tx, actor, 'customer.updated', 'customer', user!.id, { changed: Object.entries(changed).filter(([, yes]) => yes).map(([field]) => field), reason })
    const reach = customerReach({ email: email ?? '', whatsapp: false }, await getSettings())
    const byPhone = changed.mobile && !isReached(reach) ? ` ${customerTold(reach, [], [], 'customer')}` : ''
    const updated = `${signedOut ? 'Customer updated and signed out on all devices.' : 'Customer updated.'}${byPhone}`
    const ended = email && newsletter?.had && !newsletter.has
    return {
      ok: true,
      message: ended ? `${updated} The new email address has been unsubscribed from the newsletter, so the customer no longer receives it. To subscribe it again at their request, use Newsletter, Add a subscriber.` : updated,
    }
  }).catch((error: unknown) => {
    // Another change took the number or address in this very moment.
    const code = (error as { code?: string; cause?: { code?: string } }).code ?? (error as { cause?: { code?: string } }).cause?.code
    if (code === '23505') return refused('This mobile number or email address now belongs to another account. Please reload the page.')
    throw error
  })
}

/* ───────────────────────── Cash on delivery, consents, notes ───────────────────────── */

const codSchema = z.object({ customer, offered: z.enum(['yes', 'no']) })

/** Whether the customer is offered cash on delivery (customers.edit): stopped for the number and address they use now, checkout shows the other ways only; offered again, no number or address of theirs is stopped. */
export async function setCustomerCod(actor: Actor, raw: unknown): Promise<AdminResult> {
  const no = denied(actor, 'customers.edit')
  if (no) return no
  const parsed = codSchema.safeParse(raw)
  if (!parsed.success) return refused(NOT_FOUND)
  const blocked = parsed.data.offered === 'no'
  return transact(async (tx): Promise<AdminResult> => {
    const person = await find(tx, parsed.data.customer)
    await (blocked ? stopCod(tx, [person.mobile, person.email]) : offerCod(tx, person))
    await recordAction(tx, actor, blocked ? 'customer.cod_stopped' : 'customer.cod_allowed', 'customer', entityOf(person))
    return { ok: true, message: blocked ? 'Cash on delivery is no longer offered to this customer.' : 'Cash on delivery is offered to this customer again.' }
  })
}

const consentSchema = z.object({ customer, which: z.enum(['newsletter', 'whatsapp']) })

/** Withdraws a consent at the customer's request (customers.edit): updates on WhatsApp end for the orders still on their way too. One is given only by the customer. */
export async function withdrawConsent(actor: Actor, raw: unknown): Promise<AdminResult> {
  const no = denied(actor, 'customers.edit')
  if (no) return no
  const parsed = consentSchema.safeParse(raw)
  if (!parsed.success) return refused(NOT_FOUND)
  const { which } = parsed.data
  return transact(async (tx): Promise<AdminResult> => {
    const person = await find(tx, parsed.data.customer)
    if (which === 'newsletter') {
      // An account's own newsletter ends as on its page; an address it only typed may be somebody else's subscription.
      const [account] = person.userId ? await tx.select().from(users).where(eq(users.id, person.userId)) : []
      const left = account ? (await setAccountNewsletter(tx, account, { email: account.email, on: false, now: new Date() })).had : person.email !== null && (await leaveNewsletter(tx, person.email))
      if (!left) return refused('This customer is not subscribed to the newsletter.')
    } else if (person.userId) {
      await tx.update(users).set({ marketingWhatsappConsentAt: null }).where(eq(users.id, person.userId))
      await stopWhatsappOnOrders(tx, person.userId)
    }
    await recordAction(tx, actor, 'customer.consent_withdrawn', 'customer', entityOf(person), { which })
    return { ok: true, message: which === 'newsletter' ? 'Unsubscribed from the newsletter.' : 'WhatsApp updates stopped.' }
  })
}

const noteSchema = z.object({ number: customer, body: z.string().trim().min(1, 'Enter a note.').max(1000, 'Use 1,000 characters or fewer.') })

/** An internal note on the customer, shown on their page and their orders, never to them. Needs orders.note. */
export async function addCustomerNote(actor: Actor, raw: unknown): Promise<AdminResult> {
  const no = denied(actor, 'orders.note')
  if (no) return no
  const parsed = noteSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  return transactOnce(raw, parsed.data, async (tx): Promise<AdminResult> => {
    const person = await find(tx, parsed.data.number)
    await tx.insert(customerNotes).values({ userId: person.userId, mobile: person.userId ? null : person.mobile, staffId: actor.id, body: parsed.data.body })
    await recordAction(tx, actor, 'customer.note_added', 'customer', entityOf(person))
    return { ok: true, message: 'Note added.' }
  })
}

/* ───────────────────────── An order added to the account ───────────────────────── */

const orderSchema = z.object({
  customer,
  // As typed on the telephone: "SF-0396", "sf0396" or "396".
  number: z.string({ error: ORDER_NUMBER_PROBLEM }).transform((raw, ctx) => {
    const number = normaliseOrderNumber(raw)
    if (!number) ctx.addIssue({ code: 'custom', message: ORDER_NUMBER_PROBLEM })
    return number ?? z.NEVER
  }),
})

/**
 * The order a customer names, when it can be added to their account: placed without signing in, with a
 * mobile number or email address they sign in with, or the address on their account that no code has
 * confirmed (staff have spoken to them, and see the name on the order first). A refusal beside the
 * number otherwise.
 */
async function orderToAdd(tx: Tx, input: z.output<typeof orderSchema>) {
  const person = await find(tx, input.customer)
  const [user] = person.userId ? await tx.select().from(users).where(eq(users.id, person.userId)) : []
  if (!user) throw new Refusal(refused('A guest has no account to add an order to.'))
  const [order] = await tx.select().from(orders).where(eq(orders.number, input.number)).for('update')
  if (!order) throw beside('number', `Order ${input.number} could not be found.`)
  if (order.userId === user.id) throw beside('number', `Order ${order.number} is already in this account.`)
  if (order.userId) throw beside('number', `Order ${order.number} is in another customer’s account.`)
  if (order.customerErasedAt) throw beside('number', `The personal data on order ${order.number} has been erased, so it cannot be added to an account.`)
  if (!order.placedAt) throw beside('number', `Order ${order.number} was not paid for, so it cannot be added.`)
  const signsIn = async (who: SQL) => (await tx.select({ id: orders.id }).from(orders).where(and(eq(orders.id, order.id), who))).length > 0
  const theirs = await signsIn(guestOrdersOf(user))
  if (!theirs && (await signsIn(sql`exists (select 1 from ${guestOrdersOfAccounts(sql`o.id = ${order.id}`)} a)`))) {
    throw beside('number', `The mobile number or email address on order ${order.number} belongs to another customer’s account. Please add the order to that account instead.`)
  }
  if (!theirs && order.email.toLowerCase() !== user.email?.toLowerCase()) throw beside('number', `Order ${order.number} was placed with a different mobile number and email address, so it cannot be added to this account.`)
  return { person, order }
}

export interface OrderToAdd {
  number: string
  name: string
  placedAt: Date
  total: number
}

/** The order staff are about to add to an account, to check with the customer first (customers.edit). */
export async function findOrderToAdd(actor: Actor, raw: unknown): Promise<AdminResult<{ order: OrderToAdd }>> {
  const no = denied(actor, 'customers.edit')
  if (no) return no as AdminFailure
  const parsed = orderSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  return transact(async (tx): Promise<AdminResult<{ order: OrderToAdd }>> => {
    const { order } = await orderToAdd(tx, parsed.data)
    return { ok: true, order: { number: order.number, name: order.shippingAddress.fullName, placedAt: order.placedAt!, total: order.total } }
  })
}

/** Adds an order placed without signing in to the customer's account (customers.edit), so that they can follow and return it there. */
export async function addOrderToCustomer(actor: Actor, raw: unknown): Promise<AdminResult> {
  const no = denied(actor, 'customers.edit')
  if (no) return no
  const parsed = orderSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  return transact(async (tx): Promise<AdminResult> => {
    const { person, order } = await orderToAdd(tx, parsed.data)
    await tx.update(orders).set({ userId: person.userId }).where(eq(orders.id, order.id))
    await recordAction(tx, actor, 'customer.order_added', 'customer', entityOf(person), { number: order.number })
    return { ok: true, message: `Order ${order.number} added to this account.` }
  })
}

/* ───────────────────────── Closing the account and erasing the data ───────────────────────── */

/**
 * Closes the account, or forgets a guest (customers.edit): src/server/customer-data.ts says what goes and what the law
 * keeps. `confirmed`: staff know that the addresses the customer only typed are theirs, so all that is held for them goes too.
 */
export async function eraseByStaff(actor: Actor, raw: unknown): Promise<AdminResult> {
  const no = denied(actor, 'customers.edit')
  if (no) return no
  const parsed = z.object({ customer, confirmed: z.literal('on').optional() }).safeParse(raw)
  if (!parsed.success) return refused(NOT_FOUND)
  const confirmed = parsed.data.confirmed === 'on'
  let redraw = false
  const result = await transact(async (tx): Promise<AdminResult> => {
    const person = await find(tx, parsed.data.customer, confirmed)
    const needed = await stillNeeded(tx, person)
    if (needed) return refused(`${needed} Please erase the data once it is complete.`)
    const masked = whoIs(person) ?? 'A customer'
    redraw = await eraseCustomer(tx, person, masked)
    await recordAction(tx, actor, 'customer.erased', 'customer', person.userId ?? masked, { who: masked, orders: person.orderIds.length, ...(confirmed ? { confirmed } : {}) })
    return { ok: true, message: person.userId ? 'Account closed and personal data erased.' : 'Personal data erased.' }
  })
  if (redraw) expireReviews()
  return result
}
