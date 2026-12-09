import 'server-only'

import { and, asc, desc, eq, inArray, lt, ne, or, sql } from 'drizzle-orm'
import { revalidateTag } from 'next/cache'
import { z } from 'zod'
import { sameLineSet, totalChangedRefusal } from '@/lib/checkout-changes'
import { deliveryOptions, isExpressEligible } from '@/lib/delivery'
import { formatWeekdayDate } from '@/lib/dates'
import { inclusiveBreakdown } from '@/lib/gst'
import { orderNumberFor } from '@/lib/ids'
import { sellerSnapshot } from '@/lib/invoice'
import { formatINR } from '@/lib/money'
import { REPLACED_BY_NEW_ORDER } from '@/lib/order-summary'
import { totals } from '@/lib/pricing'
import { emiMonthsOffered, shopRules, type ShopRules } from '@/lib/shop-rules'
import { sizeLabel } from '@/lib/sizes'
import { stateByCode } from '@/lib/states'
import { unavailableRefusal } from '@/lib/no-longer-available'
import { sellableSides } from '@/lib/sides'
import { inSentence } from '@/ui/ShopTheLook/words'
import { formatMobile, normaliseMobile } from './auth'
import { emptyCart, getCart, type CartView } from './cart'
import { db, type Tx } from './db/client'
import {
  addresses,
  cartLines,
  carts,
  newsletterSubscribers,
  orderLines,
  orders,
  payments,
  products,
  returns,
  shipments,
  users,
  variants,
  type AddressSnapshot,
  type PaymentEvent,
} from './db/schema'
import { isTestPayments } from './env'
import { sendOrderConfirmation } from './messages'
import { lookupPinCode } from './pincode'
import { getViewer, requireViewer } from './session'
import { getSettings } from './site'
import { notifyBackInStock, sidesIn } from './back-in-stock'
import { recordStockMovements, type StockMovement } from './stock-movements'
import { testGateway } from './payments/test-gateway'
import { EMI_BANKS, NETBANKING_BANKS, isUpiId, type NextStep, type PaymentChoice, type PaymentProvider } from './payments/types'

const PAYMENT_WINDOW_MINUTES = 15
/** "UPI is available on orders up to ₹1,00,000.", with the store's limit now. */
const upiLimit = (rules: Pick<ShopRules, 'upiMaxPerTransaction'>) => `UPI is available on orders up to ${formatINR(rules.upiMaxPerTransaction)}.`

/** Raised inside the order transaction when stock ran out or the bag changed; rolls the transaction back. */
class StockShortage extends Error {}

/** Raised inside the order transaction when a piece stopped being on sale between the check and the transaction (a side turned off). */
class BecameUnavailable extends Error {
  constructor(readonly variantIds: number[]) {
    super('A piece is no longer available')
  }
}

/** Another request changed the bag (or placed the order) while this one waited for it. */
const BAG_CHANGED = 'Your bag has changed. Please check it and place your order again.'

/** True when the bag holds exactly these lines (variant and quantity), those no longer available included. */
function sameLines(cart: CartView, rows: readonly { variantId: number; quantity: number }[]): boolean {
  const all = [...cart.lines, ...cart.unavailable]
  if (rows.length !== all.length) return false
  return all.every((l) => rows.some((r) => r.variantId === l.variantId && r.quantity === l.quantity))
}

/**
 * Runs a transaction again when PostgreSQL gives it up for a deadlock or a serialisation failure
 * (two checkouts taking the same pieces in a different order, say), which a second try resolves.
 */
async function retryingTransaction<T>(work: (tx: Tx) => Promise<T>, attempts = 3): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.transaction(work)
    } catch (error) {
      const code = (error as { code?: string; cause?: { code?: string } } | null)?.code ?? (error as { cause?: { code?: string } } | null)?.cause?.code
      if (attempt >= attempts || (code !== '40P01' && code !== '40001')) throw error
    }
  }
}

export function paymentProvider(): PaymentProvider {
  return testGateway
}

/* ───────────────────────── Checkout input ───────────────────────── */

const addressSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter the full name for delivery.').max(80),
  pin: z.string().trim().regex(/^[1-9]\d{5}$/, 'Enter a 6-digit PIN code, for example 400050.'),
  line1: z.string().trim().min(3, 'Enter the flat, house number and building.').max(120),
  line2: z.string().trim().min(3, 'Enter the street, area or locality.').max(120),
  landmark: z.string().trim().max(120).optional().nullable(),
  city: z.string().trim().min(2, 'Enter the city.').max(60),
  stateCode: z.string().refine((c) => !!stateByCode(c), 'Choose a state.'),
})

const paymentSchema = z.discriminatedUnion('method', [
  z.object({
    method: z.literal('upi'),
    flow: z.enum(['collect', 'qr']),
    upiId: z.string().trim().max(320).optional(),
  }),
  z.object({ method: z.literal('card') }),
  z.object({ method: z.literal('netbanking'), bank: z.enum(NETBANKING_BANKS) }),
  z.object({ method: z.literal('emi'), bank: z.enum(EMI_BANKS), months: z.coerce.number().int() }),
  z.object({ method: z.literal('cod') }),
])

