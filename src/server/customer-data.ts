import 'server-only'

import { and, eq, inArray, isNotNull, isNull, ne, not, notInArray, or, sql, type SQL } from 'drizzle-orm'
import { SECRET_TEMPLATES } from '@/lib/admin-format'
import { COMPANY, SHORT_FORMS, TITLES } from '@/lib/given-name'
import { db, type Tx } from './db/client'
import {
  carts,
  codBlocks,
  complaints,
  customerNotes,
  newsletterSubscribers,
  notifyRequests,
  orders,
  otpChallenges,
  outbox,
  refunds,
  returns,
  reviews,
  sessions,
  staffActions,
  users,
} from './db/schema'
import { sendAccountClosed } from './messages'
import { accountNewsletter, setAccountNewsletter } from './newsletter'
import { returnOpen } from './returns'
import { recountReviews } from './reviews'

/*
 * Whose data is whose, and erasing it: one way for a customer who asks (Shop, Customers), a guest
 * found by mobile number, and an account not used for years (./unused-accounts.ts). Orders, payments,
 * returns, refunds and invoices stay, as company and tax law ask (/legal/privacy, Data retention);
 * so do answered complaints; everything else that identifies the person goes.
 */

type UserRow = typeof users.$inferSelect
type Reader = Pick<Tx, 'select' | 'selectDistinct'>

/* ───────────────────────── Whose order ───────────────────────── */

/** `customersAddress` (src/lib/given-name.ts) of an order, for lists read from `orders`: the same rules, word for word. */
export const OWN_ADDRESS = (() => {
  const array = (words: readonly string[]) => `'{${words.join(',')}}'::text[]`
  const words = (address: string) =>
    `array(select w from unnest(regexp_split_to_array(lower(${address}->>'fullName'), '[\\s.,;:]+')) with ordinality as t(w, i) where w <> '' and w <> all(${array(TITLES)}) order by i)`
  const called = (name: string) => `(select w from unnest(${name}) with ordinality as t(w, i) where length(w) > 1 and w <> all(${array(SHORT_FORMS)}) order by i limit 1)`
  const within = (name: string, other: string) =>
    `not exists (select from unnest(${name}) x where not exists (select from unnest(${other}) y where x = y or (least(length(x), length(y)) = 1 and left(x, 1) = left(y, 1))))`
  return sql.raw(`(case when billing_address is null or gstin is not null or billing_address->>'fullName' ~* '${COMPANY}' then shipping_address else (
    select case when ${called('a')} = ${called('b')} or ${within('a', 'b')} or ${within('b', 'a')} then shipping_address else billing_address end
    from (select ${words('billing_address')} as a, ${words('shipping_address')} as b) as names
  ) end)`)
})()

/**
 * The orders placed without signing in that are an account's (`order_id`, `user_id`, and `by` which of the
 * two contacts on them): those with the mobile number or confirmed email address that signed the account in
 * when they were placed. An address that was only typed may be someone else's, so it brings no order with
 * it; an order of an erased customer is nobody's. `which` narrows the orders, as `o`.
 *
 * By number and by address apart, and only the accounts that had other contacts read for them: otherwise
 * every order is compared with every account, which takes seconds with a few thousand of each.
 */
export const guestOrdersOfAccounts = (which: SQL = sql`true`) => sql`(
  with contacts as (
    select id, mobile as contact, 'infinity'::timestamptz as until from users where mobile is not null
    union all select id, lower(email), 'infinity' from users where email is not null and email_verified_at is not null
    union all select u.id, f.contact, f.until from users u cross join lateral jsonb_to_recordset(u.former_contacts) as f(contact text, until timestamptz, "signedIn" boolean) where u.former_contacts <> '[]' and f."signedIn"
  ), guest as (
    select o.id, o.mobile, lower(o.email) as email, o.created_at from orders o where o.user_id is null and o.customer_erased_at is null and ${which}
  )
  (select distinct on (g.id) g.id as order_id, c.id as user_id, 'mobile' as by from guest g join contacts c on c.contact = g.mobile and g.created_at < c.until order by g.id, c.until)
  union all
  (select distinct on (g.id) g.id, c.id, 'email' from guest g join contacts c on c.contact = g.email and g.created_at < c.until order by g.id, c.until)
)`

