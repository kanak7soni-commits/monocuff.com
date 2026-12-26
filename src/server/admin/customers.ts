import 'server-only'

import { and, asc, desc, eq, inArray, or, sql, type SQL } from 'drizzle-orm'
import { customerRef, guestRef, LAST_ORDERS, ORDER_COUNTS } from '@/lib/admin-customers'
import { likePattern, orderNumberFromSearch } from '@/lib/admin-orders'
import { variantTitle } from '@/lib/admin-products'
import { pageWindow, type SortState } from '@/lib/admin-query'
import { customersAddress } from '@/lib/given-name'
import { rupees, sum, type Paise } from '@/lib/money'
import { stateByCode } from '@/lib/states'
import { formatMobile } from '../auth'
import { codBlocked, codContacts } from '../cod-blocks'
import { customerPerson, guestOrdersOf, guestOrdersOfAccounts, heldForTyped, OWN_ADDRESS, whoseNumber } from '../customer-data'
import { db } from '../db/client'
import { addresses, customerNotes, newsletterSubscribers, notifyRequests, orders, productColours, products, returnLines, returns, staff, users, variants } from '../db/schema'
import { accountNewsletter } from '../newsletter'
import { refundedOffTotals } from './refunds'

/*
 * Customers in the office (ADMIN.md, screen 7): everyone with an account, and everyone who ordered as
 * a guest (one row for each mobile number no account has), found by name, mobile number, email address
 * or one of their order numbers, and one customer's contact details, consents, saved addresses, orders,
 * returns, Notify me requests and notes. Reading needs `customers.view` (every role); what staff change
 * is in ./customer-changes.ts.
 *
 * "Orders" are orders placed (paid, or confirmed for cash on delivery); checkouts never paid for
 * are left out. "Spent" adds up the stored totals of orders placed and not cancelled. An order whose
 * customer had their data erased stays in Orders and belongs to nobody here.
 */

export const CUSTOMER_PAGE_SIZE = 50
export const CUSTOMER_SORTS = ['joined', 'name', 'orders', 'spent', 'last'] as const
export type CustomerSort = (typeof CUSTOMER_SORTS)[number]

type OrderRow = typeof orders.$inferSelect
type ReturnRow = typeof returns.$inferSelect

export interface CustomerFilter {
  /** A name, mobile number (however typed), email address, or an order number of theirs. */
  q?: string
  kind?: 'account' | 'guest'
  /** Values of src/lib/admin-customers.ts: ORDER_COUNTS, SPENT_FROM, LAST_ORDERS, NEWSLETTER_CHOICES. */
  orders?: string
  spent?: string
  last?: string
  newsletter?: string
  sort?: SortState<CustomerSort>
  page?: number
  pageSize?: number
}

export interface CustomerListRow {
  /** The account's id, or a guest's mobile number without the plus: the customer's address in the office. */
  id: string
  kind: 'account' | 'guest'
  name: string | null
  email: string | null
  /** E.164. */
  mobile: string | null
  city: string | null
  /** When the account was made, or a guest first ordered. */
  joinedAt: Date
  orders: number
  spent: Paise
  lastOrderAt: Date | null
  newsletter: boolean
}

/**
 * Accounts and guests as one list. A guest is a mobile number that placed orders without signing in,
 * unless they are an account's (src/server/customer-data.ts): those orders are on the account's page.
 * A replacement sent free of charge is on its customer's page, and is not counted as an order.
 *
 * Whose name an order is in (OWN_ADDRESS) is worked out apart, once and only for the orders billed to
 * another address: the database expects it to cost more than all the rest of an order, and prepares a
 * statement that seems so costly for seconds before it runs it.
 */