export const checkoutSchema = z.object({
  mobile: z.string().refine((m) => !!normaliseMobile(m), 'Enter a 10-digit mobile number, for example 98200 41873.'),
  email: z.string().trim().toLowerCase().max(254, 'Enter an email address, for example name@example.in.').email('Enter an email address, for example name@example.in.'),
  whatsappUpdates: z.boolean(),
  newsletter: z.boolean(),
  address: addressSchema,
  billingSame: z.boolean(),
  billingAddress: addressSchema.optional().nullable(),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, 'Enter a 15-character GSTIN, for example 27ABCDE1234F1Z5.')
    .optional()
    .nullable()
    .or(z.literal('')),
  deliveryMethod: z.enum(['standard', 'express']),
  // The store's own limit (Settings, Policies: the gift note's length) is checked once the order is read.
  giftNote: z.string().trim().max(1000, 'Keep the gift note shorter.').optional().nullable(),
  payment: paymentSchema,
  /**
   * What the page showed: each line (variant and quantity) and the total in paise. When a piece
   * shown has become unavailable since (spec/SIDES.md §13.3), the bag's lines have changed, or the
   * total worked out now differs (a fee, limit or price changed in the office meanwhile), nothing is
   * reserved or charged and the new total is returned instead, so the shopper is charged only what
   * they saw.
   */
  expected: z
    .object({
      lines: z.array(z.object({ variantId: z.number().int().positive(), quantity: z.number().int().positive() })).max(50),
      total: z.number().int().nonnegative(),
    })
    .optional(),
})

export type CheckoutInput = z.infer<typeof checkoutSchema>

export type PlaceOrderResult =
  | { ok: true; orderNumber: string; paymentId: string | null; next: NextStep }
  | {
      ok: false
      message: string
      fieldErrors?: Record<string, string>
      /**
       * Something the page showed is no longer available (§13.3): its names and the new total (null
       * when nothing is left to order). Nothing was reserved or charged.
       */
      unavailable?: { names: string[]; total: number | null }
      /**
       * The bag's lines (`lines: true`) or the total changed since checkout was shown: `total` is the
       * total now. Nothing was reserved or charged.
       */
      changed?: { total: number; lines?: true }
    }

/** The refusal when pieces shown at checkout are no longer available. */
function unavailableResult(names: string[], total: number | null): PlaceOrderResult {
  return { ok: false, message: unavailableRefusal(names, total).text, unavailable: { names, total } }
}

function snapshot(a: z.infer<typeof addressSchema>, mobile: string): AddressSnapshot {
  return {
    fullName: a.fullName,
    mobile,
    pin: a.pin,
    line1: a.line1,
    line2: a.line2,
    landmark: a.landmark || null,
    city: a.city,
    stateCode: a.stateCode,
    stateName: stateByCode(a.stateCode)!.name,
  }
}

async function nextOrderNumber(tx: Tx): Promise<string> {
  const [row] = (await tx.execute(sql`select nextval('order_number_seq')::int as n`)) as unknown as [{ n: number }]
  return orderNumberFor(row.n)
}

/* ───────────────────────── Place an order ───────────────────────── */