/** Which orders placed without signing in are a customer's: an account's as above, or those of a guest's mobile number that are no account's by that number. */
export function guestOrdersOf(who: UserRow | { mobile: string }): SQL {
  if (!('id' in who)) {
    return and(isNull(orders.userId), isNull(orders.customerErasedAt), eq(orders.mobile, who.mobile), sql`${orders.id} not in (select a.order_id from ${guestOrdersOfAccounts(sql`o.mobile = ${who.mobile}`)} a where a.by = 'mobile')`)!
  }
  const contacts = [who.mobile, who.email?.toLowerCase(), ...who.formerContacts.map((c) => c.contact)].filter((c): c is string => Boolean(c))
  if (!contacts.length) return sql`false`
  const withOne = sql`(${inArray(sql`o.mobile`, contacts)} or ${inArray(sql`lower(o.email)`, contacts)})`
  return sql`${orders.id} in (select a.order_id from ${guestOrdersOfAccounts(withOne)} a where a.user_id = ${who.id})`
}

/** Who a mobile number leads to: the account that signs in with it, or the guest who orders with it, or the account that signed in with it before. */
export async function whoseNumber(tx: Reader, mobile: string): Promise<{ userId: string } | { mobile: string }> {
  const [account] = await tx.select({ id: users.id }).from(users).where(eq(users.mobile, mobile))
  if (account) return { userId: account.id }
  const [guest] = await tx.select({ id: orders.id }).from(orders).where(guestOrdersOf({ mobile })).limit(1)
  if (guest) return { mobile }
  const [before] = await tx.select({ id: users.id }).from(users).where(sql`${users.formerContacts} @> ${JSON.stringify([{ contact: mobile, signedIn: true }])}::jsonb`).limit(1)
  return before ? { userId: before.id } : { mobile }
}

/* ───────────────────────── Whose data ───────────────────────── */

export interface CustomerPerson {
  /** Null for a guest. */
  userId: string | null
  /** E.164. An account's signs it in. */
  mobile: string | null
  email: string | null
  /** The account signs in with the email address (a code sent to it was confirmed); until then it may have been mistyped. */
  emailSignsIn: boolean
  /**
   * The mobile numbers and email addresses that are theirs: what they sign in with (a guest's mobile number),
   * and what they signed in with before, while nobody else has it (another account, or an order that is not
   * theirs and whose customer has not been erased).
   */
  contacts: string[]
  /**
   * The others on their account, now or before, or on their orders, which nobody else has either. They were only
   * typed, and one mistyped is somebody else's: a newsletter subscription, a Notify me request, a complaint or a
   * message there is theirs only when it is about their account, their orders or their returns.
   */
  typed: string[]
  /** The others they gave, which somebody else has too: only what names one of their orders or returns is theirs. */
  shared: string[]
  /** Their orders: placed signed in, or as a guest with what they sign in with. */
  orderIds: string[]
  /** The numbers of their orders and returns, when a contact is shared or was only typed. */
  references: string[]
}

/**
 * Everything that belongs to an account, or to a guest's mobile number. Null when there is no such account or guest
 * order. `confirmed`: staff know that what they only typed is their own, so all that is held for it is theirs too.
 */