const people = sql`(
  with own as materialized (
    select id, ${OWN_ADDRESS} as address from orders where billing_address is not null and gstin is null
  ), placed as not materialized (
    select o.*, coalesce(own.address, o.shipping_address) as address from orders o left join own on own.id = o.id where o.placed_at is not null
  )
  select u.id::text as id, 'account' as kind, u.name, u.email, u.mobile, u.created_at as joined,
    coalesce(o.orders, 0)::int as orders, coalesce(o.spent, 0)::bigint as spent, o.last_order,
    coalesce((select a.city from addresses a where a.user_id = u.id order by a.is_default desc, a.created_at desc limit 1), o.city) as city,
    (select string_agg(f.contact, ' ') from jsonb_to_recordset(u.former_contacts) as f(contact text)) as former,
    case when u.email_verified_at is not null or u.marketing_email_consent_at is not null then lower(u.email) end as subscriber
  from users u
  left join (
    select user_id, count(*) filter (where source <> 'replacement') as orders, sum(total) filter (where status <> 'cancelled') as spent, max(placed_at) filter (where source <> 'replacement') as last_order,
      (array_agg(address->>'city' order by placed_at desc) filter (where address->>'city' <> ''))[1] as city
    from placed where user_id is not null group by user_id
  ) o on o.user_id = u.id
  union all
  select substr(o.mobile, 2), 'guest', (array_agg(o.address->>'fullName' order by o.placed_at desc))[1], (array_agg(nullif(lower(o.email), '') order by o.placed_at desc))[1], o.mobile, min(o.placed_at),
    (count(*) filter (where o.source <> 'replacement'))::int, coalesce(sum(o.total) filter (where o.status <> 'cancelled'), 0)::bigint, max(o.placed_at) filter (where o.source <> 'replacement'),
    (array_agg(o.address->>'city' order by o.placed_at desc) filter (where o.address->>'city' <> ''))[1], null, (array_agg(nullif(lower(o.email), '') order by o.placed_at desc))[1]
  from placed o
  where o.user_id is null and o.customer_erased_at is null
    and o.id not in (select a.order_id from ${guestOrdersOfAccounts()} a)
  group by o.mobile
)`
/** Whether they receive the newsletter: an account at an address it signs in with or joined with, as its own page says (`accountNewsletter`); one it only typed may be somebody else's. */
const subscribedNow = sql`exists (select 1 from newsletter_subscribers n where n.email = p.subscriber and n.unsubscribed_at is null)`

function conditions(filter: CustomerFilter): SQL {
  const where: SQL[] = []
  const q = filter.q?.trim()
  if (q) {
    // What an account signed in with before finds it too.
    const match: SQL[] = [sql`p.name ilike ${likePattern(q)}`, sql`p.email ilike ${likePattern(q)}`, sql`p.former ilike ${likePattern(q)}`]
    // A mobile number however it is typed ("98200 41873", "+91 98200 41873"), from four digits.
    const digits = q.replace(/\D/g, '')
    if (digits.length >= 4 && /^[\d\s+()-]+$/.test(q)) {
      const typed = likePattern(digits.length > 10 ? digits.slice(-10) : digits)
      match.push(sql`p.mobile like ${typed}`, sql`p.former like ${typed}`)
    }
    // One of their order numbers ("SF-0418", "sf418"), placed signed in or not.
    const number = /[a-z]/i.test(q) || q.includes('-') ? orderNumberFromSearch(q) : null
    if (number) {
      match.push(sql`p.id in (
        select coalesce(o.user_id::text, substr(o.mobile, 2)) from orders o where o.number = ${number} and o.customer_erased_at is null
        union all select a.user_id::text from ${guestOrdersOfAccounts(sql`o.number = ${number}`)} a
      )`)
    }
    where.push(sql`(${sql.join(match, sql` or `)})`)
  }
  if (filter.kind) where.push(sql`p.kind = ${filter.kind}`)
  const placed = ORDER_COUNTS.find((o) => o.value === filter.orders)
  if (placed) where.push(sql`p.orders >= ${placed.from}`)
  if (placed?.to != null) where.push(sql`p.orders <= ${placed.to}`)
  if (filter.spent) where.push(sql`p.spent >= ${rupees(Number(filter.spent))}`)
  const last = LAST_ORDERS.find((o) => o.value === filter.last)
  if (last?.within) where.push(sql`p.last_order >= now() - make_interval(days => ${last.within})`)
  if (last?.before) where.push(sql`p.last_order < now() - make_interval(days => ${last.before})`)
  if (filter.newsletter) where.push(filter.newsletter === 'yes' ? subscribedNow : sql`not ${subscribedNow}`)
  return where.length ? sql.join(where, sql` and `) : sql`true`
}

