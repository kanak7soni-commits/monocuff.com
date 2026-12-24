import { execSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { and, count, eq, sql } from 'drizzle-orm'
import sharp from 'sharp'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { actor, contact, deliver, nextAwb, orderOf, packAndShip, place, sent, setStock, stockOf, variant, type Placed } from './office-orders'
import { NEW_DISCOUNT } from '@/lib/admin-discounts'
import { istDateTimeValue, istDateValue } from '@/lib/admin-orders'
import { addDays } from '@/lib/dates'
import { FORM_KEY } from '@/lib/form-key'
import { addComplaintNote, recordComplaint } from '@/server/admin/complaints'
import { addCustomerNote } from '@/server/admin/customer-changes'
import { addDiscount } from '@/server/admin/discounts'
import { addImage } from '@/server/admin/images'
import { writeToCustomer } from '@/server/admin/messages'
import { createOrder } from '@/server/admin/new-order'
import { recordAttempt } from '@/server/admin/order-parcels'
import { addOrderNote, addTrackingEvent, getOrderDetail } from '@/server/admin/orders'
import { issueRefund, listRefundsOwed, payRefund } from '@/server/admin/refunds'
import { addReturnNote, bookReturn, getBookable } from '@/server/admin/return-changes'
import { getReturnDetail, markReceived, refundReturn } from '@/server/admin/returns'
import { uploadPhotograph } from '@/server/admin/site/media'
import { duplicatePage } from '@/server/admin/site/pages'
import { duplicateStory } from '@/server/admin/site/stories'
import { adjustProductStock, adjustStock } from '@/server/admin/stock'
import { db } from '@/server/db/client'
import { complaintNotes, complaints, contentPages, customerNotes, discounts, journalStories, media, orderNotes, orders, outbox, productImages, products, rateLimitHits, refunds, returns, sentForms, shipments, stockMovements } from '@/server/db/schema'
import { paymentProvider } from '@/server/orders'
import { guestRef } from '@/lib/admin-customers'

/*
 * A form of the office sent twice is saved once (src/server/once.ts): pressed again after the connection
 * was lost, when the change had been made and only the answer had not arrived, or sent twice at the same
 * moment. The second time gets the answer of the first, and is told that it had been done.
 */

const uploads = mkdtempSync(join(tmpdir(), 'stitchford-sent-once-'))
const uploadDir = process.env.UPLOAD_DIR

beforeAll(() => {
  process.env.UPLOAD_DIR = uploads
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: process.env, stdio: 'pipe' })
})
afterAll(() => {
  if (uploadDir === undefined) delete process.env.UPLOAD_DIR
  else process.env.UPLOAD_DIR = uploadDir
  rmSync(uploads, { recursive: true, force: true })
})
beforeEach(async () => {
  await db.delete(rateLimitHits)
})

const key = () => ({ [FORM_KEY]: randomUUID() })
const day = (days: number) => istDateValue(addDays(new Date(), days))
/** What the same form is told the next time. */
const again = <Answer extends { message?: string }>(first: Answer) => ({ ...first, message: `Already done. ${first.message}` })
const poplin = async () => (await variant('the-poplin-shirt', 'White', 'M')).id
/** A photograph as the browser sends it, and how many are kept: one that is not used is taken away again. */
const photograph = async () => new Uint8Array(await sharp({ create: { width: 1200, height: 1800, channels: 3, background: '#d9d4c8' } }).jpeg().toBuffer())
const files = () => readdirSync(uploads, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).length

/** An order on its way, or delivered. */
async function sentOrder(delivered = false): Promise<Placed> {
  const order = await place([{ id: await poplin(), quantity: 2 }])
  await packAndShip(order.number, nextAwb())
  if (delivered) await deliver(order.number)
  return order
}