export async function placeOrder(raw: unknown, now = new Date()): Promise<PlaceOrderResult> {
  const parsed = checkoutSchema.safeParse(raw)
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {}
    for (const issue of parsed.error.issues) fieldErrors[issue.path.join('.')] ??= issue.message
    return { ok: false, message: 'Some details are missing or need correcting.', fieldErrors }
  }
  const input = parsed.data
  const mobile = normaliseMobile(input.mobile)!
  // The limits and promises the customer was shown at checkout are the store's live settings: the
  // order is checked against the same ones (src/server/site getSettings()).
  const settings = await getSettings()
  const rules = shopRules(settings)
  const noteMax = settings.policies.promises.giftNoteCharacters
  if (input.giftNote && input.giftNote.length > noteMax) {
    return { ok: false, message: 'The gift note is too long.', fieldErrors: { giftNote: `Keep the gift note to ${noteMax} characters.` } }
  }

  const pinInfo = lookupPinCode(input.address.pin)
  if (!pinInfo) {
    return { ok: false, message: 'We could not find that PIN code.', fieldErrors: { 'address.pin': 'We could not find that PIN code. Please check it.' } }
  }
  if (pinInfo.state.code !== input.address.stateCode) {
    return {
      ok: false,
      message: 'The PIN code and state do not match.',
      fieldErrors: { 'address.stateCode': `PIN code ${pinInfo.pin} is in ${pinInfo.state.name}.` },
    }
  }
  if (input.deliveryMethod === 'express' && !isExpressEligible(pinInfo.pin, rules)) {
    return { ok: false, message: 'Express delivery is not available at this PIN code.', fieldErrors: { deliveryMethod: `Express delivery is available in ${settings.delivery.expressCities}.` } }
  }

  const viewer = await requireViewer()
  let cart = await getCart()
  // Only the pieces on sale are ordered (the sellable rule, spec/SIDES.md §2.4): a bag left with
  // none says so; one whose pieces all became unavailable while the page was open says that.
  if (!cart.id || cart.lines.length === 0) {
    if (cart.unavailable.length) return unavailableResult([], null)
    return { ok: false, message: 'Your bag is empty.' }
  }
  // A note kept with the bag under a longer limit is held to the limit now, as a typed one is.
  if (cart.giftWrap && !input.giftNote && cart.giftNote && cart.giftNote.length > noteMax) {
    return { ok: false, message: 'The gift note is too long.', fieldErrors: { giftNote: `Keep the gift note to ${noteMax} characters.` } }
  }
  // A piece that looks sold out may only be held by another shopper's order whose time to pay has
  // run out and that the scheduled job has not released yet: release those first, so the sale is
  // not lost (and the shopper not told it sold out) while the job is late or not yet set up.
  if (cart.lines.some((l) => l.quantity > l.stock) && (await expireStaleOrders()) > 0) cart = await getCart()

  const options = deliveryOptions(pinInfo.pin, pinInfo.state.code, now, rules)
  const chosen = options.find((o) => o.method === input.deliveryMethod) ?? options[0]!
  const productRows = await db
    .select({ id: products.id, gstRule: products.gstRule, hsn: products.hsn, sizeSystem: products.sizeSystem })
    .from(products)
    .where(inArray(products.id, cart.lines.map((l) => l.productId)))
  const productById = new Map(productRows.map((p) => [p.id, p]))
  const pricedInput = cart.lines.map((l) => ({ unitPrice: l.unitPrice, quantity: l.quantity, gstRule: productById.get(l.productId)!.gstRule }))
  const t = totals(pricedInput, rules, { deliveryFee: chosen.fee, placeOfSupplyStateCode: pinInfo.state.code })

  // What the page showed, compared with the bag now (§13.3): a piece shown that has become
  // unavailable since (a side turned off while the shopper was paying) leaves the order, and the
  // shopper is shown the new total before anything is reserved or charged.
  if (input.expected) {
    const sellable = new Set(cart.lines.map((l) => l.variantId))
    const gone = cart.unavailable.filter((l) => input.expected!.lines.some((e) => e.variantId === l.variantId) && !sellable.has(l.variantId))
    if (gone.length) return unavailableResult(gone.map((l) => l.name), t.total)
    // The bag changed in another tab (a size swapped at the same price, a quantity), or a piece is
    // back on sale: the page is drawn again with the bag as it is.
    if (!sameLineSet(input.expected.lines, cart.lines)) return { ok: false, message: BAG_CHANGED, changed: { total: t.total, lines: true } }
    // What the shopper agreed to is what is charged: a fee or price changed in the office while
    // checkout was open is shown before anything is reserved or charged.
    if (input.expected.total !== t.total) return { ok: false, message: totalChangedRefusal(t.total).text, changed: { total: t.total } }
  }

  const choice = input.payment
  if (choice.method === 'upi' && !t.upiAvailable) {
    return { ok: false, message: `${upiLimit(rules)} Please choose another way to pay.`, fieldErrors: { payment: upiLimit(rules) } }
  }
  if (choice.method === 'upi' && choice.flow === 'collect' && !isUpiId(choice.upiId ?? '')) {
    return { ok: false, message: 'Enter your UPI ID.', fieldErrors: { 'payment.upiId': 'Enter a UPI ID, for example name@okicici.' } }
  }
  if (choice.method === 'cod' && !t.codAvailable) {
    const codMax = formatINR(rules.codMaxOrder)
    return { ok: false, message: `Cash on delivery is not available on orders above ${codMax}.`, fieldErrors: { payment: `Not available on orders above ${codMax}.` } }
  }
  if (choice.method === 'emi' && (t.emiFrom === null || !emiMonthsOffered(rules).includes(choice.months))) {
    const emiMin = formatINR(rules.emiMinOrder)
    return {
      ok: false,
      message: t.emiFrom === null ? `EMI is available on orders from ${emiMin}.` : 'Choose an EMI plan.',
      fieldErrors: { payment: t.emiFrom === null ? `Available on orders from ${emiMin}.` : 'Choose an EMI plan.' },
    }
  }

  const shipping = snapshot(input.address, mobile)
  const billing = input.billingSame || !input.billingAddress ? null : snapshot(input.billingAddress, mobile)
  const paymentChoice: PaymentChoice =
    choice.method === 'upi'
      ? choice.flow === 'collect'
        ? { method: 'upi', flow: 'collect', upiId: choice.upiId!.trim() }
        : { method: 'upi', flow: 'qr' }
      : choice

  // Reserve stock and write the order in one transaction. Pieces are taken in variant order, so two
  // checkouts of the same pieces queue behind each other instead of deadlocking.
  const reserveOrder = [...cart.lines].sort((a, b) => a.variantId - b.variantId)
  const result = await retryingTransaction(async (tx) => {
    // One checkout of a bag at a time: a second "Place order" (a double click, another tab) waits
    // here, then finds the bag emptied or changed and stops, instead of placing a second order.
    const [locked] = await tx.select({ id: carts.id }).from(carts).where(eq(carts.id, cart.id!)).for('update')
    const held = locked
      ? await tx.select({ variantId: cartLines.variantId, quantity: cartLines.quantity }).from(cartLines).where(eq(cartLines.cartId, cart.id!))
      : []
    if (!held.length) throw new StockShortage('Your bag is empty.')
    if (!sameLines(cart, held)) throw new StockShortage(BAG_CHANGED)

    // Checking out again replaces an earlier order still waiting for payment (a UPI request left
    // open when the shopper went back to choose another way to pay, say), so the same items are
    // never held, or paid for, twice.
    await releaseUnpaidOrdersOf(viewer, tx)

    // A piece taken out of the shop in the office (archived, or back to draft) after it went in the
    // bag is no longer for sale: the confirmation says it "leaves the shop at once". A piece whose
    // side was turned off in this very moment is not ordered either: nothing is reserved, and the
    // shopper is shown the new summary (spec/SIDES.md §13.3). The sides are read in the transaction,
    // never cached.
    const sides = sellableSides(await sidesIn(tx))
    const offSale = await tx
      .select({ variantId: variants.id, status: products.status })
      .from(variants)
      .innerJoin(products, eq(products.id, variants.productId))
      .where(and(inArray(variants.id, reserveOrder.map((l) => l.variantId)), or(ne(products.status, 'active'), sql`${products.side}::text not in (${sql.join(sides.map((side) => sql`${side}`), sql`, `)})`)))
    const withdrawn = reserveOrder.find((l) => offSale.some((o) => o.variantId === l.variantId && o.status !== 'active'))
    if (withdrawn) throw new StockShortage(`${withdrawn.name} is no longer available. Please remove it from your bag.`)
    if (offSale.length) throw new BecameUnavailable(offSale.map((o) => o.variantId))

    // What each size's stock became, for the stock ledger once the order exists.
    const taken: { variantId: number; quantity: number; stockAfter: number }[] = []
    for (const line of reserveOrder) {
      const [ok] = await tx
        .update(variants)
        .set({ stock: sql`${variants.stock} - ${line.quantity}` })
        .where(and(eq(variants.id, line.variantId), sql`${variants.stock} >= ${line.quantity}`))
        .returning({ id: variants.id, stock: variants.stock })
      if (ok) taken.push({ variantId: line.variantId, quantity: line.quantity, stockAfter: ok.stock })
      if (!ok) {
        const [left] = await tx.select({ stock: variants.stock }).from(variants).where(eq(variants.id, line.variantId))
        const stock = left?.stock ?? 0
        // "Size S (UK 8)" and "One size" read in lower case inside the sentence.
        const size = line.sizeLabel.replace(/^Size /, 'size ').replace(/^One size$/, 'one size')
        throw new StockShortage(
          stock === 0
            ? `${line.name} in ${size} has just sold out. Please remove it from your bag.`
            : `Only ${stock} left of ${inSentence(line.name)} in ${size}. Please change the quantity in your bag.`,
        )
      }
    }
    const number = await nextOrderNumber(tx)
    const isCod = choice.method === 'cod'
    const [order] = await tx
      .insert(orders)
      .values({
        number,
        userId: viewer.userId,
        sessionId: viewer.sessionId,
        email: input.email,
        mobile,
        status: isCod ? 'confirmed' : 'pending_payment',
        paymentStatus: isCod ? 'cash_on_delivery' : 'pending',
        paymentMethod: choice.method,
        deliveryMethod: chosen.method,
        deliveryFee: chosen.fee,
        subtotal: t.subtotal,
        taxTotal: t.tax,
        cgst: t.split!.cgst,
        sgst: t.split!.sgst,
        igst: t.split!.igst,
        total: t.total,
        placeOfSupply: pinInfo.state.code,
        seller: sellerSnapshot(settings.contact),
        returnDays: settings.policies.returnDays,
        shippingAddress: shipping,
        billingAddress: billing,
        gstin: input.gstin || null,
        giftWrap: cart.giftWrap,
        giftNote: cart.giftWrap ? (input.giftNote ?? cart.giftNote ?? null) : null,
        whatsappUpdates: input.whatsappUpdates,
        estimatedDelivery: chosen.arrives.toISOString().slice(0, 10),
        paymentDueBy: isCod ? null : new Date(now.getTime() + PAYMENT_WINDOW_MINUTES * 60_000),
        placedAt: isCod ? now : null,
      })
      .returning()
    if (!order) throw new Error('Order insert failed')
    await tx.insert(orderLines).values(
      cart.lines.map((l) => {
        const p = productById.get(l.productId)!
        const b = inclusiveBreakdown(p.gstRule, l.unitPrice, l.quantity)
        return {
          orderId: order.id,
          variantId: l.variantId,
          productId: l.productId,
          productSlug: l.productSlug,
          name: l.name,
          fabricLine: l.fabricLine,
          colourName: l.colourName,
          size: l.size,
          sizeLabel: sizeLabel(p.sizeSystem, l.size),
          imageSrc: l.image.src,
          imageAlt: l.image.alt,
          unitPrice: l.unitPrice,
          quantity: l.quantity,
          gstRate: b.ratePercent,
          taxable: b.taxable,
          tax: b.tax,
          hsn: p.hsn,
        }
      }),
    )
    await recordStockMovements(
      tx,
      taken.map((t) => ({ variantId: t.variantId, delta: -t.quantity, reason: 'order', stockAfter: t.stockAfter, orderId: order.id })),
    )
    const [payment] = await tx
      .insert(payments)
      .values({
        orderId: order.id,
        provider: paymentProvider().id,
        method: choice.method,
        amount: t.total,
        status: 'created',
        upiId: paymentChoice.method === 'upi' && paymentChoice.flow === 'collect' ? paymentChoice.upiId : null,
        emiMonths: choice.method === 'emi' ? choice.months : null,
        emiBank: choice.method === 'emi' ? choice.bank : null,
        events: [{ at: now.toISOString(), type: 'created' }],
      })
      .returning()

    // Keep the customer's details for next time. An email address or mobile number that belongs
    // to another account (a family member's, say) is used for this order but not kept.
    if (viewer.userId) {
      const [user] = await tx.select().from(users).where(eq(users.id, viewer.userId))
      if (user) {
        const [emailTaken] = user.email
          ? []
          : await tx.select({ id: users.id }).from(users).where(and(eq(users.email, input.email), ne(users.id, user.id))).limit(1)
        const [mobileTaken] = user.mobile
          ? []
          : await tx.select({ id: users.id }).from(users).where(and(eq(users.mobile, mobile), ne(users.id, user.id))).limit(1)
        await tx
          .update(users)
          .set({
            name: user.name ?? input.address.fullName,
            email: user.email ?? (emailTaken ? null : input.email),
            mobile: user.mobile ?? (mobileTaken ? null : mobile),
            marketingWhatsappConsentAt: input.whatsappUpdates ? (user.marketingWhatsappConsentAt ?? now) : user.marketingWhatsappConsentAt,
          })
          .where(eq(users.id, user.id))
        const existing = await tx.select().from(addresses).where(eq(addresses.userId, user.id))
        const same = existing.some((a) => a.pin === shipping.pin && a.line1 === shipping.line1)
        if (!same) {
          await tx.insert(addresses).values({ userId: user.id, ...input.address, landmark: input.address.landmark || null, mobile, isDefault: existing.length === 0 })
        }
      }
    }
    if (input.newsletter) {
      await tx.insert(newsletterSubscribers).values({ email: input.email, source: 'checkout' }).onConflictDoNothing()
    }
    // Cash on delivery is confirmed at once, so its bag loses the lines ordered with the order.
    if (isCod) await emptyCart(cart.id!, tx, cart.lines.map((l) => l.variantId))
    return { ok: true as const, order, payment: payment! }
  }).catch((error: unknown) => {
    if (error instanceof StockShortage) return { ok: false as const, message: error.message }
    if (error instanceof BecameUnavailable) return { ok: false as const, message: '', becameUnavailable: error.variantIds as number[] | undefined }
    throw error
  })
  if (!result.ok) {
    if ('becameUnavailable' in result && result.becameUnavailable) {
      // The rare race between the check above and the transaction: the bag as it is now.
      const gone = result.becameUnavailable
      const now = await getCart()
      const names = cart.lines.filter((l) => gone.includes(l.variantId)).map((l) => l.name)
      if (!now.lines.length) return unavailableResult([], null)
      const rows = await db.select({ id: products.id, gstRule: products.gstRule }).from(products).where(inArray(products.id, now.lines.map((l) => l.productId)))
      const rule = new Map(rows.map((r) => [r.id, r.gstRule]))
      const repriced = totals(
        now.lines.flatMap((l) => {
          const gstRule = rule.get(l.productId)
          return gstRule ? [{ unitPrice: l.unitPrice, quantity: l.quantity, gstRule }] : []
        }),
        rules,
        { deliveryFee: chosen.fee, placeOfSupplyStateCode: pinInfo.state.code },
      )
      return unavailableResult(names, repriced.total)
    }
    return result
  }

  revalidateTag('stock', 'max')

  if (choice.method === 'cod') {
    await sendOrderConfirmation({
      email: input.email,
      mobile,
      whatsapp: input.whatsappUpdates,
      name: input.address.fullName,
      orderNumber: result.order.number,
      total: t.total,
      arrives: formatWeekdayDate(chosen.arrives),
      cashOnDelivery: true,
    })
    return { ok: true, orderNumber: result.order.number, paymentId: result.payment.id, next: { kind: 'complete' } }
  }

  const started = await paymentProvider().start({
    paymentId: result.payment.id,
    orderNumber: result.order.number,
    amount: t.total,
    choice: paymentChoice,
    customer: { name: input.address.fullName, email: input.email, mobile },
    payee: { upiId: settings.contact.upiPayee, name: settings.contact.legalName },
  })
  await db
    .update(payments)
    .set({
      providerRef: started.providerRef,
      status: 'pending',
      expiresAt: 'expiresAt' in started.next ? new Date(started.next.expiresAt) : result.order.paymentDueBy,
      events: sql`${payments.events} || ${JSON.stringify([{ at: new Date().toISOString(), type: 'started', detail: started.next.kind }])}::jsonb`,
    })
    .where(eq(payments.id, result.payment.id))
  return { ok: true, orderNumber: result.order.number, paymentId: result.payment.id, next: started.next }
}