/** The customers found, in order (`limit` null: all of them), and how many there are in all. */
async function readCustomers(filter: CustomerFilter, limit: number | null, offset: number): Promise<{ rows: CustomerListRow[]; total: number }> {
  const sort = filter.sort ?? { key: 'joined', dir: 'desc' }
  const column = { joined: sql`p.joined`, name: sql`lower(p.name)`, orders: sql`p.orders`, spent: sql`p.spent`, last: sql`p.last_order` }[sort.key]
  const found = sql`from ${people} p where ${conditions(filter)}`
  const read = (await db.execute(sql`
    select p.*, ${subscribedNow} as newsletter, count(*) over () as total ${found}
    order by ${column} ${sql.raw(sort.dir === 'asc' ? 'asc' : 'desc')} nulls last, p.joined desc, p.id
    limit ${limit} offset ${offset}`)) as unknown as (Omit<CustomerListRow, 'joinedAt' | 'lastOrderAt'> & { joined: string; last_order: string | null; total: string })[]
  // A page past the last has no row that says how many there are.
  const [counted] = read.length || !offset ? read : ((await db.execute(sql`select count(*) as total ${found}`)) as unknown as { total: string }[])
  const rows = read.map((r) => ({
    id: r.id,
    kind: r.kind,
    name: r.name,
    email: r.email,
    mobile: r.mobile,
    city: r.city,
    joinedAt: new Date(r.joined),
    orders: Number(r.orders),
    spent: Number(r.spent),
    lastOrderAt: r.last_order ? new Date(r.last_order) : null,
    newsletter: Boolean(r.newsletter),
  }))
  return { rows, total: Number(counted?.total ?? 0) }
}

/** One page of customers, newest first unless sorted otherwise, and how many match. */
export function listCustomers(filter: CustomerFilter = {}): Promise<{ rows: CustomerListRow[]; total: number }> {
  const { offset, limit } = pageWindow(filter.page ?? 1, filter.pageSize ?? CUSTOMER_PAGE_SIZE)
  return readCustomers(filter, limit, offset)
}

/** Every customer matching the filters, for the download. */
export async function exportCustomers(filter: CustomerFilter): Promise<CustomerListRow[]> {
  return (await readCustomers(filter, null, 0)).rows
}

/* ───────────────────────── One customer ───────────────────────── */

export interface CustomerAddress {
  id: string
  fullName: string
  mobile: string
  line1: string
  line2: string
  landmark: string | null
  city: string
  stateName: string
  pin: string
  isDefault: boolean
}

export interface CustomerOrderRow {
  id: string
  number: string
  placedAt: Date
  status: OrderRow['status']
  paymentStatus: OrderRow['paymentStatus']
  paymentMethod: OrderRow['paymentMethod']
  source: OrderRow['source']
  /** On hold: it is not packed until it is released. */
  held: boolean
  total: Paise
  items: number
  /** Placed without signing in, with this customer's email address or mobile number. */
  asGuest: boolean
}

export interface CustomerReturnRow {
  number: string
  orderNumber: string
  status: ReturnRow['status']
  sentBy: ReturnRow['sentBy']
  resolution: ReturnRow['resolution']
  refundAmount: Paise
  items: number
  createdAt: Date
}

/** A consent with when it was given; null when not given. */
export interface Consent {
  since: Date
}

export interface CustomerNote {
  id: number
  body: string
  createdAt: Date
  staffName: string
}

/** A size a customer asked to be told about. */
export interface NotifyRow {
  id: number
  item: string
  createdAt: Date
  notifiedAt: Date | null
}