export async function customerPerson(tx: Reader, who: { userId: string } | { mobile: string }, { confirmed = false }: { confirmed?: boolean } = {}): Promise<CustomerPerson | null> {
  const [user] = 'userId' in who ? await tx.select().from(users).where(eq(users.id, who.userId)) : []
  if ('userId' in who && !user) return null
  const mobile = user ? user.mobile : 'mobile' in who ? who.mobile : null
  const confirmedEmail = user?.emailVerifiedAt && user.email ? user.email.toLowerCase() : null
  const placed = await tx
    .select({ id: orders.id, number: orders.number, mobile: orders.mobile, email: orders.email })
    .from(orders)
    .where(or(user ? eq(orders.userId, user.id) : undefined, guestOrdersOf(user ?? { mobile: mobile! })))
    .orderBy(orders.createdAt)
  if (!user && !placed.length) return null
  const orderIds = placed.map((o) => o.id)
  const given = [mobile, user?.email, ...(user?.formerContacts.map((c) => c.contact) ?? []), ...placed.flatMap((o) => [o.mobile, o.email])]
  const known = [...new Set(given.filter((c): c is string => Boolean(c)).map((c) => c.toLowerCase()))]
  const theirs = (contact: string) => contact === mobile || contact === confirmedEmail
  const taken = await hadByOthers(tx, known.filter((c) => !theirs(c)), user?.id ?? null, orderIds)
  const shared = known.filter((c) => taken.has(c))
  const before = new Set(user?.formerContacts.filter((c) => c.signedIn).map((c) => c.contact.toLowerCase()))
  const typed = confirmed ? [] : known.filter((c) => !taken.has(c) && !theirs(c) && !before.has(c))
  return {
    userId: user?.id ?? null,
    mobile,
    email: user ? user.email : (placed.at(-1)?.email.toLowerCase() || null),
    emailSignsIn: confirmedEmail !== null,
    contacts: known.filter((c) => !taken.has(c) && !typed.includes(c)),
    typed,
    shared,
    orderIds,
    references: shared.length || typed.length ? [...placed.map((o) => o.number), ...(await returnNumbers(tx, orderIds))] : [],
  }
}

/** Which of these numbers and addresses somebody else has: another account, now or before, or an order that is not one of `orderIds` and whose customer has not been erased. */
async function hadByOthers(tx: Reader, contacts: string[], userId: string | null, orderIds: string[]): Promise<Set<string>> {
  if (!contacts.length) return new Set()
  const [userEmail, orderEmail] = [sql<string | null>`lower(${users.email})`, sql<string>`lower(${orders.email})`]
  const before = sql`exists (select 1 from jsonb_to_recordset(${users.formerContacts}) as f(contact text) where ${inArray(sql`f.contact`, contacts)})`
  const accounts = await tx
    .select({ mobile: users.mobile, email: userEmail, former: users.formerContacts })
    .from(users)
    .where(and(userId ? ne(users.id, userId) : undefined, or(inArray(users.mobile, contacts), inArray(userEmail, contacts), before)))
  const placed = await tx
    .selectDistinct({ mobile: orders.mobile, email: orderEmail })
    .from(orders)
    .where(and(isNull(orders.customerErasedAt), orderIds.length ? notInArray(orders.id, orderIds) : undefined, or(inArray(orders.mobile, contacts), inArray(orderEmail, contacts))))
  const others = new Set([...accounts.flatMap((a) => [a.mobile, a.email, ...a.former.map((c) => c.contact)]), ...placed.flatMap((o) => [o.mobile, o.email])])
  return new Set(contacts.filter((c) => others.has(c)))
}

const returnNumbers = async (tx: Reader, orderIds: string[]) =>
  orderIds.length ? (await tx.select({ number: returns.number }).from(returns).where(inArray(returns.orderId, orderIds))).map((r) => r.number) : []

/** The subject or text of a message names one of these orders or returns: SF-0419, and not SF-04190. */
const names = (references: readonly string[]) => sql`concat_ws(' ', ${outbox.subject}, ${outbox.body}) ~ ${`\\m(${references.join('|')})\\M`}`

/** What an account is told about itself: that its number or address has changed, that it is to be closed. */
const ACCOUNT_NOTICES = ['mobile-changed', 'email-changed', 'account-closing']

/**
 * The messages that are theirs: all that was sent to a contact of their own, what one they share or only typed was
 * sent about their orders and returns, and what one only typed, which no other account has, was sent about the account.
 */