describe('a step that adds something', () => {
  type Step = { send: (form: Record<string, unknown>) => Promise<{ ok: boolean; message?: string }>; other: Record<string, unknown>; added: () => Promise<number> }
  const rows = async (table: Parameters<typeof db.$count>[0], where?: Parameters<typeof db.$count>[1]) => db.$count(table, where)

  const steps: [string, () => Promise<Step>][] = [
    [
      'a note on an order',
      async () => {
        const [neha, order] = [await actor('assistant'), await sentOrder()]
        return { send: (form) => addOrderNote(neha, { number: order.number, body: 'Call before delivery.', ...form }), other: { body: 'Call after 6 pm.' }, added: () => rows(orderNotes, eq(orderNotes.orderId, order.id)) }
      },
    ],
    [
      'a tracking update',
      async () => {
        const [neha, order] = [await actor('assistant'), await sentOrder()]
        const scans = async () => (await db.select({ events: shipments.events }).from(shipments).where(eq(shipments.orderId, order.id)))[0]!.events.length
        const before = await scans()
        return {
          send: (form) => addTrackingEvent(neha, { number: order.number, kind: 'out_for_delivery', place: 'Bengaluru', ...form }),
          other: { place: 'Mysuru' },
          added: async () => {
            expect(await sent(order.email, 'out-for-delivery')).toHaveLength(1)
            return (await scans()) - before
          },
        }
      },
    ],
    [
      'a delivery attempt',
      async () => {
        const [neha, order] = [await actor('assistant'), await sentOrder()]
        return { send: (form) => recordAttempt(neha, { number: order.number, reason: 'no_one', next: 'again', arrives: day(4), ...form }), other: { arrives: day(5) }, added: async () => (await sent(order.email, 'delivery-attempted')).length }
      },
    ],
    [
      'a return booked for a customer',
      async () => {
        const [neha, order] = [await actor('assistant'), await sentOrder(true)]
        const found = await getBookable(order.number)
        if (!found) throw new Error('nothing to return')
        const line = found.lines[0]!
        return {
          send: (form) => bookReturn(neha, { number: order.number, lines: [{ orderLineId: line.orderLineId, quantity: 1, reason: 'Too small', outcome: 'refund' }], sentBy: 'customer', ...form }),
          other: { lines: [{ orderLineId: line.orderLineId, quantity: 1, reason: 'Too big', outcome: 'refund' }] },
          added: () => rows(returns, eq(returns.orderId, order.id)),
        }
      },
    ],
    [
      'a note on a customer',
      async () => {
        const [neha, order] = [await actor('assistant'), await place([{ id: await poplin() }])]
        return { send: (form) => addCustomerNote(neha, { number: guestRef(order.mobile), body: 'Prefers calls after 6 pm.', ...form }), other: { body: 'Prefers email.' }, added: () => rows(customerNotes, eq(customerNotes.mobile, order.mobile)) }
      },
    ],
    [
      'a complaint',
      async () => {
        const [neha, who] = [await actor('assistant'), contact()]
        const entered = { name: 'Meera Iyer', mobile: '', email: who.email, order: '', channel: 'email', received: istDateTimeValue(new Date(Date.now() - 3_600_000)), words: 'The shirt has a torn cuff.', acknowledge: 'on' }
        return {
          send: (form) => recordComplaint(neha, { ...entered, ...form }),
          other: { words: 'The shirt has a torn collar.' },
          added: async () => {
            const [recorded, acknowledged] = [await rows(complaints, eq(complaints.email, who.email)), await rows(outbox, eq(outbox.recipient, who.email))]
            expect(acknowledged).toBe(recorded)
            return recorded
          },
        }
      },
    ],
    [
      'an email written to a customer',
      async () => {
        const [neha, order] = [await actor('assistant'), await place([{ id: await poplin() }])]
        const written = and(eq(outbox.recipient, order.email), eq(outbox.template, 'written'))
        const before = await rows(outbox, eq(outbox.recipient, order.email))
        return {
          send: (form) => writeToCustomer(neha, { about: 'order', ref: order.number, subject: `Your order ${order.number}`, body: 'Your parcel leaves on Thursday.', ...form }),
          other: { body: 'Your parcel leaves on Friday.' },
          added: async () => Math.max((await rows(outbox, eq(outbox.recipient, order.email))) - before, await rows(outbox, written)),
        }
      },
    ],
    [
      'pieces received into a size',
      async () => {
        const [neha, id] = [await actor('assistant'), await poplin()]
        await setStock(id, 10)
        return {
          send: ({ quantity = 20, ...form }) => adjustStock(neha, { variantId: id, reason: 'received', quantity: Number(quantity), expected: null, note: null }, form),
          other: { quantity: 12 },
          added: async () => ((await stockOf(id)) - 10) / 20,
        }
      },
    ],
    [
      'pieces received into several sizes',
      async () => {
        const [neha, id] = [await actor('assistant'), await poplin()]
        await setStock(id, 10)
        const now = await stockOf(id)
        return {
          send: ({ quantity = 20, ...form }) => adjustProductStock(neha, 'the-poplin-shirt', { reason: 'received', note: null, sizes: [{ variantId: id, quantity: Number(quantity), expected: now, toPack: 0 }] }, form),
          other: { quantity: 12 },
          added: async () => ((await stockOf(id)) - 10) / 20,
        }
      },
    ],
    [
      'an offer',
      async () => {
        const [arjun, before] = [await actor('manager'), await rows(discounts)]
        const offer = { ...NEW_DISCOUNT, kind: 'offer', type: 'multibuy', quantity: '4', percent: '5' }
        return { send: ({ percent = '5', ...form }) => addDiscount(arjun, { ...offer, percent }, new Date(), form), other: { percent: '6' }, added: async () => (await rows(discounts)) - before }
      },
    ],
    [
      'a photograph of a product',
      async () => {
        const [arjun, bytes, [product]] = [await actor('manager'), await photograph(), await db.select({ id: products.id }).from(products).where(eq(products.slug, 'the-poplin-shirt'))]
        const mine = eq(productImages.productId, product!.id)
        const [before, kept] = [await rows(productImages, mine), files()]
        return {
          send: ({ alt = 'The Poplin Shirt in white, laid flat, seen from the front.', ...form }) => addImage(arjun, 'the-poplin-shirt', bytes, { alt: String(alt), caption: null, role: 'gallery', colourId: null, position: null }, form),
          other: { alt: 'The Poplin Shirt in white, laid flat, seen from the back.' },
          added: async () => {
            const added = (await rows(productImages, mine)) - before
            expect(files() - kept).toBe(added)
            return added
          },
        }
      },
    ],
    [
      'a photograph for the library',
      async () => {
        const [arjun, bytes, kept] = [await actor('manager'), await photograph(), files()]
        const before = await rows(media)
        return {
          send: ({ name = 'Oxford shirt cuff, October', ...form }) => uploadPhotograph(arjun, bytes, { name: String(name), alt: '', credit: null }, form),
          other: { name: 'Oxford shirt collar, October' },
          added: async () => {
            const added = (await rows(media)) - before
            expect(files() - kept).toBe(added)
            return added
          },
        }
      },
    ],
    [
      'a copy of a page',
      async () => {
        const [arjun, [page, another]] = [await actor('manager'), await db.select({ id: contentPages.id }).from(contentPages).orderBy(contentPages.id).limit(2)]
        const before = await rows(contentPages)
        return { send: ({ id = page!.id, ...form }) => duplicatePage(arjun, Number(id), form), other: { id: another!.id }, added: async () => (await rows(contentPages)) - before }
      },
    ],
    [
      'a copy of a story',
      async () => {
        const [arjun, [story, another]] = [await actor('manager'), await db.select({ id: journalStories.id }).from(journalStories).orderBy(journalStories.id).limit(2)]
        const before = await rows(journalStories)
        return { send: ({ id = story!.id, ...form }) => duplicateStory(arjun, Number(id), form), other: { id: another!.id }, added: async () => (await rows(journalStories)) - before }
      },
    ],
  ]

  it.each(steps)('%s: sent again, or twice at once, is saved once; changed since, it is refused with what was saved', async (_, prepare) => {
    const { send, other, added } = await prepare()
    const form = key()
    const answers = await Promise.all([send(form), send(form)])
    // One of the two did it, whichever came first; the other is told that it had been done.
    const [first] = answers.filter((answer) => !answer.message!.startsWith('Already done.'))
    expect(first).toMatchObject({ ok: true })
    expect(answers).toContainEqual(again(first!))
    expect(await send(form)).toEqual(again(first!))
    expect(await added()).toBe(1)

    // What had been sent first was saved: the words typed since are not, and the person reads which.
    const changed = await send({ ...form, ...other })
    expect(changed).toEqual({ ok: false, conflict: true, message: expect.stringMatching(/^The form had already been saved as it was first sent.* Open the latest version to see it\.$/) })
    expect(changed.message).toContain(first!.message)
    expect(await added()).toBe(1)
  })

  it('a form of its own is a second one: the same note and the same pieces can be added on purpose', async () => {
    const [neha, id, order] = [await actor('assistant'), await poplin(), await place([{ id: await poplin() }])]
    for (let n = 0; n < 2; n++) expect(await addOrderNote(neha, { number: order.number, body: 'Called, no answer.', ...key() })).toMatchObject({ ok: true })
    expect(await db.$count(orderNotes, eq(orderNotes.orderId, order.id))).toBe(2)
    await setStock(id, 10)
    for (let n = 0; n < 2; n++) expect(await adjustStock(neha, { variantId: id, reason: 'received', quantity: 5, expected: null, note: null }, key())).toMatchObject({ ok: true })
    expect(await stockOf(id)).toBe(20)
  })

  it('a refusal keeps nothing: corrected, the same form is saved', async () => {
    const [neha, id, form] = [await actor('assistant'), await poplin(), key()]
    await setStock(id, 3)
    const damaged = (quantity: number) => adjustStock(neha, { variantId: id, reason: 'damaged', quantity, expected: null, note: null }, form)
    expect(await damaged(4)).toMatchObject({ ok: false, fieldErrors: { quantity: expect.any(String) } })
    expect(await db.$count(sentForms, eq(sentForms.id, form[FORM_KEY]!))).toBe(0)
    expect(await damaged(2)).toMatchObject({ ok: true })
    expect(await damaged(2)).toMatchObject({ ok: true })
    expect(await stockOf(id)).toBe(1)
    // What was entered is not kept: only a mark of it.
    const [kept] = await db.select().from(sentForms).where(eq(sentForms.id, form[FORM_KEY]!))
    expect(kept).toMatchObject({ content: expect.stringMatching(/^[0-9a-f]{64}$/), answer: { ok: true } })
  })

  it('a note on a return and one on a complaint', async () => {
    const neha = await actor('assistant')
    const order = await sentOrder(true)
    const found = await getBookable(order.number)
    if (!found) throw new Error('nothing to return')
    const booked = await bookReturn(neha, { number: order.number, lines: [{ orderLineId: found.lines[0]!.orderLineId, quantity: 1, reason: 'Too small', outcome: 'refund' }], sentBy: 'customer', ...key() })
    if (!booked.ok) throw new Error(booked.message)
    const [note, ref] = [key(), booked.returnNumber!]
    for (const message of ['Note added.', 'Already done. Note added.']) expect(await addReturnNote(neha, { number: ref, body: 'Prefers a call after 5 pm.', ...note })).toEqual({ ok: true, message })
    expect(await db.$count(orderNotes, eq(orderNotes.orderId, order.id))).toBe(1)

    const recorded = await recordComplaint(neha, { name: 'Meera Iyer', mobile: '', email: contact().email, order: '', channel: 'email', received: istDateTimeValue(new Date(Date.now() - 3_600_000)), words: 'The shirt has a torn cuff.', ...key() })
    if (!recorded.ok) throw new Error(recorded.message)
    const again = key()
    for (let n = 0; n < 2; n++) expect(await addComplaintNote(neha, { number: recorded.number, body: 'Photograph received.', ...again })).toMatchObject({ ok: true })
    const [complaint] = await db.select({ id: complaints.id }).from(complaints).where(eq(complaints.number, recorded.number!))
    expect(await db.$count(complaintNotes, eq(complaintNotes.complaintId, complaint!.id))).toBe(1)
  })
})

