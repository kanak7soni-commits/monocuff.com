import 'server-only'

import { and, asc, count, desc, eq, ilike, inArray, isNull, like, or, sql, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import { likePattern, orderNumberFromSearch } from '@/lib/admin-orders'
import { pageWindow, type SortState } from '@/lib/admin-query'
import type { Paise } from '@/lib/money'
import { stateByCode } from '@/lib/states'
import { db } from '../db/client'
import { addresses, newsletterSubscribers, orders, refunds, returnLines, returns, users } from '../db/schema'

/*
 * Customers in the office (ADMIN.md, screen 7): everyone with an account, found by name, mobile
 * number, email address or one of their order numbers, and one customer's contact details,
 * consents, saved addresses, orders and returns. Read-only: customers change their own details in
 * their account. The pages check `customers.view` (every role).
 *
 * "Orders" are orders placed (paid, or confirmed for cash on delivery); checkouts never paid for
 * are left out. "Spent" adds up the stored totals of orders placed and not cancelled.
 */

export const CUSTOMER_PAGE_SIZE = 50
export const CUSTOMER_SORTS = ['joined', 'name', 'orders', 'spent', 'last'] as const
export type CustomerSort = (typeof CUSTOMER_SORTS)[number]

type OrderRow = typeof orders.$inferSelect
type ReturnRow = typeof returns.$inferSelect

export interface CustomerFilter {
  /** A name, mobile number (however typed), email address, or an order number of theirs. */
  q?: string
  sort?: SortState<CustomerSort>
  page?: number
  pageSize?: number
}

export interface CustomerListRow {
  id: string
  name: string | null
  email: string | null
  /** E.164. */
  mobile: string | null
  joinedAt: Date
  orders: number
  spent: Paise
  lastOrderAt: Date | null
}

/** The customer's row in the list ("users"."id" written out: inside a subquery on orders a bare "id" would be the order's). */
const userId = sql.raw('"users"."id"')
const placedOrders = sql`${orders.userId} = ${userId} and ${orders.placedAt} is not null`
const orderCount = sql<number>`(select count(*) from ${orders} where ${placedOrders})::int`
const spentTotal = sql<string>`(select coalesce(sum(${orders.total}), 0) from ${orders} where ${placedOrders} and ${orders.status} <> 'cancelled')::bigint`
const lastOrder = sql<Date | null>`(select max(${orders.placedAt}) from ${orders} where ${placedOrders})`

function conditions(filter: CustomerFilter): SQL | undefined {
  const q = filter.q?.trim()
  if (!q) return undefined
  const match: SQL[] = [ilike(users.name, likePattern(q)), ilike(users.email, likePattern(q))]
  // A mobile number however it is typed ("98200 41873", "+91 98200 41873"), from four digits.
  const digits = q.replace(/\D/g, '')
  if (digits.length >= 4 && /^[\d\s+()-]+$/.test(q)) match.push(like(users.mobile, likePattern(digits.length > 10 ? digits.slice(-10) : digits)))
  // One of their order numbers ("SF-0418", "sf418").
  const number = /[a-z]/i.test(q) || q.includes('-') ? orderNumberFromSearch(q) : null
  if (number) match.push(sql`exists (select 1 from ${orders} where ${orders.userId} = ${userId} and ${orders.number} = ${number})`)
  return or(...match)
}

/** One page of customers, newest first unless sorted otherwise, and how many match. */
export async function listCustomers(filter: CustomerFilter = {}): Promise<{ rows: CustomerListRow[]; total: number }> {
  const where = conditions(filter)
  const sort = filter.sort ?? { key: 'joined', dir: 'desc' }
  const direction = sort.dir === 'asc' ? 'asc' : 'desc'
  const column: SQL = {
    joined: sql`${users.createdAt}`,
    name: sql`lower(${users.name})`,
    orders: sql`${orderCount}`,
    spent: sql`${spentTotal}`,
    last: sql`${lastOrder}`,
  }[sort.key]
  const { offset, limit } = pageWindow(filter.page ?? 1, filter.pageSize ?? CUSTOMER_PAGE_SIZE)
  const [rows, [counted]] = await Promise.all([
    db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        mobile: users.mobile,
        joinedAt: users.createdAt,
        orders: orderCount,
        spent: spentTotal,
        lastOrderAt: lastOrder,
      })
      .from(users)
      .where(where)
      .orderBy(sql`${column} ${sql.raw(direction)} nulls last`, desc(users.createdAt), asc(users.id))
      .offset(offset)
      .limit(limit),
    db.select({ total: count() }).from(users).where(where),
  ])
  return {
    rows: rows.map((r) => ({
      ...r,
      orders: Number(r.orders),
      spent: Number(r.spent),
      lastOrderAt: r.lastOrderAt ? new Date(r.lastOrderAt) : null,
    })),
    total: counted?.total ?? 0,
  }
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
  total: Paise
  items: number
  /** Placed without signing in, with this customer's email address or mobile number. */
  asGuest: boolean
}