export function messagesOf({ contacts, typed, shared, references }: Pick<CustomerPerson, 'contacts' | 'typed' | 'shared' | 'references'>): SQL {
  const recipient = sql`lower(${outbox.recipient})`
  const others = [...typed, ...shared]
  return (
    or(
      contacts.length ? inArray(recipient, contacts) : undefined,
      others.length && references.length ? and(inArray(recipient, others), names(references)) : undefined,
      typed.length ? and(inArray(recipient, typed), inArray(outbox.template, ACCOUNT_NOTICES)) : undefined,
    ) ?? sql`false`
  )
}

const madeWith = (contacts: string[]) => or(inArray(complaints.mobile, contacts), inArray(complaints.email, contacts))

/** The complaints that are theirs: made with a contact of their own, or about one of their orders with one they share or only typed. */
export function complaintsOf({ contacts, typed, shared, orderIds }: Pick<CustomerPerson, 'contacts' | 'typed' | 'shared' | 'orderIds'>): SQL {
  const others = [...typed, ...shared]
  return or(contacts.length ? madeWith(contacts) : undefined, others.length && orderIds.length ? and(inArray(complaints.orderId, orderIds), madeWith(others)) : undefined) ?? sql`false`
}

/** The addresses on the newsletter's list that joined it beside one of these orders, with the tick at checkout: the order placed nearest to that moment is one of them. */
export const joinedWithOrders = (emails: string[], orderIds: string[]): SQL =>
  emails.length && orderIds.length
    ? and(
        inArray(newsletterSubscribers.email, emails),
        eq(newsletterSubscribers.source, 'checkout'),
        inArray(
          sql`(select o.id from orders o where lower(o.email) = ${newsletterSubscribers.email} and ${newsletterSubscribers.consentAt} between o.created_at - interval '1 minute' and o.created_at + interval '1 minute'
            order by abs(extract(epoch from o.created_at - ${newsletterSubscribers.consentAt})) limit 1)`,
          orderIds,
        ),
      )!
    : sql`false`

/** Not theirs for certain. A complaint without an order, or a message without a subject, compares as null in SQL: that is no. */
const apart = (theirs: SQL) => sql`not coalesce(${theirs}, false)`

/**
 * The numbers and addresses they only typed for which more is held than is theirs for certain: a newsletter
 * subscription, a Notify me request, a complaint, another message. It may be another person's, so it stays out of
 * their file and is not erased with their data unless staff know that the contact is their own (`confirmed` above).
 */
export async function heldForTyped(tx: Reader, person: CustomerPerson): Promise<string[]> {
  const { typed, orderIds, userId } = person
  if (!typed.length) return []
  const recipient = sql<string>`lower(${outbox.recipient})`
  const [account] = userId ? await tx.select().from(users).where(eq(users.id, userId)) : []
  const own = account && (await accountNewsletter(tx, account))?.theirs ? account.email!.toLowerCase() : null
  const joined = await tx
    .select({ contact: newsletterSubscribers.email })
    .from(newsletterSubscribers)
    .where(and(inArray(newsletterSubscribers.email, typed), apart(joinedWithOrders(typed, orderIds))))
  const asked = await tx.selectDistinct({ contact: notifyRequests.contact }).from(notifyRequests).where(inArray(notifyRequests.contact, typed))
  const raised = await tx.select({ mobile: complaints.mobile, email: complaints.email }).from(complaints).where(and(madeWith(typed), apart(complaintsOf(person))))
  const written = await tx.selectDistinct({ contact: recipient }).from(outbox).where(and(inArray(recipient, typed), notInArray(outbox.template, [...SECRET_TEMPLATES]), apart(messagesOf(person))))
  const held = new Set([...joined.map((n) => n.contact).filter((c) => c !== own), ...[...asked, ...written].map((c) => c.contact), ...raised.flatMap((c) => [c.mobile, c.email])])
  return typed.filter((c) => held.has(c))
}

/* ───────────────────────── Erasing it ───────────────────────── */