describe('a refund', () => {
  const paidOut = async (orderId: string) => {
    const [row] = await db.select({ count: count(), total: sql<number>`coalesce(sum(${refunds.amount}), 0)::int` }).from(refunds).where(eq(refunds.orderId, orderId))
    return row!
  }

  it('is paid once when the answer to it was lost, and the provider is asked once', async () => {
    const arjun = await actor('manager')
    const order = await place([{ id: await poplin(), quantity: 2 }])
    const provider = paymentProvider()
    const asked = vi.spyOn(provider, 'refund')
    try {
      const form = { number: order.number, amount: '500', reason: 'goodwill', method: 'original', seen: String(order.total), ...key() }
      const first = await issueRefund(arjun, form)
      expect(first).toMatchObject({ ok: true, message: expect.stringMatching(new RegExp(`^₹500 refunded on order ${order.number}\\.`)) })
      expect(await issueRefund(arjun, form)).toEqual(again(first))
      expect(await issueRefund(arjun, { ...form, amount: '700' })).toMatchObject({ ok: false, conflict: true, message: expect.stringContaining('₹500 refunded') })
      expect(asked).toHaveBeenCalledTimes(1)
      expect(await paidOut(order.id)).toEqual({ count: 1, total: 500_00 })
      expect(await sent(order.email, 'refund-issued')).toHaveLength(1)

      // Pressed twice at the same moment.
      const twice = { ...form, seen: String(order.total - 500_00), amount: '100', ...key() }
      const both = await Promise.all([issueRefund(arjun, twice), issueRefund(arjun, twice)])
      expect(both.map((r) => r.ok)).toEqual([true, true])
      expect(await paidOut(order.id)).toEqual({ count: 2, total: 600_00 })
      expect(asked).toHaveBeenCalledTimes(2)
    } finally {
      asked.mockRestore()
    }
  })

  it('that the provider did not confirm is still due, however often the form arrives, until it is paid from the order', async () => {
    const arjun = await actor('manager')
    const order = await place([{ id: await poplin() }])
    const provider = paymentProvider()
    const silent = vi.spyOn(provider, 'refund').mockRejectedValue(new Error('gateway timeout'))
    const form = { number: order.number, amount: '300', reason: 'goodwill', method: 'original', seen: String(order.total), ...key() }
    const due = { ok: true, pending: true, refundId: expect.any(String), message: `A refund of ₹300 is due on order ${order.number}. The payment provider did not confirm it. Please pay it from the order in a few minutes.` }
    try {
      expect(await issueRefund(arjun, form)).toEqual(due)
      expect(await issueRefund(arjun, form)).toEqual(due)
      expect(silent).toHaveBeenCalledTimes(1)
    } finally {
      silent.mockRestore()
    }
    const [owed] = (await listRefundsOwed()).filter((r) => r.orderNumber === order.number)
    expect(await payRefund(arjun, { refundId: owed!.refundId! })).toMatchObject({ ok: true })
    expect(await paidOut(order.id)).toEqual({ count: 1, total: 300_00 })
  })

  it('from a page opened before someone else’s is refused, with who gave it and when', async () => {
    const [arjun, priya] = [await actor('manager'), await actor('owner')]
    const order = await place([{ id: await poplin(), quantity: 2 }])
    const opened = String((await getOrderDetail(order.number))!.money.refundable)
    expect(opened).toBe(String(order.total))
    const give = (who: typeof arjun, seen: string) => issueRefund(who, { number: order.number, amount: '400', reason: 'goodwill', method: 'original', seen, ...key() })
    expect(await give(arjun, opened)).toMatchObject({ ok: true })
    expect(await give(priya, opened)).toEqual({ ok: false, conflict: true, message: expect.stringMatching(/^Arjun Shah changed this order .+\. Open the latest version to see their changes\.$/) })
    expect(await paidOut(order.id)).toEqual({ count: 1, total: 400_00 })
    // Read again, and still wanted: it is another refund.
    expect(await give(priya, String((await getOrderDetail(order.number))!.money.refundable))).toMatchObject({ ok: true })

    // Both at the same moment.
    const now = String((await getOrderDetail(order.number))!.money.refundable)
    const both = await Promise.all([give(arjun, now), give(priya, now)])
    expect(both.filter((r) => r.ok)).toHaveLength(1)
    expect(await paidOut(order.id)).toEqual({ count: 3, total: 1200_00 })
  })

  it('of a return gets its first answer again, not a refusal that it was refunded', async () => {
    const [arjun, neha] = [await actor('manager'), await actor('assistant')]
    const order = await sentOrder(true)
    const found = await getBookable(order.number)
    if (!found) throw new Error('nothing to return')
    const booked = await bookReturn(neha, { number: order.number, lines: [{ orderLineId: found.lines[0]!.orderLineId, quantity: 1, reason: 'Too small', outcome: 'refund' }], sentBy: 'customer' })
    if (!booked.ok) throw new Error(booked.message)
    const number = booked.returnNumber!
    const ret = (await getReturnDetail(number))!
    expect(await markReceived(neha, { number, lines: ret.lines.map((l) => ({ id: l.id, restock: true })) })).toMatchObject({ ok: true })
    const value = (await getReturnDetail(number))!.ret.refundAmount
    const form = { number, amount: String(value / 100), method: 'original', ...key() }
    const first = await refundReturn(arjun, form)
    expect(first).toMatchObject({ ok: true })
    expect(await refundReturn(arjun, form)).toEqual(again(first))
    expect(await paidOut(order.id)).toEqual({ count: 1, total: value })
  })
})