/* ───────────────────────── Payment outcomes ───────────────────────── */

/** Payment event marking money taken for an order that no longer exists; it must be refunded. */
export const REFUND_DUE = 'refund_due'

export type PaymentOutcome = { kind: 'captured'; detail?: string; cardLast4?: string } | { kind: 'failed'; reason: string } | { kind: 'cancelled' }

/** Applies a provider's verdict. Idempotent: a payment already final is left alone. */
export async function applyPaymentOutcome(paymentId: string, outcome: PaymentOutcome): Promise<void> {
  const confirmed = await retryingTransaction(async (tx) => {
    // The order is locked before its payment, as everywhere else (expiry, checking out again), so
    // an outcome arriving while the order is released waits instead of deadlocking.
    const [ref] = await tx.select({ orderId: payments.orderId }).from(payments).where(eq(payments.id, paymentId))
    if (!ref) return null
    const [order] = await tx.select().from(orders).where(eq(orders.id, ref.orderId)).for('update')
    const [payment] = await tx.select().from(payments).where(eq(payments.id, paymentId)).for('update')
    if (!payment) return null
    const unwanted =
      payment.status === 'cancelled' || payment.status === 'expired'
        ? 'Payment received after the order was cancelled'
        : !order || order.status !== 'pending_payment'
          ? 'Payment received for an order already paid or cancelled'
          : null
    if (outcome.kind === 'captured' && unwanted && payment.status !== 'captured') {
      // The money arrived after the order was released (its time ran out, or the shopper checked
      // out again), or after another attempt paid for it. Nothing is confirmed and the stock stays
      // as it is; the payment keeps its status so the shopper's pages stay consistent, and is
      // marked for a refund.
      const at = new Date().toISOString()
      const late: PaymentEvent[] = [
        { at, type: 'captured', detail: outcome.detail },
        { at, type: REFUND_DUE, detail: unwanted },
      ]
      await tx
        .update(payments)
        .set({ events: sql`${payments.events} || ${JSON.stringify(late)}::jsonb` })
        .where(eq(payments.id, payment.id))
      console.error(`[payments] ${payment.id}: ${unwanted.toLowerCase()}; refund due`)
      return null
    }
    // A bank may report a payment taken after first declining it; while the order waits, it counts.
    const open = ['created', 'pending'].includes(payment.status) || (outcome.kind === 'captured' && payment.status === 'failed')
    if (!open) return null
    if (!order || order.status !== 'pending_payment') return null
    const event: PaymentEvent = {
      at: new Date().toISOString(),
      type: outcome.kind,
      detail: outcome.kind === 'failed' ? outcome.reason : outcome.kind === 'captured' ? outcome.detail : undefined,
    }
    const events = sql`${payments.events} || ${JSON.stringify([event])}::jsonb`
    if (outcome.kind === 'captured') {
      await tx.update(payments).set({ status: 'captured', cardLast4: outcome.cardLast4 ?? payment.cardLast4, events }).where(eq(payments.id, payment.id))
      await tx
        .update(orders)
        .set({ status: 'confirmed', paymentStatus: 'paid', paymentMethod: payment.method, placedAt: new Date(), paymentDueBy: null })
        .where(eq(orders.id, order.id))
      return order
    }
    await tx
      .update(payments)
      .set({ status: outcome.kind === 'failed' ? 'failed' : 'cancelled', failureReason: outcome.kind === 'failed' ? outcome.reason : 'Cancelled', events })
      .where(eq(payments.id, payment.id))
    await tx.update(orders).set({ paymentStatus: 'failed' }).where(eq(orders.id, order.id))
    return null
  })
  if (!confirmed) return

  // Empty the bag that placed the order and confirm by email and SMS or WhatsApp.
  const cartRow = confirmed.userId
    ? await db.select().from(carts).where(eq(carts.userId, confirmed.userId)).limit(1)
    : confirmed.sessionId
      ? await db.select().from(carts).where(eq(carts.sessionId, confirmed.sessionId)).limit(1)
      : []
  if (cartRow[0]) {
    // Only the lines ordered leave the bag; a line no longer available stays until it is removed (§13.4).
    const ordered = await db.select({ variantId: orderLines.variantId }).from(orderLines).where(eq(orderLines.orderId, confirmed.id))
    await emptyCart(cartRow[0].id, db, ordered.flatMap((l) => (l.variantId ? [l.variantId] : [])))
  }
  await sendOrderConfirmation({
    email: confirmed.email,
    mobile: confirmed.mobile,
    whatsapp: confirmed.whatsappUpdates,
    name: confirmed.shippingAddress.fullName,
    orderNumber: confirmed.number,
    total: confirmed.total,
    arrives: formatWeekdayDate(new Date(`${confirmed.estimatedDelivery}T12:00:00+05:30`)),
  })
}

