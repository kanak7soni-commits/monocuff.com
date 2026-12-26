import { execSync } from 'node:child_process'
import { asc, eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { CancelReason } from '@/lib/admin-orders'
import { STAFF_DISCOUNT_LABEL } from '@/lib/office-orders'
import type { LimitedReturns } from '@/lib/return-terms'

/*
 * Every message the shop writes, in every condition its words depend on, held word for word to the texts
 * in ./message-words (made with the code as it was before the owner could edit them): while nobody has
 * changed the words in the office (Messages, Wording), the shop writes exactly this. Written once for a
 * shop that is being tried out, where every channel is spoken of, and once for one that sends emails only
 * (src/server/senders). A text changed on purpose, in src/content/messages.ts, is recorded again with
 * `vitest -u` and read in the diff.
 */

/** The details that were empty in some message of each kind, for what the office says of them (`sometimes`). */
const empty = vi.hoisted(() => new Map<string, Set<string>>())
vi.mock('@/lib/site/messages', async (original) => {
  const words = await original<typeof import('@/lib/site/messages')>()
  return {
    ...words,
    composeMessage: (...[settings, key, details]: Parameters<typeof words.composeMessage>) => {
      const none = words.messageKind(key).details.filter((name) => !words.detailDefinition(name).joins && [details.email, details.mobile].some((said) => !said[name]?.trim()))
      empty.set(key, new Set([...(empty.get(key) ?? []), ...none]))
      return words.composeMessage(settings, key, details)
    },
  }
})

type Json = Record<string, unknown>
/** Settings that differ from the starting ones, by document: merged into what is stored. */
type Changed = Record<string, Json>

async function shopThatSends(provider: 'outbox' | 'resend') {
  vi.resetModules()
  vi.stubEnv('MESSAGE_PROVIDER', provider)
  vi.stubEnv('RESEND_API_KEY', 're_test_key')
  vi.stubEnv('RESEND_API_URL', 'http://127.0.0.1:9')
  const [messages, { db }, schema, { getSettings }] = await Promise.all([import('@/server/messages'), import('@/server/db/client'), import('@/server/db/schema'), import('@/server/site')])
  return { messages, db, schema, getSettings }
}
type Shop = Awaited<ReturnType<typeof shopThatSends>>
type Messages = Shop['messages']

const merged = (stored: Json, change: Json): Json =>
  Object.fromEntries(
    [...new Set([...Object.keys(stored), ...Object.keys(change)])].map((key) => {
      const [was, now] = [stored[key], change[key]]
      if (!(key in change)) return [key, was]
      return [key, now && was && typeof now === 'object' && !Array.isArray(now) ? merged(was as Json, now as Json) : now]
    }),
  )

/** Runs `run` with settings changed, then puts them back. */
async function withSettings(shop: Shop, changed: Changed, run: () => Promise<void>) {
  const { db, schema } = shop
  const before = new Map<string, unknown>()
  for (const [group, change] of Object.entries(changed)) {
    const key = `settings.${group}`
    const [row] = await db.select({ published: schema.siteDocuments.published }).from(schema.siteDocuments).where(eq(schema.siteDocuments.key, key))
    before.set(key, row!.published)
    await db.update(schema.siteDocuments).set({ published: merged(row!.published as Json, change) }).where(eq(schema.siteDocuments.key, key))
  }
  try {
    await run()
  } finally {
    for (const [key, published] of before) await db.update(schema.siteDocuments).set({ published }).where(eq(schema.siteDocuments.key, key))
  }
}

/** One condition: what it is, what is written, and the settings it depends on. */
type Case = [name: string, write: (m: Messages) => Promise<unknown>, changed?: Changed]

async function textsOf(shop: Shop, cases: readonly Case[]): Promise<string> {
  const { db, schema, messages } = shop
  const out: string[] = []
  for (const [name, write, changed = {}] of cases) {
    await db.delete(schema.outbox)
    await withSettings(shop, changed, async () => void (await write(messages)))
    const rows = await db.select().from(schema.outbox).orderBy(asc(schema.outbox.createdAt))
    out.push(`════ ${name}`)
    if (!rows.length) out.push('(nothing)')
    for (const row of rows) out.push(`── ${row.template}, ${row.channel} to ${row.recipient}${row.subject === null ? '' : `\nSubject: ${row.subject}`}\n\n${row.body}`)
  }
  return `${out.join('\n\n')}\n`
}

/* ───────────────────────── What they are written about ───────────────────────── */

const ANANYA = { email: 'ananya.rao@gmail.com', mobile: '+919820041873', whatsapp: false, orderNumber: 'SF-0418' }
const REFUND = { amount: 1_598_00, destination: 'your card ending 4417', timing: 'slow' as const }
const LESS_FEE = { ...REFUND, amount: 1_498_00, returnFee: 100_00 }
/** What is repaid of the customer's courier charge: up to a limit, nothing, or all of it when the fault is the shop's. */
const UP_TO_500 = { cap: 500_00, fault: false }
const NOT_REPAID = { cap: 0, fault: false }
const OUR_FAULT = { cap: 0, fault: true }
const RETURN = { email: ANANYA.email, mobile: ANANYA.mobile, returnNumber: 'RT-0120' }
/** Items exchanged: for another size, or replaced when they come in one. */
const [L, XL, M, ONE] = [{ size: 'L' }, { size: 'XL' }, { size: 'M' }, { size: 'One size' }]
const WHITE_S = { name: 'The Oxford Shirt', colourName: 'White', size: 'S' }
const SKY_LINEN = { name: 'The Linen Shirt', colourName: 'Sky', size: 'M' }
const BOOKED = { ...RETURN, items: [WHITE_S], refundAmount: 799_00 }
const EXCHANGE_BOOKED = { ...RETURN, items: [WHITE_S], exchangeOnly: true, refundAmount: 0 }

const WHATSAPP_OFF: Changed = { contact: { whatsapp: { on: false } } }
const WHATSAPP_APART: Changed = { contact: { whatsapp: { on: true, phone: '+91 98200 11223' } } }
const NO_EXCHANGES: Changed = { policies: { exchangesOn: false } }

const LIMITED: [string, LimitedReturns | undefined][] = [
  ['every item under the usual terms', undefined],
  ['every item not returnable', { all: true, none: true, exchange: false }],
  ['every item exchange only', { all: true, none: false, exchange: true }],
  ['every item on one of the other terms', { all: true, none: true, exchange: true }],
  ['some items not returnable', { all: false, none: true, exchange: false }],
  ['some items exchange only', { all: false, none: false, exchange: true }],
  ['some items on each of the other terms', { all: false, none: true, exchange: true }],
]

const OXFORD = { name: 'The Oxford Shirt', colourName: 'Sky', sizeLabel: 'Size M', quantity: 2, unitPrice: 799_00 }
const LINEN = { name: 'The Linen Shirt', colourName: 'White', sizeLabel: 'Size 3XL (50)', quantity: 1, unitPrice: 1_199_00 }
/** Items of a return, as its order keeps them. */
const SKY_M = { name: 'The Oxford Shirt', colourName: 'Sky', size: 'M' }
const WHITE_M = { name: 'The Linen Shirt', colourName: 'White', size: 'M' }
/** An item accepted for exchange, and its new size. */
const NEW_L = { name: 'The Denim Shirt', size: 'L' }
const confirmation = {
  ...ANANYA,
  name: 'Ananya Rao',
  items: [OXFORD],
  address: { fullName: 'Ananya Rao', line1: 'Flat 402, Sea Breeze Apartments', line2: 'Turner Road, Bandra West', city: 'Mumbai', stateName: 'Maharashtra', pin: '400050' },
  total: 1_598_00,
  deliveryFee: 0,
  codFee: 0,
  arrives: 'Thursday 29 October',
  returns: { days: 15, fee: 0 },
}

const invoice = {
  number: 'SF/2026-27/0418',
  date: '29 October 2026',
  billedTo: 'Ananya Rao, Mumbai, Maharashtra',
  gstin: null,
  placeOfSupply: 'Maharashtra, code 27',
  interState: false,
  rows: [
    { description: 'The Oxford Shirt', detail: 'Sky, size M', code: '6205', codeKind: 'HSN' as const, quantity: 2, unitTaxable: 761_00, discount: 100_00, taxable: 1_422_00, rate: 5, cgst: 35_55, sgst: 35_55, igst: 0, total: 1_493_10 },
    { description: 'Delivery', code: '9968', codeKind: 'SAC' as const, quantity: 1, unitTaxable: 75_24, discount: 0, taxable: 75_24, rate: 5, cgst: 1_88, sgst: 1_88, igst: 0, total: 79_00 },
  ],
  totals: { discount: 100_00, taxable: 1_497_24, cgst: 37_43, sgst: 37_43, igst: 0, tax: 74_86, total: 1_572_10 },
  total: 1_572_10,
  seller: { legalName: 'Stitchford Clothing Private Limited', registeredOffice: '4 Mill Lane, Mumbai 400013', gstin: '27AABCS1429B1ZQ', stateCode: '27' },
}
const interStateInvoice = {
  ...invoice,
  billedTo: 'Rao Textiles, Bengaluru, Karnataka',
  gstin: '29AABCR1234C1Z5',
  placeOfSupply: 'Karnataka, code 29',
  interState: true,
  rows: invoice.rows.map((row) => ({ ...row, igst: row.cgst + row.sgst, cgst: 0, sgst: 0 })),
  totals: { ...invoice.totals, igst: 74_86, cgst: 0, sgst: 0 },
  seller: { ...invoice.seller, cin: 'U18101MH2020PTC123456' },
}

const dispatched = {
  ...ANANYA,
  carrier: 'Delhivery',
  awb: '77312045881',
  trackingUrl: null,
  deliveryCode: null,
  arrives: 'Thursday 29 October',
  invoice,
  hasAccount: true,
}
const TRACKING = 'https://www.delhivery.com/track/package/77312045881'
const OWN = { carrier: 'Own delivery', awb: null, trackingUrl: null }
const outFor = { ...ANANYA, carrier: 'Delhivery', awb: '77312045881', trackingUrl: null, deliveryCode: null, cash: null }

const pickedUp = { ...RETURN, newSizes: [], sizesFollow: false, exchangeOnly: false, refund: REFUND }
const received = { ...pickedUp, missing: [], refused: [] }
const cancelledReturn = { ...RETURN, newSizes: [], exchangeOnly: false, askedByCustomer: true, pickup: true, returnUntil: 'Saturday 28 November' }
const aboutReturn = { ...RETURN, kind: 'return' as const }
const aboutExchange = { ...RETURN, kind: 'exchange' as const }
const parcel = { carrier: 'Blue Dart', awb: '50412288', trackingUrl: null }

/* ───────────────────────── The kinds, by group ───────────────────────── */

const signingIn: Case[] = [
  ['sign-in code by SMS', (m) => m.sendSignInCode(ANANYA.mobile, '418 207')],
  ['sign-in code by email', (m) => m.sendSignInCodeByEmail(ANANYA.email, '418207')],
  ['sign-in code by email, no WhatsApp', (m) => m.sendSignInCodeByEmail(ANANYA.email, '418207'), WHATSAPP_OFF],
  ['sign-in code by email, WhatsApp on a number of its own', (m) => m.sendSignInCodeByEmail(ANANYA.email, '418207'), WHATSAPP_APART],
]

const orderConfirmed: Case[] = [
  ['order confirmed, free delivery', (m) => m.sendOrderConfirmation(confirmation)],
  ['order confirmed, a delivery fee', (m) => m.sendOrderConfirmation({ ...confirmation, deliveryFee: 79_00, total: 1_677_00 })],
  ['order confirmed, two items by express delivery', (m) => m.sendOrderConfirmation({ ...confirmation, items: [OXFORD, LINEN], express: true, deliveryFee: 149_00, total: 2_946_00 })],
  ['order confirmed, items with their own return terms', (m) =>
    m.sendOrderConfirmation({ ...confirmation, items: [OXFORD, { ...LINEN, noReturns: true }, { ...OXFORD, colourName: 'White', exchangeOnly: true }], total: 4_395_00, returns: { limited: { all: false, none: true, exchange: true }, days: 15, fee: 0 } })],
  ['order confirmed, an address with a landmark', (m) => m.sendOrderConfirmation({ ...confirmation, address: { ...confirmation.address, landmark: 'opposite the post office' } })],
  ['order confirmed, updates on WhatsApp', (m) => m.sendOrderConfirmation({ ...confirmation, whatsapp: true })],
  ['order confirmed, updates on WhatsApp, which the shop does not offer', (m) => m.sendOrderConfirmation({ ...confirmation, whatsapp: true }), WHATSAPP_OFF],
  ['order confirmed, no email address', (m) => m.sendOrderConfirmation({ ...confirmation, email: '' })],
  ['order confirmed, one name only', (m) => m.sendOrderConfirmation({ ...confirmation, name: 'Kabir' })],
  ['order confirmed, a discount', (m) => m.sendOrderConfirmation({ ...confirmation, items: [{ ...OXFORD, unitPrice: 999_00 }], discount: { label: 'Any 2 shirts for ₹1,799', amount: 199_00 }, total: 1_799_00 })],
  ['order confirmed, a code', (m) => m.sendOrderConfirmation({ ...confirmation, discount: { label: '10% off', amount: 159_80 }, deliveryFee: 79_00, total: 1_517_20 })],
  ['order confirmed, a discount given by staff', (m) => m.sendOrderConfirmation({ ...confirmation, discount: { label: STAFF_DISCOUNT_LABEL, amount: 100_00 }, total: 1_498_00 })],
  ['order confirmed at a stall, which has no address', (m) => m.sendOrderConfirmation({ ...confirmation, address: { ...confirmation.address, line1: '', line2: '', city: '', pin: '' }, cashOnDelivery: true })],
  ...([0, 79_00] as const).flatMap((deliveryFee) =>
    ([0, 49_00] as const).map((codFee): Case => [`order confirmed, cash on delivery, delivery ${deliveryFee / 100}, cash fee ${codFee / 100}`, (m) => m.sendOrderConfirmation({ ...confirmation, cashOnDelivery: true, deliveryFee, codFee, total: 1_598_00 + deliveryFee + codFee })]),
  ),
  ['order confirmed, cash on delivery, which staff confirm by phone first', (m) => m.sendOrderConfirmation({ ...confirmation, cashOnDelivery: true, mayCall: true })],
  ['order confirmed, cash on delivery with nothing to pay', (m) => m.sendOrderConfirmation({ ...confirmation, cashOnDelivery: true, discount: { label: STAFF_DISCOUNT_LABEL, amount: 1_598_00 }, total: 0 })],
  ['order confirmed, cash on delivery with a discount', (m) => m.sendOrderConfirmation({ ...confirmation, cashOnDelivery: true, codFee: 49_00, items: [{ ...OXFORD, unitPrice: 999_00 }], discount: { label: 'Any 2 shirts for ₹1,799', amount: 199_00 }, total: 1_848_00 })],
  ...LIMITED.flatMap(([what, limited]): Case[] =>
    [{}, NO_EXCHANGES].flatMap((changed) =>
      ([0, 99_00] as const).map((fee): Case => [
        `order confirmed, ${what}, ${changed === NO_EXCHANGES ? 'no exchanges' : 'exchanges'}, return fee ${fee / 100}`,
        (m) => m.sendOrderConfirmation({ ...confirmation, mobile: '', returns: { limited, days: 15, fee } }),
        changed,
      ]),
    ),
  ),
  ['order confirmed, another courier and return window', (m) => m.sendOrderConfirmation({ ...confirmation, returns: { days: 30, fee: 0 } }), { delivery: { couriers: [{ name: 'Blue Dart', trackingUrl: '', on: true }] }, policies: { returnDays: 30 }, store: { name: 'Loom & Thread' } }],
  ['order confirmed, the customer sends returns', (m) => m.sendOrderConfirmation({ ...confirmation, mobile: '', returns: { days: 15, fee: 0, courierCap: 500_00 } })],
  ['order confirmed, the customer sends returns at their own cost, a return fee', (m) => m.sendOrderConfirmation({ ...confirmation, mobile: '', returns: { days: 15, fee: 99_00, courierCap: 0 } })],
  ['replacement confirmed', (m) => m.sendOrderConfirmation({ ...confirmation, orderNumber: 'SF-0431', replaces: 'SF-0418' })],
  ['replacement confirmed, on WhatsApp', (m) => m.sendOrderConfirmation({ ...confirmation, orderNumber: 'SF-0431', replaces: 'SF-0418', whatsapp: true })],
  ...([true, false] as const).flatMap((account): Case[] => [
    [`stall receipt${account ? '' : ', no WhatsApp'}`, (m) => m.sendStallReceipt({ ...ANANYA, name: 'Ananya Rao', total: 1_572_10, paid: account ? 'by UPI' : 'in cash', returnUntil: 'Saturday 28 November', returns: { days: 15, fee: 0 }, invoice }), account ? {} : WHATSAPP_OFF],
  ]),
  ['stall receipt, some items exchange only, a fee for returns', (m) => m.sendStallReceipt({ ...ANANYA, name: 'Ananya Rao', total: 1_572_10, paid: 'by card', returnUntil: 'Saturday 28 November', returns: { days: 15, fee: 99_00, limited: { all: false, none: false, exchange: true } }, invoice: interStateInvoice })],
]

const orderChanged: Case[] = [
  ['order updated', (m) => m.sendOrderUpdated({ ...ANANYA, changes: ['It will be delivered to 12 Hill Road, Bandra West, Mumbai 400050.'] })],
  ['order updated twice, no WhatsApp', (m) => m.sendOrderUpdated({ ...ANANYA, changes: ['It will be delivered to 12 Hill Road, Bandra West, Mumbai 400050.', 'The mobile number for delivery is now +91 98110 22334.'] }), WHATSAPP_OFF],
  ['order items changed, the same total', (m) => m.sendOrderItemsChanged({ ...ANANYA, change: 'You will now receive the Oxford Shirt in Sky in size L instead of size M.', total: null, refund: null, cashOnDelivery: false })],
  ['order items changed, one of two', (m) => m.sendOrderItemsChanged({ ...ANANYA, change: 'You will now receive the Oxford Shirt in Sky in size L instead of size M (quantity 1 of 2).', total: null, refund: null, cashOnDelivery: false })],
  ['order items changed, a refund', (m) => m.sendOrderItemsChanged({ ...ANANYA, change: 'The Oxford Shirt in Sky, size M, has been removed.', total: 799_00, refund: { amount: 799_00, destination: 'your card ending 4417', timing: 'slow' }, cashOnDelivery: false })],
  ['order items changed, a refund in cash', (m) => m.sendOrderItemsChanged({ ...ANANYA, change: 'The Oxford Shirt in Sky, size M, has been removed.', total: 799_00, refund: { amount: 799_00, destination: null, timing: 'slow' }, cashOnDelivery: false })],
  ['order items changed, cash on delivery', (m) => m.sendOrderItemsChanged({ ...ANANYA, change: 'The Oxford Shirt in Sky, size M, has been removed.', total: 799_00, refund: null, cashOnDelivery: true })],
  ['order items changed, nothing to pay back', (m) => m.sendOrderItemsChanged({ ...ANANYA, change: 'The Oxford Shirt in Sky, size M, has been removed.', total: 799_00, refund: null, cashOnDelivery: false })],
  ...(['customer', 'unavailable', 'undeliverable', 'payment', 'undelivered', 'lost', 'other'] satisfies CancelReason[]).flatMap((reason) =>
    [REFUND, null].map((refund): Case => [`order cancelled, ${reason}, ${refund ? 'paid' : 'not paid'}`, (m) => m.sendOrderCancelled({ ...ANANYA, reason, refund, refunded: 0 })]),
  ),
  ['order cancelled, already refunded', (m) => m.sendOrderCancelled({ ...ANANYA, reason: 'undelivered', refund: null, refunded: 1_598_00 })],
  ['order cancelled, paid by UPI', (m) => m.sendOrderCancelled({ ...ANANYA, reason: 'customer', refund: { ...REFUND, destination: 'the UPI account you paid from (ananyarao@okicici)', timing: 'fast' }, refunded: 0 })],
  ['order cancelled, paid in cash', (m) => m.sendOrderCancelled({ ...ANANYA, reason: 'customer', refund: { ...REFUND, destination: null }, refunded: 0 })],
  ['order cancelled, on WhatsApp, with a number of its own', (m) => m.sendOrderCancelled({ ...ANANYA, whatsapp: true, reason: 'unavailable', refund: REFUND, refunded: 0 }), WHATSAPP_APART],
]

const delivery: Case[] = [
  ['dispatched, with an account', (m) => m.sendOrderDispatched(dispatched)],
  ['dispatched, a guest', (m) => m.sendOrderDispatched({ ...dispatched, hasAccount: false })],
  ['dispatched, the courier’s tracking page', (m) => m.sendOrderDispatched({ ...dispatched, trackingUrl: TRACKING })],
  ['dispatched, own delivery', (m) => m.sendOrderDispatched({ ...dispatched, ...OWN })],
  ['dispatched, the day already passed', (m) => m.sendOrderDispatched({ ...dispatched, arrives: null })],
  ['dispatched, later than promised', (m) => m.sendOrderDispatched({ ...dispatched, arrives: 'Saturday 31 October', arrivesWas: 'Thursday 29 October' })],
  ['dispatched, a replacement without an invoice', (m) => m.sendOrderDispatched({ ...dispatched, invoice: null })],
  ['dispatched, an invoice to another state and a GSTIN', (m) => m.sendOrderDispatched({ ...dispatched, invoice: interStateInvoice })],
  ['dispatched, a delivery code', (m) => m.sendOrderDispatched({ ...dispatched, deliveryCode: '4821' })],
  ['dispatched, a delivery code, on WhatsApp', (m) => m.sendOrderDispatched({ ...dispatched, whatsapp: true, deliveryCode: '4821', trackingUrl: TRACKING })],
  ['dispatched, a delivery code, on WhatsApp, which the shop does not offer', (m) => m.sendOrderDispatched({ ...dispatched, whatsapp: true, deliveryCode: '4821' }), WHATSAPP_OFF],
  ['dispatched, own delivery with a code and no invoice', (m) => m.sendOrderDispatched({ ...dispatched, ...OWN, deliveryCode: '4821', arrives: null, invoice: null })],
  ['dispatched, no email address', (m) => m.sendOrderDispatched({ ...dispatched, email: '', deliveryCode: '4821' })],
  ['delivery later', (m) => m.sendDeliveryDateChanged({ ...ANANYA, arrives: 'Saturday 31 October', was: 'Thursday 29 October', later: true })],
  ['delivery earlier', (m) => m.sendDeliveryDateChanged({ ...ANANYA, arrives: 'Tuesday 27 October', was: 'Thursday 29 October', later: false })],
  ['out for delivery', (m) => m.sendOutForDelivery(outFor)],
  ['out for delivery, a code', (m) => m.sendOutForDelivery({ ...outFor, deliveryCode: '4821' })],
  ['out for delivery, cash to collect', (m) => m.sendOutForDelivery({ ...outFor, cash: 1_647_00 })],
  ['out for delivery, cash to collect and a code', (m) => m.sendOutForDelivery({ ...outFor, cash: 1_647_00, deliveryCode: '4821' })],
  ['out for delivery, a code, on WhatsApp, the courier’s tracking page', (m) => m.sendOutForDelivery({ ...outFor, whatsapp: true, deliveryCode: '4821', trackingUrl: TRACKING })],
  ['out for delivery, own delivery', (m) => m.sendOutForDelivery({ ...outFor, ...OWN })],
  ['out for delivery, own delivery with a code', (m) => m.sendOutForDelivery({ ...outFor, ...OWN, deliveryCode: '4821' })],
  ['tracking details changed', (m) => m.sendParcelChanged({ ...ANANYA, ...parcel })],
  ['tracking details changed, the courier’s tracking page', (m) => m.sendParcelChanged({ ...ANANYA, ...parcel, trackingUrl: TRACKING })],
  ['tracking details changed, own delivery', (m) => m.sendParcelChanged({ ...ANANYA, ...OWN })],
  ['delivery attempted, on a new day', (m) => m.sendDeliveryAttempted({ ...ANANYA, because: 'no one was available to receive the parcel', comingBack: false, arrives: 'Saturday 31 October' })],
  ['delivery attempted, the same day kept', (m) => m.sendDeliveryAttempted({ ...ANANYA, because: 'no one was available to receive the parcel', comingBack: false, arrives: null })],
  ['delivery attempted, no reason given', (m) => m.sendDeliveryAttempted({ ...ANANYA, because: null, comingBack: false, arrives: null })],
  ['delivery attempted, the parcel comes back', (m) => m.sendDeliveryAttempted({ ...ANANYA, because: 'the address is incomplete', comingBack: true, arrives: null })],
  ['delivery attempted, the parcel comes back, no reason given', (m) => m.sendDeliveryAttempted({ ...ANANYA, because: null, comingBack: true, arrives: null }), WHATSAPP_OFF],
  ['order sent again', (m) => m.sendOrderSentAgain({ ...ANANYA, arrives: 'Tuesday 3 November' })],
  ...LIMITED.flatMap(([what, limited]): Case[] =>
    [true, false].flatMap((hasAccount) =>
      [{}, NO_EXCHANGES].map((changed): Case => [
        `delivered, ${hasAccount ? 'an account' : 'a guest'}, ${what}, ${changed === NO_EXCHANGES ? 'no exchanges' : 'exchanges'}`,
        (m) => m.sendOrderDelivered({ ...ANANYA, mobile: '', deliveredOn: 'Thursday 29 October', returnUntil: 'Friday 13 November', returns: { limited, days: 15, fee: 0 }, hasAccount }),
        changed,
      ]),
    ),
  ),
  ['delivered, recorded once the return window had closed', (m) => m.sendOrderDelivered({ ...ANANYA, deliveredOn: 'Thursday 29 October', returnUntil: null, returns: { days: 15, fee: 0 }, hasAccount: true })],
  ['delivered, a return fee, by SMS too', (m) => m.sendOrderDelivered({ ...ANANYA, deliveredOn: 'Thursday 29 October', returnUntil: 'Friday 13 November', returns: { days: 15, fee: 99_00 }, hasAccount: true })],
  ['delivered, a guest, no WhatsApp', (m) => m.sendOrderDelivered({ ...ANANYA, deliveredOn: 'Thursday 29 October', returnUntil: 'Friday 13 November', returns: { days: 15, fee: 0 }, hasAccount: false }), WHATSAPP_OFF],
  ['delivered, a guest, WhatsApp on a number of its own', (m) => m.sendOrderDelivered({ ...ANANYA, deliveredOn: 'Thursday 29 October', returnUntil: 'Friday 13 November', returns: { days: 15, fee: 0 }, hasAccount: false }), WHATSAPP_APART],
  ['delivered, the customer sends returns', (m) => m.sendOrderDelivered({ ...ANANYA, deliveredOn: 'Thursday 29 October', returnUntil: 'Friday 13 November', returns: { days: 15, fee: 0, courierCap: 500_00 }, hasAccount: true })],
  ['delivered, a guest who sends returns at their own cost', (m) => m.sendOrderDelivered({ ...ANANYA, deliveredOn: 'Thursday 29 October', returnUntil: 'Friday 13 November', returns: { days: 15, fee: 0, courierCap: 0 }, hasAccount: false })],
  ['delivery corrected', (m) => m.sendDeliveredWithdrawn({ ...ANANYA, comingBack: false })],
  ['delivery corrected, the parcel comes back', (m) => m.sendDeliveredWithdrawn({ ...ANANYA, comingBack: true })],
]

const refunds: Case[] = [
  ['refund for an order, to a card', (m) => m.sendRefundIssued({ ...ANANYA, amount: 1_598_00, destination: 'your card ending 4417', expectedBy: 'Monday 2 November', dependsOnBank: true })],
  ['refund for an order, by UPI, with its fees', (m) => m.sendRefundIssued({ ...ANANYA, amount: 1_677_00, destination: 'your UPI account', expectedBy: 'Friday 30 October', dependsOnBank: false, fees: 'the ₹79 delivery charge' })],
  ['refund for an order, in cash', (m) => m.sendRefundIssued({ ...ANANYA, amount: 1_598_00, destination: null })],
  ['refund for a return', (m) => m.sendRefundIssued({ ...ANANYA, returnNumber: 'RT-0120', amount: 799_00, destination: 'your card ending 4417', expectedBy: 'Monday 2 November', dependsOnBank: true })],
  ['refund for a return, lower, with a courier charge paid back', (m) => m.sendRefundIssued({ ...ANANYA, returnNumber: 'RT-0120', amount: 700_00, destination: 'your UPI account', expectedBy: 'Friday 30 October', dependsOnBank: false, lowerBecause: ' the shirt was washed', courierPaid: 85_00 })],
  ['refund for a return, less the return fee', (m) => m.sendRefundIssued({ ...ANANYA, returnNumber: 'RT-0120', amount: 699_00, returnFee: 100_00, destination: 'your card ending 4417', expectedBy: 'Monday 2 November', dependsOnBank: true })],
  ['refund for a return, less the return fee and lower, with its fees', (m) => m.sendRefundIssued({ ...ANANYA, returnNumber: 'RT-0120', amount: 650_00, returnFee: 100_00, destination: 'your UPI account', expectedBy: 'Friday 30 October', dependsOnBank: false, fees: 'the ₹49 cash on delivery fee', lowerBecause: 'the shirt was washed' })],
  ['refund for a return, lower for a sentence, with its fees', (m) => m.sendRefundIssued({ ...ANANYA, returnNumber: 'RT-0120', amount: 700_00, destination: 'your bank account', expectedBy: 'Monday 2 November', dependsOnBank: true, fees: 'the ₹79 delivery charge', lowerBecause: 'The tags were missing.' }), WHATSAPP_OFF],
  ['refund for a return, in cash', (m) => m.sendRefundIssued({ ...ANANYA, returnNumber: 'RT-0120', amount: 799_00, destination: null })],
  ['refund for a return, in cash, less the return fee and lower, with a courier charge paid back', (m) => m.sendRefundIssued({ ...ANANYA, returnNumber: 'RT-0120', amount: 650_00, returnFee: 100_00, destination: null, lowerBecause: 'the shirt was washed', courierPaid: 85_00 })],
]

const returnsBooked: Case[] = [
  ['return booked', (m) => m.sendReturnScheduled({ ...BOOKED, pickup: 'Friday 30 October' })],
  ['return booked, one new size at the pickup', (m) => m.sendReturnScheduled({ ...BOOKED, pickup: 'Friday 30 October', newSizes: [L] })],
  ['return booked, two new sizes at the pickup', (m) => m.sendReturnScheduled({ ...BOOKED, items: [WHITE_S, SKY_LINEN], pickup: 'Friday 30 October', newSizes: [L, XL] })],
  ['return booked, two of one item', (m) => m.sendReturnScheduled({ ...BOOKED, items: [{ ...WHITE_S, quantity: 2 }], pickup: 'Friday 30 October' })],
  ['return booked, several items', (m) => m.sendReturnScheduled({ ...BOOKED, items: [{ ...WHITE_S, quantity: 2 }, SKY_LINEN, { ...SKY_LINEN, size: 'L' }], pickup: 'Friday 30 October' })],
  ['exchange booked, one new size at the pickup', (m) => m.sendReturnScheduled({ ...EXCHANGE_BOOKED, pickup: 'Friday 30 October', newSizes: [L], exchangeAt: 'pickup' })],
  ['exchange booked, the new size afterwards', (m) => m.sendReturnScheduled({ ...EXCHANGE_BOOKED, pickup: 'Friday 30 October', newSizes: [L], exchangeAt: 'after' })],
  ['exchange booked, an item in one size at the pickup', (m) => m.sendReturnScheduled({ ...EXCHANGE_BOOKED, pickup: 'Friday 30 October', newSizes: [ONE], exchangeAt: 'pickup' })],
  ['exchange booked, two of an item in one size at the pickup', (m) => m.sendReturnScheduled({ ...EXCHANGE_BOOKED, pickup: 'Friday 30 October', newSizes: [{ ...ONE, quantity: 2 }], exchangeAt: 'pickup' })],
  ['exchange booked, a new size and an item in one size at the pickup', (m) => m.sendReturnScheduled({ ...EXCHANGE_BOOKED, pickup: 'Friday 30 October', newSizes: [L, ONE], exchangeAt: 'pickup' })],
  ['return and exchange booked, the new sizes afterwards', (m) => m.sendReturnScheduled({ ...BOOKED, pickup: 'Friday 30 October', newSizes: [L, XL], exchangeAt: 'after' })],
  ['return booked, sent by the customer', (m) => m.sendReturnScheduled({ ...BOOKED, pickup: null, courierCharge: UP_TO_500 })],
  ['return booked, sent by the customer at their own cost', (m) => m.sendReturnScheduled({ ...BOOKED, pickup: null, courierCharge: NOT_REPAID })],
  ['return booked, sent by the customer through the shop’s fault', (m) => m.sendReturnScheduled({ ...BOOKED, pickup: null, courierCharge: OUR_FAULT })],
  ['exchange booked, sent by the customer', (m) => m.sendReturnScheduled({ ...EXCHANGE_BOOKED, pickup: null, courierCharge: UP_TO_500, newSizes: [L] })],
  ['return booked, already on its way', (m) => m.sendReturnScheduled({ ...BOOKED, pickup: null, courierCharge: UP_TO_500, parcel: { carrier: 'India Post', awb: 'EM123456789IN' } })],
  ['return and exchange booked, already on its way without a number', (m) => m.sendReturnScheduled({ ...BOOKED, items: [WHITE_S, SKY_LINEN], pickup: null, courierCharge: NOT_REPAID, parcel: { carrier: 'India Post', awb: null }, newSizes: [L, M] })],
  ['return booked, one day to check it', (m) => m.sendReturnScheduled({ ...BOOKED, pickup: 'Friday 30 October' }), { policies: { promises: { returnCheckDays: 1, pickupHours: 'between 9 am and 6 pm' } } }],
  ['return booked, with the return fee', (m) => m.sendReturnScheduled({ ...BOOKED, pickup: 'Friday 30 October', returnFee: 100_00 })],
  ['return booked, sent by the customer, with the return fee', (m) => m.sendReturnScheduled({ ...BOOKED, pickup: null, courierCharge: UP_TO_500, newSizes: [L], returnFee: 100_00 })],
  ['return booked, with no refund due', (m) => m.sendReturnScheduled({ ...BOOKED, refundAmount: 0, pickup: 'Friday 30 October' })],
  ['return booked, with a return fee as high as its refund', (m) => m.sendReturnScheduled({ ...BOOKED, refundAmount: 0, returnFee: 800_00, pickup: 'Friday 30 October' })],
  ['return booked, no email address', (m) => m.sendReturnScheduled({ ...BOOKED, email: '', pickup: 'Friday 30 October' })],
  ['return changed to a refund', (m) => m.sendReturnChanged(aboutReturn, { item: SKY_M, exchangeSize: null, received: false, refund: REFUND })],
  ['return changed to a refund, less the return fee', (m) => m.sendReturnChanged(aboutReturn, { item: SKY_M, exchangeSize: null, received: false, refund: LESS_FEE })],
  ['return changed to a refund, already received', (m) => m.sendReturnChanged(aboutReturn, { item: SKY_M, exchangeSize: null, received: true, refund: REFUND })],
  ['return changed, with nothing to refund', (m) => m.sendReturnChanged(aboutReturn, { item: SKY_M, exchangeSize: null, received: false, refund: null })],
  ['return changed to another size', (m) => m.sendReturnChanged(aboutExchange, { item: SKY_M, exchangeSize: 'L', received: false, refund: null })],
  ['return changed to an exchange of an item in one size', (m) => m.sendReturnChanged(aboutExchange, { item: { ...WHITE_M, name: 'The Tie', size: 'One size' }, exchangeSize: 'One size', received: false, refund: null })],
  ['pickup changed', (m) => m.sendPickupChanged(aboutReturn, { pickup: 'Saturday 31 October', address: '12 Hill Road, Bandra West, Mumbai 400050', booked: false })],
  ['pickup booked in place of the customer’s courier', (m) => m.sendPickupChanged(aboutExchange, { pickup: 'Saturday 31 October', address: '12 Hill Road, Bandra West, Mumbai 400050', booked: true })],
  ['the customer will send it', (m) => m.sendCustomerSends(aboutReturn, { parcel: null, courierCharge: UP_TO_500 })],
  ['the customer will send it at their own cost', (m) => m.sendCustomerSends(aboutExchange, { parcel: null, courierCharge: NOT_REPAID })],
  ['the customer has sent it', (m) => m.sendCustomerSends(aboutReturn, { parcel: { carrier: 'India Post', awb: 'EM123456789IN' }, courierCharge: UP_TO_500 })],
  ['the customer has sent an exchange, without a number', (m) => m.sendCustomerSends(aboutExchange, { parcel: { carrier: 'India Post', awb: null }, courierCharge: UP_TO_500 }), WHATSAPP_OFF],
]

const returnsAfter: Case[] = [
  ['return picked up', (m) => m.sendReturnPickedUp(pickedUp)],
  ['return picked up, less the return fee', (m) => m.sendReturnPickedUp({ ...pickedUp, refund: LESS_FEE })],
  ['return picked up, nothing to refund', (m) => m.sendReturnPickedUp({ ...pickedUp, refund: null })],
  ['return picked up, one new size handed over', (m) => m.sendReturnPickedUp({ ...pickedUp, newSizes: [L] })],
  ['return picked up, two new sizes handed over', (m) => m.sendReturnPickedUp({ ...pickedUp, newSizes: [L, XL] })],
  ['return picked up, one new size to follow', (m) => m.sendReturnPickedUp({ ...pickedUp, newSizes: [L], sizesFollow: true })],
  ['exchange picked up, the new size handed over', (m) => m.sendReturnPickedUp({ ...pickedUp, newSizes: [L], exchangeOnly: true, refund: null })],
  ['exchange picked up, an item in one size to follow', (m) => m.sendReturnPickedUp({ ...pickedUp, newSizes: [ONE], sizesFollow: true, exchangeOnly: true, refund: null })],
  ['exchange picked up, two items in one size handed over', (m) => m.sendReturnPickedUp({ ...pickedUp, newSizes: [ONE, ONE], exchangeOnly: true, refund: null })],
  ['exchange picked up, two new sizes handed over', (m) => m.sendReturnPickedUp({ ...pickedUp, newSizes: [L, XL], exchangeOnly: true, refund: null })],
  ['exchange picked up, the new sizes to follow', (m) => m.sendReturnPickedUp({ ...pickedUp, newSizes: [L, XL], sizesFollow: true, exchangeOnly: true, refund: null })],
  ['return received', (m) => m.sendReturnReceived(received)],
  ['return received, less the return fee', (m) => m.sendReturnReceived({ ...received, refund: LESS_FEE })],
  ['return received, one item refused, less the return fee', (m) => m.sendReturnReceived({ ...received, refund: LESS_FEE, refused: [{ ...SKY_M, reason: 'the shirt has been worn' }] })],
  ['return received, a new size to follow', (m) => m.sendReturnReceived({ ...received, newSizes: [NEW_L], sizesFollow: true })],
  ['exchange received, the new size to follow', (m) => m.sendReturnReceived({ ...received, newSizes: [NEW_L], sizesFollow: true, exchangeOnly: true, refund: null })],
  ['exchange received, the new size handed over before', (m) => m.sendReturnReceived({ ...received, newSizes: [NEW_L], exchangeOnly: true, refund: null })],
  ['return received, nothing to refund', (m) => m.sendReturnReceived({ ...received, refund: null })],
  ['return received, fewer of one item', (m) => m.sendReturnReceived({ ...received, missing: [{ ...SKY_M, received: 1, booked: 2 }] })],
  ['return received, one item missing', (m) => m.sendReturnReceived({ ...received, missing: [{ ...SKY_M, received: 0, booked: 1 }] })],
  ['return received, one item refused', (m) => m.sendReturnReceived({ ...received, refund: null, refused: [{ ...SKY_M, reason: 'the shirt has been worn' }] })],
  [
    'return received, one item refused, a new size and an item in one size to follow',
    (m) => m.sendReturnReceived({ ...received, newSizes: [NEW_L, { name: 'The Tie', size: 'One size' }], sizesFollow: true, refused: [{ ...SKY_M, reason: 'the shirt has been worn' }] }),
  ],
  [
    'return received, items missing and refused, a new size to follow',
    (m) =>
      m.sendReturnReceived({
        ...received,
        newSizes: [NEW_L],
        sizesFollow: true,
        missing: [{ ...WHITE_M, received: 0, booked: 1 }],
        refused: [
          { ...SKY_M, reason: 'The shirt has been washed.' },
          { ...WHITE_M, name: 'The Poplin Shirt', reason: 'the tags are missing' },
        ],
      }),
    WHATSAPP_OFF,
  ],
  ['return marked as received by mistake', (m) => m.sendReceiptWithdrawn(aboutReturn)],
  ['exchange marked as received by mistake', (m) => m.sendReceiptWithdrawn(aboutExchange), { policies: { promises: { returnCheckDays: 1 } } }],
  ['a new size dispatched', (m) => m.sendReturnParcel(aboutExchange, { what: 'new-size', sizes: [L], parcel })],
  ['an item in one size dispatched', (m) => m.sendReturnParcel(aboutExchange, { what: 'new-size', sizes: [ONE], parcel })],
  ['two items in one size dispatched', (m) => m.sendReturnParcel(aboutExchange, { what: 'new-size', sizes: [ONE, ONE], parcel })],
  ['a new size and an item in one size dispatched', (m) => m.sendReturnParcel(aboutExchange, { what: 'new-size', sizes: [L, ONE], parcel })],
  ['new sizes dispatched, the courier’s tracking page', (m) => m.sendReturnParcel(aboutReturn, { what: 'new-size', sizes: [L, XL], parcel: { ...parcel, trackingUrl: TRACKING } })],
  ['a new size dispatched, own delivery', (m) => m.sendReturnParcel(aboutExchange, { what: 'new-size', sizes: [L], parcel: OWN })],
  ['items sent back', (m) => m.sendReturnParcel(aboutReturn, { what: 'sent-back', items: [SKY_M], parcel })],
  ['items sent back, the courier’s tracking page', (m) => m.sendReturnParcel(aboutReturn, { what: 'sent-back', items: [SKY_M], parcel: { ...parcel, trackingUrl: TRACKING } })],
  ['two items sent back', (m) => m.sendReturnParcel(aboutReturn, { what: 'sent-back', items: [SKY_M, WHITE_M], parcel })],
  ['three items sent back', (m) => m.sendReturnParcel(aboutReturn, { what: 'sent-back', items: [SKY_M, WHITE_M, { ...WHITE_M, name: 'The Tie', size: 'One size' }], parcel })],
  ['items sent back, own delivery', (m) => m.sendReturnParcel(aboutReturn, { what: 'sent-back', items: [SKY_M], parcel: OWN })],
  ...[true, false].flatMap((askedByCustomer) =>
    [true, false].map((pickup): Case => [`return cancelled ${askedByCustomer ? 'by the customer' : 'by the shop'}, ${pickup ? 'with a pickup' : 'no pickup'}`, (m) => m.sendReturnCancelled({ ...cancelledReturn, askedByCustomer, pickup })]),
  ),
  ['exchange cancelled', (m) => m.sendReturnCancelled({ ...cancelledReturn, newSizes: [L], exchangeOnly: true })],
  ['return cancelled, the window closed', (m) => m.sendReturnCancelled({ ...cancelledReturn, returnUntil: null })],
  ['return cancelled, no exchanges', (m) => m.sendReturnCancelled({ ...cancelledReturn, askedByCustomer: false }), NO_EXCHANGES],
]

const others: Case[] = [
  ['Notify me, by email', (m) => m.sendBackInStockRequestConfirmed(ANANYA.email, 'The Oxford Shirt', 'M', 'Sky')],
  ['Notify me, by SMS, one colour', (m) => m.sendBackInStockRequestConfirmed(ANANYA.mobile, 'The Oxford Shirt', 'M')],
  ['Notify me, one size', (m) => m.sendBackInStockRequestConfirmed(ANANYA.email, 'Cotton Belt', 'One size', 'Navy')],
  ...[ANANYA.email, ANANYA.mobile].flatMap((contact) =>
    (['M', 'One size'] as const).flatMap((size) =>
      ['Sky', null].map((colourName): Case => [`back in stock, ${contact.includes('@') ? 'by email' : 'by SMS'}, ${size}, ${colourName ?? 'one colour'}`, (m) => m.sendBackInStock(writer, { contact, productName: 'The Oxford Shirt', size, colourName, slug: 'the-oxford-shirt' })]),
    ),
  ),
  ['mobile number changed', (m) => m.sendMobileChanged({ was: '+919811022334', now: ANANYA.mobile, email: ANANYA.email })],
  ['mobile number added', (m) => m.sendMobileChanged({ was: null, now: ANANYA.mobile, email: ANANYA.email }), WHATSAPP_OFF],
  ['mobile number changed, no email address', (m) => m.sendMobileChanged({ was: '+919811022334', now: ANANYA.mobile, email: null })],
  ['email address changed, signs in with it', (m) => m.sendEmailChanged({ was: 'ananya@example.in', now: ANANYA.email, signsIn: true })],
  ['email address changed', (m) => m.sendEmailChanged({ was: 'ananya@example.in', now: ANANYA.email, signsIn: false })],
  ['email address added', (m) => m.sendEmailChanged({ was: null, now: ANANYA.email, signsIn: false })],
  ['account closing, signs in by email', (m) => m.sendClosingNotice({ email: ANANYA.email, emailSignsIn: true, mobile: ANANYA.mobile, years: 3, hours: 48 })],
  ['account closing, signs in by mobile', (m) => m.sendClosingNotice({ email: ANANYA.email, emailSignsIn: false, mobile: ANANYA.mobile, years: 1, hours: 48 })],
  ['account closing, a mobile number only', (m) => m.sendClosingNotice({ email: null, emailSignsIn: false, mobile: ANANYA.mobile, years: 3, hours: 48 })],
  ['account closed', (m) => m.sendAccountClosed({ email: ANANYA.email, emailSignsIn: false, mobile: ANANYA.mobile, hadAccount: true })],
  ['data of a guest deleted', (m) => m.sendAccountClosed({ email: ANANYA.email, emailSignsIn: false, mobile: ANANYA.mobile, hadAccount: false })],
  ['written by the office', (m) => m.sendWritten({ email: ANANYA.email, subject: 'Your order SF-0418', body: 'Thank you for your call.\n\nWe have asked the courier to call you before the delivery.' })],
  ['complaint acknowledged, by email', (m) => m.sendComplaintAcknowledged({ email: ANANYA.email, mobile: ANANYA.mobile, number: 'CN-0007' }, { answerBy: '29 November 2026', words: 'The parcel arrived open.\nOne button was missing.' })],
  ['complaint acknowledged, by SMS', (m) => m.sendComplaintAcknowledged({ email: null, mobile: ANANYA.mobile, number: 'CN-0007' }, { answerBy: '29 November 2026', words: 'The parcel arrived open.' })],
  ['complaint acknowledged, no address', (m) => m.sendComplaintAcknowledged({ email: null, mobile: null, number: 'CN-0007' }, { answerBy: '29 November 2026', words: 'The parcel arrived open.' })],
  ['complaint acknowledged after its answer was due', (m) => m.sendComplaintAcknowledged({ email: ANANYA.email, mobile: ANANYA.mobile, number: 'CN-0007' }, { answerBy: null, words: 'The parcel arrived open.' })],
  ['complaint answered, by email', (m) => m.sendComplaintAnswered({ email: ANANYA.email, mobile: ANANYA.mobile, number: 'CN-0007' }, { answer: 'We have sent you a new shirt.\n\nThe packing has been changed since.' })],
  ['complaint answered, by SMS', (m) => m.sendComplaintAnswered({ email: null, mobile: ANANYA.mobile, number: 'CN-0007' }, { answer: 'We have sent you a new shirt.' }), WHATSAPP_OFF],
  ...(['order', 'return', 'refund', 'sold-out'] as const).map((kind): Case => [`office notice, ${kind}`, (m) => m.sendOfficeNotice({ email: 'orders@stitchford.com', kind, subject: 'New order SF-0418', text: 'Order SF-0418 has been placed.', href: '/admin/orders/SF-0418' })]),
  ['test email', (m) => m.writeTestEmail('owner@stitchford.com')],
]

/** Words that are not messages but share their code: how to return, on the packing slip. */
async function packingSlips(shop: Shop): Promise<string> {
  const out: string[] = []
  for (const [what, changed] of [['exchanges', {}], ['no exchanges', NO_EXCHANGES], ['no WhatsApp', WHATSAPP_OFF]] as const) {
    await withSettings(shop, changed, async () => {
      const settings = await shop.getSettings()
      for (const hasAccount of [true, false]) {
        for (const [items, limited] of LIMITED) out.push(`${what}, ${hasAccount ? 'an account' : 'a guest'}, ${items}\n${shop.messages.returnHelp(settings, { orderNumber: 'SF-0418', hasAccount, returns: { limited, days: 15, fee: 0 } })}`)
      }
    })
  }
  return `${out.join('\n\n')}\n`
}

/** Set with the shop: sendBackInStock always writes in a transaction. */
let writer: Shop['db']

const env = { ...process.env }
const file = (name: string) => `./message-words/${name}.txt`

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env, stdio: 'pipe' })
})
afterAll(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

const GROUPS: Record<string, readonly Case[]> = {
  'signing-in': signingIn,
  'order-confirmed': orderConfirmed,
  'order-changed': orderChanged,
  delivery,
  refunds,
  'returns-booked': returnsBooked,
  'returns-after': returnsAfter,
  others,
}

describe('while every channel is spoken of', () => {
  let shop: Shop
  beforeAll(async () => {
    shop = await shopThatSends('outbox')
    writer = shop.db
  })
  afterEach(async () => void (await shop.db.delete(shop.schema.outbox)))

  it.each(Object.keys(GROUPS))('%s', async (group) => {
    await expect(await textsOf(shop, GROUPS[group]!)).toMatchFileSnapshot(file(group))
  })
  it('the packing slip', async () => {
    await expect(await packingSlips(shop)).toMatchFileSnapshot(file('packing-slip'))
  })
})

describe('while only emails are sent', () => {
  let shop: Shop
  beforeAll(async () => {
    shop = await shopThatSends('resend')
    writer = shop.db
  })
  afterEach(async () => void (await shop.db.delete(shop.schema.outbox)))

  // The delivery code is then given in the email, and nobody is written to on WhatsApp.
  it('orders and their delivery', async () => {
    const depending = [...orderConfirmed, ...delivery].filter(([name]) => /WhatsApp|code|fee/.test(name))
    await expect(await textsOf(shop, depending)).toMatchFileSnapshot(file('emails-only'))
  })
})

describe('the details that do not always apply', () => {
  it('are those that were empty in one of these conditions, kind by kind', async () => {
    const { MESSAGE_KINDS } = await import('@/lib/site/messages')
    expect(new Set(empty.keys())).toEqual(new Set(MESSAGE_KINDS.map((kind) => kind.key)))
    for (const { key, sometimes } of MESSAGE_KINDS) expect([...empty.get(key)!].sort(), key).toEqual([...sometimes].sort())
  })
})