describe('New order sent again', () => {
  it('has been placed once; with corrections made since, it says that they are not in it', async () => {
    const [arjun, id, who] = [await actor('manager'), await poplin(), contact()]
    await setStock(id, 9)
    const online = await place([{ id }], { method: 'cod' })
    const before = await stockOf(id)
    const input = {
      id: randomUUID(),
      source: 'phone',
      lines: [{ variantId: id, quantity: 1 }],
      mobile: who.typed,
      email: who.email,
      fullName: 'Meera Iyer',
      address: { fullName: 'Meera Iyer', pin: '560001', line1: '22 Lavelle Road', line2: 'Ashok Nagar', landmark: '', city: 'Bengaluru', stateCode: '29' },
      deliveryMethod: 'standard',
      payment: 'cod',
      expectedTotal: online.total,
    }
    const [first, second] = await Promise.all([createOrder(arjun, input), createOrder(arjun, input)])
    if (!first.ok) throw new Error(first.message)
    // The answer is the first one, with what it said of the customer's message, whichever of the two placed it.
    const plain = [first, second].find((answer) => !answer.message!.startsWith('Already done.'))!
    expect([first, second]).toContainEqual(again(plain))
    expect(await createOrder(arjun, input)).toEqual(plain)
    expect(await createOrder(arjun, { ...input, address: { ...input.address, line1: '24 Lavelle Road' } })).toEqual({
      ok: false,
      number: first.number,
      message: `Order ${first.number} had already been placed, without the changes made since. Open the order to make them there, or place this as another order.`,
    })
    expect(await createOrder(arjun, { ...input, lines: [{ variantId: id, quantity: 2 }] })).toMatchObject({ ok: false, number: first.number })
    expect(await db.$count(orders, eq(orders.email, who.email))).toBe(1)
    expect((await orderOf(first.number!)).shippingAddress.line1).toBe('22 Lavelle Road')
    expect(await stockOf(id)).toBe(before - 1)
    expect(await sent(who.email, 'order-confirmed')).toHaveLength(1)
  })
})

it('counts pieces as received once in the ledger too', async () => {
  const [neha, id, form] = [await actor('assistant'), await poplin(), key()]
  await setStock(id, 4)
  const before = await db.$count(stockMovements, eq(stockMovements.variantId, id))
  for (let n = 0; n < 3; n++) await adjustStock(neha, { variantId: id, reason: 'received', quantity: 6, expected: null, note: 'Order 114' }, form)
  expect(await stockOf(id)).toBe(10)
  expect(await db.$count(stockMovements, eq(stockMovements.variantId, id))).toBe(before + 1)
})