/** Starts a fresh payment attempt for an order whose last attempt failed. */
export async function retryPayment(orderNumber: string, raw: unknown): Promise<PlaceOrderResult> {
  const parsed = paymentSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, message: 'Choose how you would like to pay.' }
  const order = await getOrderForViewer(orderNumber)
  if (!order || order.status !== 'pending_payment') return { ok: false, message: 'This order can no longer be paid for. Please check your bag.' }
  if (order.paymentDueBy && order.paymentDueBy < new Date()) {
    await expireStaleOrders()
    return { ok: false, message: 'The time to pay for this order has run out, so we have released the items. Please check out again.' }
  }
  const choice = parsed.data
  if (choice.method === 'cod') return { ok: false, message: 'Cash on delivery cannot be chosen after the order is placed.' }
  const settings = await getSettings()
  const rules = shopRules(settings)
  if (choice.method === 'upi' && order.total > rules.upiMaxPerTransaction) return { ok: false, message: upiLimit(rules) }
  if (choice.method === 'emi' && (order.total < rules.emiMinOrder || !emiMonthsOffered(rules).includes(choice.months))) {
    return { ok: false, message: order.total < rules.emiMinOrder ? `EMI is available on orders from ${formatINR(rules.emiMinOrder)}.` : 'Choose an EMI plan.' }
  }
  if (choice.method === 'upi' && choice.flow === 'collect' && !isUpiId(choice.upiId ?? '')) return { ok: false, message: 'Enter a UPI ID, for example name@okicici.', fieldErrors: { 'payment.upiId': 'Enter a UPI ID, for example name@okicici.' } }
  const paymentChoice: PaymentChoice =
    choice.method === 'upi' ? (choice.flow === 'collect' ? { method: 'upi', flow: 'collect', upiId: choice.upiId!.trim() } : { method: 'upi', flow: 'qr' }) : choice
  const payment = await retryingTransaction(async (tx) => {
    const [current] = await tx.select({ status: orders.status }).from(orders).where(eq(orders.id, order.id)).for('update')
    if (current?.status !== 'pending_payment') return null
    // Only one attempt is open at a time: an earlier one (a UPI request still waiting in the app,
    // say) is withdrawn, so approving it later cannot pay for the order twice (see applyPaymentOutcome).
    await tx
      .update(payments)
      .set({ status: 'cancelled', failureReason: ANOTHER_WAY_TO_PAY })
      .where(and(eq(payments.orderId, order.id), inArray(payments.status, ['created', 'pending'])))
    const [created] = await tx
      .insert(payments)
      .values({
        orderId: order.id,
        provider: paymentProvider().id,
        method: choice.method,
        amount: order.total,
        upiId: paymentChoice.method === 'upi' && paymentChoice.flow === 'collect' ? paymentChoice.upiId : null,
        emiMonths: choice.method === 'emi' ? choice.months : null,
        emiBank: choice.method === 'emi' ? choice.bank : null,
        events: [{ at: new Date().toISOString(), type: 'created' }],
      })
      .returning()
    await tx.update(orders).set({ paymentStatus: 'pending', paymentMethod: choice.method }).where(eq(orders.id, order.id))
    return created ?? null
  })
  if (!payment) return { ok: false, message: 'This order can no longer be paid for. Please check your bag.' }
  const started = await paymentProvider().start({
    paymentId: payment.id,
    orderNumber: order.number,
    amount: order.total,
    choice: paymentChoice,
    customer: { name: order.shippingAddress.fullName, email: order.email, mobile: order.mobile },
    payee: { upiId: settings.contact.upiPayee, name: settings.contact.legalName },
  })
  // Still 'created' unless something closed it meanwhile (the order expired, or yet another attempt).
  await db
    .update(payments)
    .set({ providerRef: started.providerRef, status: 'pending', expiresAt: 'expiresAt' in started.next ? new Date(started.next.expiresAt) : order.paymentDueBy })
    .where(and(eq(payments.id, payment.id), eq(payments.status, 'created')))
  return { ok: true, orderNumber: order.number, paymentId: payment.id, next: started.next }
}

