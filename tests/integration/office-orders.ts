/** What the office's tests of orders, invoices and returns share: staff, stock, and orders placed, packed, dispatched and delivered. */
import { and, desc, eq } from 'drizzle-orm'
import { expect } from 'vitest'
import { asBrowser, newBrowser, type Browser } from './setup'
import { istDateTimeValue, istDateValue } from '@/lib/admin-orders'
import { addDays } from '@/lib/dates'
import { listActions } from '@/server/admin/audit'
import type { LongList } from '@/server/admin/download'
import { markDelivered, markPacked, shipOrder } from '@/server/admin/orders'
import type { StaffRole } from '@/server/admin/permissions'
import type { Actor } from '@/server/admin/refunds'
import { addToBag } from '@/server/cart'
import { db } from '@/server/db/client'
import { orders, outbox, productColours, products, shipments, staff, variants } from '@/server/db/schema'
import { applyPaymentOutcome, placeOrder } from '@/server/orders'
import { moveStock } from '@/server/stock-movements'

const EMAIL: Record<StaffRole, string> = { owner: 'priya@stitchford.com', manager: 'arjun@stitchford.com', assistant: 'neha@stitchford.com' }

export async function actor(role: StaffRole): Promise<Actor> {
  const [row] = await db.select({ id: staff.id, role: staff.role }).from(staff).where(eq(staff.email, EMAIL[role]))
  return row!
}

export async function variant(slug: string, colour: string, size: string) {
  const [row] = await db
    .select({ id: variants.id, stock: variants.stock })
    .from(variants)
    .innerJoin(products, eq(products.id, variants.productId))
    .innerJoin(productColours, eq(productColours.id, variants.colourId))
    .where(and(eq(products.slug, slug), eq(productColours.name, colour), eq(variants.size, size)))
  if (!row) throw new Error(`no ${slug} ${colour} ${size}`)
  return row
}

export async function stockOf(variantId: number): Promise<number> {
  const [row] = await db.select({ stock: variants.stock }).from(variants).where(eq(variants.id, variantId))
  return row!.stock
}

/** Sets a size's stock through the ledger, as a delivery or a count would. */
export async function setStock(variantId: number, stock: number) {
  const now = await stockOf(variantId)
  if (now === stock) return
  await db.transaction((tx) => moveStock(tx, { variantId, delta: stock - now, reason: stock > now ? 'received' : 'correction', note: 'Test stock' }))
}

let customers = 0

const address = { fullName: 'Meera Iyer', pin: '560001', line1: '22 Lavelle Road', line2: 'Ashok Nagar', landmark: '', city: 'Bengaluru', stateCode: '29' }

/** A customer of their own (email and mobile), so each test reads only its own messages. */
export function contact() {
  customers += 1
  const tail = String(1000 + customers)
  return { email: `meera.${tail}@example.in`, mobile: `+9199001${tail.padStart(5, '0')}`, typed: `99001 ${tail.padStart(5, '0')}` }
}

export interface Placed {
  number: string
  id: string
  total: number
  email: string
  mobile: string
  browser: Browser
  paymentId: string
}

/** Checks out in a browser of its own (a guest). For anything but cash on delivery, the payment is still to be made. */
export async function checkOut(lines: { id: number; quantity?: number }[], payment: Record<string, unknown> = { method: 'card' }, extra: Record<string, unknown> = {}): Promise<Placed> {
  const who = contact()
  const browser = newBrowser()
  for (const line of lines) if ((await stockOf(line.id)) < (line.quantity ?? 1)) await setStock(line.id, (line.quantity ?? 1) + 1)
  const placed = await asBrowser(browser, async () => {
    for (const line of lines) {
      const added = await addToBag(line.id, line.quantity ?? 1)
      if (!added.ok) throw new Error(added.message)
    }
    return placeOrder({
      mobile: who.typed,
      email: who.email,
      whatsappUpdates: false,
      newsletter: false,
      address,
      billingSame: true,
      deliveryMethod: 'standard',
      payment,
      ...extra,
    })
  })
  if (!placed.ok) throw new Error(placed.message)
  const [order] = await db.select().from(orders).where(eq(orders.number, placed.orderNumber))
  return { number: order!.number, id: order!.id, total: order!.total, email: who.email, mobile: who.mobile, browser, paymentId: placed.paymentId! }
}

/** Places an order: checked out and, for anything but cash on delivery, paid by card at the test gateway. */
export async function place(lines: { id: number; quantity?: number }[], payment: Record<string, unknown> = { method: 'card' }, extra: Record<string, unknown> = {}): Promise<Placed> {
  const order = await checkOut(lines, payment, extra)
  if (payment.method !== 'cod') await applyPaymentOutcome(order.paymentId, { kind: 'captured', cardLast4: '1111', detail: 'Test card' })
  return order
}

export async function orderOf(number: string) {
  const [row] = await db.select().from(orders).where(eq(orders.number, number))
  return row!
}

/** Messages of one kind sent to a recipient, newest first. */
export async function sent(recipient: string, template: string) {
  return db
    .select()
    .from(outbox)
    .where(and(eq(outbox.recipient, recipient), eq(outbox.template, template)))
    .orderBy(desc(outbox.createdAt))
}

/** All that a download holds, read as its file is written. */
export async function rowsOf<Entry>(list: Promise<LongList<Entry>>): Promise<Entry[]> {
  const rows: Entry[] = []
  for await (const some of (await list).entries) rows.push(...some)
  return rows
}

export async function auditOf(number: string, entity: 'order' | 'return' = 'order') {
  return (await listActions({ entity, entityId: number })).map((a) => a.action)
}

export const in3Days = () => istDateValue(addDays(new Date(), 3))

/** Packs and ships an order (as the assistant), returning the shipment. */
export async function packAndShip(number: string, awb: string, arrives = in3Days()) {
  const neha = await actor('assistant')
  expect(await markPacked(neha, { number })).toMatchObject({ ok: true })
  const shipped = await shipOrder(neha, { number, carrier: 'Delhivery', awb, arrives })
  expect(shipped).toMatchObject({ ok: true })
  const [shipment] = await db.select().from(shipments).where(eq(shipments.orderId, (await orderOf(number)).id))
  return shipment!
}

/** Delivers an order now, so a return can be asked for. */
export async function deliver(number: string) {
  const neha = await actor('assistant')
  expect(await markDelivered(neha, { number, at: istDateTimeValue(new Date()) })).toMatchObject({ ok: true })
}

let awbs = 0
export const nextAwb = () => `7741${String(2_000_000 + ++awbs).padStart(7, '0')}`