export interface CustomerDetail {
  /** The account's id, or a guest's mobile number without the plus. */
  id: string
  kind: 'account' | 'guest'
  /** Null for a guest. */
  userId: string | null
  name: string | null
  email: string | null
  mobile: string | null
  /** The mobile numbers and email addresses the account had before, as they are written. */
  formerContacts: string[]
  joinedAt: Date
  lastSignedInAt: Date | null
  /** Signs in with a code sent to the email address (the mobile number, when there is one, always does). */
  emailSignsIn: boolean
  consents: {
    /** Order and delivery updates on WhatsApp instead of SMS (the account's switch). */
    whatsappUpdates: Consent | null
    /** The newsletter by email: subscribed (since, and where), or unsubscribed (when), or never. */
    newsletter: { subscribed: true; since: Date; source: string } | { subscribed: false; unsubscribedAt: Date | null }
  }
  addresses: CustomerAddress[]
  /** Orders placed signed in, newest first. */
  orders: CustomerOrderRow[]
  /** Orders placed as a guest with the mobile number or email address the customer signed in with at the time, newest first. */
  guestOrders: CustomerOrderRow[]
  returns: CustomerReturnRow[]
  /** Sizes they asked to be told about, newest first; `notifiedAt` once they were. */
  notify: NotifyRow[]
  notes: CustomerNote[]
  /** Not offered cash on delivery. */
  codBlocked: boolean
  totals: {
    /** Orders placed; a replacement sent free of charge is not counted. */
    orders: number
    /** Stored totals of orders placed and not cancelled. */
    spent: Paise
    /** What refunds have taken off `spent` since: together, the money kept. */
    refunded: Paise
  }
}

/** Where a newsletter signing-up came from, in words. */
export function newsletterSource(source: string): string {
  switch (source) {
    case 'checkout':
      return 'at checkout'
    case 'account':
      return 'in their account'
    case 'footer':
      return 'from the newsletter form'
    case 'phone':
      return 'by phone, added by the office'
    case 'email':
      return 'by email, added by the office'
    case 'whatsapp':
      return 'on WhatsApp, added by the office'
    case 'in-person':
      return 'in person, added by the office'
    default:
      return `from ${source.replace(/[-_]/g, ' ')}`
  }
}

async function ordersWhere(where: SQL, asGuest: boolean): Promise<CustomerOrderRow[]> {
  const rows = await db
    .select({
      id: orders.id,
      number: orders.number,
      placedAt: orders.placedAt,
      status: orders.status,
      paymentStatus: orders.paymentStatus,
      paymentMethod: orders.paymentMethod,
      source: orders.source,
      heldAt: orders.heldAt,
      total: orders.total,
      items: sql<number>`(select coalesce(sum(ol.quantity), 0) from order_lines ol where ol.order_id = "orders"."id")::int`,
    })
    .from(orders)
    .where(and(where, sql`${orders.placedAt} is not null`))
    .orderBy(desc(orders.placedAt), desc(orders.number))
  return rows.map(({ heldAt, ...r }) => ({ ...r, placedAt: r.placedAt!, held: heldAt !== null, items: Number(r.items), asGuest }))
}

/** The notes on a customer: those on their account (which a guest order's number may lead to), and those on their mobile number (as a guest). */
export async function customerNotesFor(userId: string | null, mobile: string | null): Promise<CustomerNote[]> {
  const who = !userId && mobile ? await whoseNumber(db, mobile) : null
  const account = who && 'userId' in who ? who.userId : userId
  const whose = [...(account ? [eq(customerNotes.userId, account)] : []), ...(mobile ? [eq(customerNotes.mobile, mobile)] : [])]
  if (!whose.length) return []
  return db
    .select({ id: customerNotes.id, body: customerNotes.body, createdAt: customerNotes.createdAt, staffName: staff.name })
    .from(customerNotes)
    .innerJoin(staff, eq(staff.id, customerNotes.staffId))
    .where(or(...whose))
    .orderBy(desc(customerNotes.createdAt), desc(customerNotes.id))
}