/** The reason stored on a payment attempt withdrawn because the shopper chose another way to pay. */
export const ANOTHER_WAY_TO_PAY = 'You chose another way to pay'

/**
 * Cancels one order still waiting for payment, puts its stock back and closes its open payment
 * attempts, inside the caller's transaction. Returns the sizes it put pieces back into, or null when
 * it released nothing (the order may have been paid or released meanwhile).
 */
async function releaseWithin(tx: Tx, id: string, paymentStatus: 'expired' | 'cancelled'): Promise<number[] | null> {
  const [order] = await tx.select().from(orders).where(eq(orders.id, id)).for('update')
  if (!order || order.status !== 'pending_payment') return null
  const lines = await tx.select().from(orderLines).where(eq(orderLines.orderId, id)).orderBy(asc(orderLines.variantId))
  const restocked: StockMovement[] = []
  for (const l of lines) {
    if (!l.variantId) continue
    const [v] = await tx
      .update(variants)
      .set({ stock: sql`${variants.stock} + ${l.quantity}` })
      .where(eq(variants.id, l.variantId))
      .returning({ stock: variants.stock })
    if (v) {
      restocked.push({
        variantId: l.variantId,
        delta: l.quantity,
        reason: paymentStatus === 'expired' ? 'order_expired' : 'order_cancelled',
        stockAfter: v.stock,
        orderId: id,
      })
    }
  }
  await recordStockMovements(tx, restocked)
  await tx.update(orders).set({ status: 'cancelled', paymentStatus: 'failed', paymentDueBy: null }).where(eq(orders.id, id))
  await tx
    .update(payments)
    .set(paymentStatus === 'cancelled' ? { status: 'cancelled', failureReason: REPLACED_BY_NEW_ORDER } : { status: 'expired' })
    .where(and(eq(payments.orderId, id), inArray(payments.status, ['created', 'pending'])))
  return restocked.map((m) => m.variantId)
}