export interface CustomerReturnRow {
  number: string
  orderNumber: string
  status: ReturnRow['status']
  resolution: ReturnRow['resolution']
  refundAmount: Paise
  items: number
  createdAt: Date
}

/** A consent with when it was given; null when not given. */
export interface Consent {
  since: Date
}

export interface CustomerDetail {
  id: string
  name: string | null
  email: string | null
  mobile: string | null
  joinedAt: Date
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
  /** Orders placed as a guest with the same email address or mobile number, newest first. */
  guestOrders: CustomerOrderRow[]
  returns: CustomerReturnRow[]
  totals: {
    orders: number
    /** Stored totals of orders placed and not cancelled. */
    spent: Paise
    /** Refunds paid back on the orders counted in `spent`. */
    refunded: Paise
  }
}

const customerId = z.string().uuid()

/** Where a newsletter signing-up came from, in words. */
export function newsletterSource(source: string): string {
  switch (source) {
    case 'checkout':
      return 'at checkout'
    case 'account':
      return 'in their account'
    case 'footer':
      return 'from the newsletter form'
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
      total: orders.total,
      items: sql<number>`(select coalesce(sum(ol.quantity), 0) from order_lines ol where ol.order_id = "orders"."id")::int`,
    })
    .from(orders)
    .where(and(where, sql`${orders.placedAt} is not null`))
    .orderBy(desc(orders.placedAt), desc(orders.number))
    .limit(200)
  return rows.map((r) => ({ ...r, placedAt: r.placedAt!, items: Number(r.items), asGuest }))
}

/**
 * One customer by account id, with everything the office may read about them; null for an
 * unknown or malformed id.
 */
export async function getCustomer(id: string): Promise<CustomerDetail | null> {
  if (!customerId.safeParse(id).success) return null
  const [user] = await db.select().from(users).where(eq(users.id, id)).limit(1)
  if (!user) return null

  const guestMatch: SQL[] = []
  if (user.email) guestMatch.push(sql`lower(${orders.email}) = ${user.email.toLowerCase()}`)
  if (user.mobile) guestMatch.push(eq(orders.mobile, user.mobile))

  const [saved, own, guest, newsletter] = await Promise.all([
    db.select().from(addresses).where(eq(addresses.userId, id)).orderBy(desc(addresses.isDefault), asc(addresses.createdAt)),
    ordersWhere(eq(orders.userId, id), false),
    guestMatch.length ? ordersWhere(and(isNull(orders.userId), or(...guestMatch))!, true) : Promise.resolve([]),
    user.email
      ? db.select().from(newsletterSubscribers).where(eq(newsletterSubscribers.email, user.email.toLowerCase())).limit(1)
      : Promise.resolve([]),
  ])

  const orderIds = [...own, ...guest].map((o) => o.id)
  // What was refunded is set against what they spent: their own orders, not cancelled (a
  // cancelled order's refund gives back money the spending never counted; guest orders are apart).
  const counted = own.filter((o) => o.status !== 'cancelled')
  const spentIds = counted.map((o) => o.id)
  const [returnRows, [refunded]] = orderIds.length
    ? await Promise.all([
        db
          .select({
            number: returns.number,
            orderNumber: orders.number,
            status: returns.status,
            resolution: returns.resolution,
            refundAmount: returns.refundAmount,
            createdAt: returns.createdAt,
            items: sql<number>`(select coalesce(sum(${returnLines.quantity}), 0) from ${returnLines} where ${returnLines.returnId} = ${returns.id})::int`,
          })
          .from(returns)
          .innerJoin(orders, eq(orders.id, returns.orderId))
          .where(inArray(returns.orderId, orderIds))
          .orderBy(desc(returns.createdAt), desc(returns.number)),
        spentIds.length
          ? db
              .select({ amount: sql<string>`coalesce(sum(${refunds.amount}), 0)::bigint` })
              .from(refunds)
              .where(and(inArray(refunds.orderId, spentIds), eq(refunds.status, 'processed')))
          : Promise.resolve([{ amount: '0' }]),
      ])
    : [[], [{ amount: '0' }]]

  const subscriber = newsletter[0]
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    mobile: user.mobile,
    joinedAt: user.createdAt,
    emailSignsIn: Boolean(user.email && user.emailVerifiedAt),
    consents: {
      whatsappUpdates: user.marketingWhatsappConsentAt ? { since: user.marketingWhatsappConsentAt } : null,
      newsletter:
        subscriber && !subscriber.unsubscribedAt
          ? { subscribed: true, since: subscriber.consentAt, source: subscriber.source }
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
    totals: {
      orders: own.length,
      spent: counted.reduce((sum, o) => sum + o.total, 0),
      refunded: Number(refunded?.amount ?? 0),
    },
  }
}