/** Why the data is still needed, in a sentence: an order on its way, a return, refund or parcel to settle, a complaint to answer. Null when it can be erased. */
export async function stillNeeded(tx: Reader, person: Pick<CustomerPerson, 'orderIds' | 'contacts' | 'typed' | 'shared'>): Promise<string | null> {
  const { orderIds } = person
  if (orderIds.length) {
    const [order] = await tx.select({ number: orders.number }).from(orders).where(and(inArray(orders.id, orderIds), notInArray(orders.status, ['delivered', 'cancelled']))).limit(1)
    if (order) return `Order ${order.number} is still in progress.`
    const [ret] = await tx.select({ number: returns.number }).from(returns).where(and(inArray(returns.orderId, orderIds), returnOpen)).limit(1)
    if (ret) return `Return ${ret.number} is still in progress.`
    const [refund] = await tx.select({ number: orders.number }).from(refunds).innerJoin(orders, eq(orders.id, refunds.orderId)).where(and(inArray(refunds.orderId, orderIds), eq(refunds.status, 'pending'))).limit(1)
    if (refund) return `A refund for order ${refund.number} has not been paid.`
  }
  const [complaint] = await tx.select({ number: complaints.number }).from(complaints).where(and(isNull(complaints.answeredAt), complaintsOf(person))).limit(1)
  return complaint ? `Complaint ${complaint.number} has not been answered.` : null
}

/** A return without the account for its refund. The day it was last changed is the day it was completed, from which the rest is kept (./old-data.ts), so it stays. */
const withoutAccount = { refundAccount: null, updatedAt: sql`${returns.updatedAt}` }

/**
 * Erases everything but the orders and their documents, and tells the customer. Check `stillNeeded`
 * first, in the same transaction. True when a published review went (the caller redraws the shop's pages).
 */
export async function eraseCustomer(tx: Tx, person: CustomerPerson, maskedRef: string): Promise<boolean> {
  const { userId, contacts, typed, orderIds } = person
  let reviewed: number[] = []
  if (orderIds.length) {
    // A guest's bag and wishlist are kept by the browser session that placed the order: one that another customer orders with stays theirs.
    const another = sql`exists (select 1 from orders o where o.session_id = ${sessions.id} and o.customer_erased_at is null and not (${inArray(sql`o.id`, orderIds)}))`
    const browsers = await tx
      .selectDistinct({ id: sessions.id })
      .from(sessions)
      .innerJoin(orders, eq(orders.sessionId, sessions.id))
      .where(and(inArray(orders.id, orderIds), isNull(sessions.userId), not(another)))
    const ids = browsers.map((s) => s.id)
    if (ids.length) {
      await tx.delete(carts).where(inArray(carts.sessionId, ids))
      await tx.delete(sessions).where(inArray(sessions.id, ids))
    }
    await tx.update(orders).set({ customerErasedAt: sql`now()`, sessionId: null, deliveryInstructions: null }).where(inArray(orders.id, orderIds))
    // History keeps which of an order's details staff corrected, without the details themselves.
    await tx
      .update(staffActions)
      .set({ detail: sql`jsonb_set(${staffActions.detail}, '{changes}', (select coalesce(jsonb_agg(jsonb_build_object('field', c->'field')), '[]'::jsonb) from jsonb_array_elements(${staffActions.detail}->'changes') c))` })
      .where(
        and(
          eq(staffActions.entity, 'order'),
          eq(staffActions.action, 'order.details_changed'),
          inArray(staffActions.entityId, tx.select({ number: orders.number }).from(orders).where(inArray(orders.id, orderIds))),
          sql`jsonb_typeof(${staffActions.detail}->'changes') = 'array'`,
        ),
      )
    await tx.update(returns).set(withoutAccount).where(and(inArray(returns.orderId, orderIds), isNotNull(returns.refundAccount)))
  }
  await tx.delete(outbox).where(messagesOf(person))
  if (contacts.length) {
    await tx.delete(notifyRequests).where(inArray(notifyRequests.contact, contacts))
    await tx.delete(newsletterSubscribers).where(inArray(newsletterSubscribers.email, contacts))
    await tx.delete(otpChallenges).where(or(inArray(otpChallenges.mobile, contacts), inArray(otpChallenges.email, contacts)))
  }
  // The newsletter of an address they only typed ends when they joined it themselves: in their account, or beside one of their orders.
  await tx.delete(newsletterSubscribers).where(joinedWithOrders(typed, orderIds))
  const [account] = userId ? await tx.select().from(users).where(eq(users.id, userId)) : []
  if (account) await setAccountNewsletter(tx, account, { email: null, now: new Date() })
  // What staff wrote about them is kept by the number or address on their orders, whoever typed it.
  const given = [...contacts, ...typed]
  if (given.length) {
    await tx.delete(codBlocks).where(inArray(codBlocks.contact, given))
    await tx.delete(customerNotes).where(inArray(customerNotes.mobile, given))
    // A guest is named in History by their number: it is masked there too.
    await tx
      .update(staffActions)
      .set({ entityId: maskedRef })
      .where(and(eq(staffActions.entity, 'customer'), inArray(staffActions.entityId, given.map((c) => c.replace(/^\+/, '')))))
  }
  if (userId) {
    // The sessions, addresses, bag, wishlist and notes go with the account.
    const gone = await tx.delete(reviews).where(eq(reviews.userId, userId)).returning({ productId: reviews.productId, status: reviews.status })
    reviewed = [...new Set(gone.filter((r) => r.status === 'published').map((r) => r.productId))].sort((a, b) => a - b)
    for (const id of reviewed) await recountReviews(tx, id)
    await tx.delete(users).where(eq(users.id, userId))
  }
  await sendAccountClosed({ ...person, hadAccount: Boolean(userId) }, tx)
  return reviewed.length > 0
}