/** Cancels unpaid orders whose payment window has closed and puts their stock back. Returns how many it cancelled. */
export async function expireStaleOrders(): Promise<number> {
  const stale = await db
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.status, 'pending_payment'), lt(orders.paymentDueBy, sql`now()`)))
  let released = 0
  for (const { id } of stale) {
    // The payment window is checked again under the lock: a payment may have arrived meanwhile.
    const done = await retryingTransaction(async (tx) => {
      const [due] = await tx
        .select({ id: orders.id })
        .from(orders)
        .where(and(eq(orders.id, id), lt(orders.paymentDueBy, sql`now()`)))
      const restocked = due ? await releaseWithin(tx, id, 'expired') : null
      // The pieces are on the shelf again: customers waiting with Notify me hear it, once, with
      // the change (src/server/back-in-stock.ts; only sizes now in stock, of products in the shop).
      if (restocked) await notifyBackInStock(tx, restocked)
      return restocked !== null
    })
    if (done) released++
  }
  if (released) revalidateTag('stock', 'max')
  return released
}

/** Cancels the shopper's orders still waiting for payment (this browser's, or the account's) and puts their stock back. */
async function releaseUnpaidOrdersOf(viewer: { sessionId: string; userId: string | null }, tx: Tx): Promise<number> {
  const owner = viewer.userId
    ? or(eq(orders.userId, viewer.userId), eq(orders.sessionId, viewer.sessionId))
    : eq(orders.sessionId, viewer.sessionId)
  const open = await tx.select({ id: orders.id }).from(orders).where(and(eq(orders.status, 'pending_payment'), owner)).orderBy(asc(orders.id))
  let released = 0
  for (const { id } of open) if ((await releaseWithin(tx, id, 'cancelled')) !== null) released++
  return released
}