/** What a customer is called in the office: their name, else their email address or number. */
export const customerCalled = (customer: { name: string | null; email: string | null; mobile: string | null }) =>
  customer.name || customer.email || (customer.mobile ? formatMobile(customer.mobile) : 'Customer')

/** The same, by their address in the office; null when it leads to nobody. */
export async function customerName(id: string): Promise<string | null> {
  const ref = customerRef(id)
  if (!ref) return null
  const who = ref.kind === 'account' ? { userId: ref.id } : await whoseNumber(db, ref.mobile)
  if ('userId' in who) {
    const [user] = await db.select({ name: users.name, email: users.email, mobile: users.mobile }).from(users).where(eq(users.id, who.userId))
    return user ? customerCalled(user) : null
  }
  const [latest] = await db.select({ shippingAddress: orders.shippingAddress, billingAddress: orders.billingAddress, gstin: orders.gstin }).from(orders).where(and(guestOrdersOf(who), sql`${orders.placedAt} is not null`)).orderBy(desc(orders.placedAt)).limit(1)
  return latest ? customersAddress(latest).fullName : null
}

/**
 * One customer by their address in the office (an account's id, or a guest's mobile number), with
 * everything the office may read about them; null for an unknown or malformed one.
 */
export async function getCustomer(id: string): Promise<CustomerDetail | null> {
  const ref = customerRef(id)
  if (!ref) return null
  const who = ref.kind === 'account' ? { userId: ref.id } : await whoseNumber(db, ref.mobile)
  const [user] = 'userId' in who ? await db.select().from(users).where(eq(users.id, who.userId)) : []
  if (!user && 'userId' in who) return null
  const mobile = 'mobile' in who ? who.mobile : user!.mobile

  const [saved, own, guest] = await Promise.all([
    user ? db.select().from(addresses).where(eq(addresses.userId, user.id)).orderBy(desc(addresses.isDefault), asc(addresses.createdAt)) : [],
    user ? ordersWhere(eq(orders.userId, user.id), false) : [],
    ordersWhere(guestOrdersOf(user ?? { mobile: mobile! }), true),
  ])
  if (!user && !guest.length) return null
  // A guest is who their latest order says.
  const [latest] = user ? [] : await db.select({ email: orders.email, shippingAddress: orders.shippingAddress, billingAddress: orders.billingAddress, gstin: orders.gstin }).from(orders).where(eq(orders.id, guest[0]!.id))
  const email = (user ? user.email : latest?.email)?.toLowerCase() || null
  const contacts = [mobile, email].filter((c): c is string => Boolean(c))

  // An address the account only typed may be somebody else's, and so is what the newsletter's list says of it.
  const known = !user || user.emailVerifiedAt !== null || user.marketingEmailConsentAt !== null
  const [[subscriber], joined, notify, notes, blocked] = await Promise.all([
    email && known ? db.select().from(newsletterSubscribers).where(eq(newsletterSubscribers.email, email)).limit(1) : [],
    user ? accountNewsletter(db, user) : null,
    notifyRequestsOf(contacts, 50),
    customerNotesFor(user?.id ?? null, mobile),
    customerPerson(db, user ? { userId: user.id } : { mobile: mobile! }).then((person) => person !== null && codBlocked(codContacts(person))),
  ])

  const orderIds = [...own, ...guest].map((o) => o.id)
  // What was refunded is set against what they spent: their own orders, not cancelled (a
  // cancelled order's refund gives back money the spending never counted; guest orders are apart).
  const theirs = user ? own : guest
  const counted = theirs.filter((o) => o.status !== 'cancelled')
  const [returnRows, refunded] = await Promise.all([
    db
      .select({
        number: returns.number,
        orderNumber: orders.number,
        status: returns.status,
        sentBy: returns.sentBy,
        resolution: returns.resolution,
        refundAmount: returns.refundAmount,
        createdAt: returns.createdAt,
        items: sql<number>`(select coalesce(sum(${returnLines.quantity}), 0) from ${returnLines} where ${returnLines.returnId} = ${returns.id})::int`,
      })
      .from(returns)
      .innerJoin(orders, eq(orders.id, returns.orderId))
      .where(inArray(returns.orderId, orderIds))
      .orderBy(desc(returns.createdAt), desc(returns.number)),
    refundedOffTotals(counted.map((o) => o.id)),
  ])

  return {
    id: user ? user.id : guestRef(mobile!),
    kind: user ? 'account' : 'guest',
    userId: user?.id ?? null,
    name: user ? user.name : latest ? customersAddress(latest).fullName : null,
    email,
    mobile,
    formerContacts: (user?.formerContacts ?? []).map(({ contact }) => (contact.includes('@') ? contact : formatMobile(contact))),
    joinedAt: user ? user.createdAt : guest.at(-1)!.placedAt,
    lastSignedInAt: user?.lastSignedInAt ?? null,
    emailSignsIn: Boolean(user?.email && user.emailVerifiedAt),
    consents: {
      whatsappUpdates: user?.marketingWhatsappConsentAt ? { since: user.marketingWhatsappConsentAt } : null,
      newsletter:
        subscriber && !subscriber.unsubscribedAt
          ? { subscribed: true, since: joined?.since ?? subscriber.consentAt, source: joined?.source ?? subscriber.source }
          : { subscribed: false, unsubscribedAt: subscriber?.unsubscribedAt ?? null },
    },
    addresses: saved.map((a) => ({
      id: a.id,
      fullName: a.fullName,
      mobile: a.mobile,
      line1: a.line1,
      line2: a.line2,
      landmark: a.landmark,
      city: a.city,
      stateName: stateByCode(a.stateCode)?.name ?? a.stateCode,
      pin: a.pin,
      isDefault: a.isDefault,
    })),
    orders: own,
    guestOrders: guest,
    returns: returnRows.map((r) => ({ ...r, items: Number(r.items) })),
    notify,
    notes,
    codBlocked: blocked,
    totals: {
      orders: theirs.filter((o) => o.source !== 'replacement').length,
      spent: sum(counted.map((o) => o.total)),
      refunded: sum([...refunded.values()]),
    },
  }
}