/** How long what was written to an erased customer about their order is kept, once nothing about it is open. */
const KEPT_HOURS = 48

/**
 * The order of an erased customer can still be returned or refunded, and each step writes to them again:
 * messages that name the order or its return, an account to refund to. Once nothing about the order is
 * open, and nothing about it has been written or changed for 48 hours, these go too. Run by the scheduled
 * job, with the accounts not used for years (./unused-accounts.ts).
 */
export async function forgetErasedOrders(): Promise<void> {
  const recent = sql`now() - make_interval(hours => ${KEPT_HOURS}::int)`
  const about = sql`m.recipient in (o.mobile, o.email, lower(o.email))
    and concat_ws(' ', m.subject, m.body) ~ ('\\m(' || concat_ws('|', o.number, (select string_agg(r.number, '|') from returns r where r.order_id = o.id)) || ')\\M')`
  // The erased orders first, being few: asked of every order in one step, this is a slow question.
  const toForget = (which: SQL) => sql`
    with o as materialized (select id, number, mobile, email from orders where customer_erased_at is not null and ${which})
    select o.id, o.number, o.mobile, o.email from o
    where (exists (select 1 from outbox m where ${about}) or exists (select 1 from returns r where r.order_id = o.id and r.refund_account is not null))
      and not exists (select 1 from outbox m where m.created_at > ${recent} and ${about})
      and not exists (select 1 from returns r where r.order_id = o.id and r.updated_at > ${recent})`
  const found = async (via: Pick<Tx, 'execute'>, which: SQL) => (await via.execute(toForget(which))) as unknown as { id: string; number: string; mobile: string; email: string }[]
  for (const { id } of await found(db, sql`true`)) {
    await db.transaction(async (tx) => {
      // Asked again under the order's lock, as every step on it is: nothing opens it, or writes about it, meanwhile.
      await tx.select({ id: orders.id }).from(orders).where(eq(orders.id, id)).for('update')
      const [order] = await found(tx, sql`id = ${id}`)
      const theirs = order && { orderIds: [id], contacts: [], typed: [], shared: [order.mobile, order.email.toLowerCase()], references: [order.number, ...(await returnNumbers(tx, [id]))] }
      if (!theirs || (await stillNeeded(tx, theirs))) return
      await tx.delete(outbox).where(messagesOf(theirs))
      await tx.update(returns).set(withoutAccount).where(and(eq(returns.orderId, id), isNotNull(returns.refundAccount)))
    })
  }
}