/* ───────────────────────── Reading orders ───────────────────────── */

export type OrderView = NonNullable<Awaited<ReturnType<typeof getOrderForViewer>>>

/** The order if the viewer placed it (signed in, or in this browser session). Request-time. */
export async function getOrderForViewer(number: string) {
  const viewer = await getViewer()
  if (!viewer) return null
  const owner = viewer.userId
    ? or(eq(orders.userId, viewer.userId), eq(orders.sessionId, viewer.sessionId))
    : eq(orders.sessionId, viewer.sessionId)
  const [order] = await db.select().from(orders).where(and(eq(orders.number, number), owner)).limit(1)
  if (!order) return null
  const [lines, paymentRows, shipmentRows, returnRows] = await Promise.all([
    db.select().from(orderLines).where(eq(orderLines.orderId, order.id)).orderBy(asc(orderLines.id)),
    db.select().from(payments).where(eq(payments.orderId, order.id)).orderBy(desc(payments.createdAt)),
    db.select().from(shipments).where(eq(shipments.orderId, order.id)),
    db.select().from(returns).where(eq(returns.orderId, order.id)),
  ])
  return { ...order, lines, payments: paymentRows, shipment: shipmentRows[0] ?? null, returns: returnRows }
}

export async function getPaymentForViewer(paymentId: string) {
  if (!/^[0-9a-f-]{36}$/.test(paymentId)) return null
  const [payment] = await db.select().from(payments).where(eq(payments.id, paymentId)).limit(1)
  if (!payment) return null
  const [order] = await db.select({ number: orders.number }).from(orders).where(eq(orders.id, payment.orderId))
  if (!order) return null
  const viewable = await getOrderForViewer(order.number)
  if (!viewable) return null
  return { payment, order: viewable }
}

export async function listOrdersForUser(userId: string) {
  const rows = await db
    .select()
    .from(orders)
    .where(and(eq(orders.userId, userId), sql`${orders.status} <> 'pending_payment'`))
    .orderBy(desc(orders.createdAt))
  if (!rows.length) return []
  const ids = rows.map((o) => o.id)
  const [lines, shipmentRows, returnRows] = await Promise.all([
    db.select().from(orderLines).where(inArray(orderLines.orderId, ids)).orderBy(asc(orderLines.id)),
    db.select().from(shipments).where(inArray(shipments.orderId, ids)),
    db.select().from(returns).where(inArray(returns.orderId, ids)),
  ])
  return rows.map((o) => ({
    ...o,
    lines: lines.filter((l) => l.orderId === o.id),
    shipment: shipmentRows.find((s) => s.orderId === o.id) ?? null,
    returns: returnRows.filter((r) => r.orderId === o.id),
  }))
}

export { formatMobile, isTestPayments }