/** The Notify me requests left with these numbers and addresses, newest first. */
export async function notifyRequestsOf(contacts: string[], limit?: number): Promise<NotifyRow[]> {
  if (!contacts.length) return []
  const found = db
    .select({ id: notifyRequests.id, name: products.name, colour: productColours.name, size: variants.size, createdAt: notifyRequests.createdAt, notifiedAt: notifyRequests.notifiedAt })
    .from(notifyRequests)
    .innerJoin(variants, eq(variants.id, notifyRequests.variantId))
    .innerJoin(products, eq(products.id, variants.productId))
    .innerJoin(productColours, eq(productColours.id, variants.colourId))
    .where(inArray(notifyRequests.contact, contacts))
    .orderBy(desc(notifyRequests.createdAt))
  return (await (limit ? found.limit(limit) : found)).map((n) => ({ id: n.id, item: variantTitle(n.name, n.size, n.colour), createdAt: n.createdAt, notifiedAt: n.notifiedAt }))
}

/**
 * What is left out of this customer's file, and stays when their data is erased, because it may be another person's
 * (src/server/customer-data.ts): whether another customer gave the same email address, and the numbers and addresses
 * they only typed for which more is held.
 */
export async function heldApart({ userId, mobile, email }: CustomerDetail): Promise<{ emailShared: boolean; typed: string[] }> {
  const person = await customerPerson(db, userId ? { userId } : { mobile: mobile! })
  if (!person) return { emailShared: false, typed: [] }
  return { emailShared: email !== null && person.shared.includes(email), typed: (await heldForTyped(db, person)).map((contact) => (contact.includes('@') ? contact : formatMobile(contact))) }
}
