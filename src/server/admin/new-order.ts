import 'server-only'

import { and, desc, eq, isNotNull, isNull } from 'drizzle-orm'
import { z } from 'zod'
import type { AdminFailure, AdminResult } from '@/lib/admin-result'
import { invalid, refused } from '@/lib/admin-result'
import { istDateValue, lineTitle, orderStands } from '@/lib/admin-orders'
import { addDays, formatWeekdayDate } from '@/lib/dates'
import { deliveryOptions, dispatchDate, isRemote } from '@/lib/delivery'
import { FORM_KEY } from '@/lib/form-key'
import { customersAddress } from '@/lib/given-name'
import { clothingRatesOn } from '@/lib/gst'
import { EXAMPLE_ORDER_NUMBER } from '@/lib/ids'
import { orderReturnDays, sellerSnapshot } from '@/lib/invoice'
import { formatINR } from '@/lib/money'
import { newOrderFigures, type NewOrderLine } from '@/lib/new-order'
import { isReplacement, needsReference, OFFICE_PAYMENTS, type OfficePayment } from '@/lib/office-orders'
import { arrivalLabel, paidBy } from '@/lib/order-summary'
import { priceLine } from '@/lib/pricing'
import { parseRupees } from '@/lib/refunds'
import { promisedReturns } from '@/lib/return-terms'
import { shopRules } from '@/lib/shop-rules'
import { stateByCode } from '@/lib/states'
import { isReached } from '@/lib/updates'
import { istDay } from '@/lib/working-days'
import { formatMobile, normaliseMobile } from '../auth'
import { codBlocked } from '../cod-blocks'
import { customerReach } from '../customer-reach'
import { db, type Tx } from '../db/client'
import { addresses, orderLines, orders, payments, users, type AddressSnapshot } from '../db/schema'
import { getOffers } from '../discounts'
import { issueInvoice } from '../invoices'
import { returnsOf, sendOrderConfirmation, sendStallReceipt } from '../messages'
import { firstAnswer, transactOnce } from '../once'
import { addressSchema, calledIn, EMAIL_PROBLEM, MOBILE_PROBLEM, nextOrderNumber, paymentProvider, snapshot, typedLine } from '../orders'
import { piecesKept } from '../returns'
import { settleSales } from '../sale-dates'
import { sendsOnWhatsapp } from '../senders/updates'
import { getSettings } from '../site'
import { moveStock } from '../stock-movements'
import { recordAction } from './audit'
import { checkDestination } from './order-address'
import { recordOfficePayment } from './order-changes'
import { officeItems, type OfficeItem } from './order-items'
import { denied, fieldProblem, lockOrder, orderNumber, recipientOf, toldAfter } from './order-step'
import { invoiceFor } from './orders'
import type { Actor } from './refunds'
import { newSizesGiven } from './returns'
import { Refusal } from './tx'

/*
 * New order: an order staff take by telephone, on WhatsApp or at a stall, and a replacement sent free
 * of charge. It is an order like any other from then on. The items, prices, offers, GST, fees and
 * stock follow checkout (src/server/orders.ts placeOrder); staff may go past the shop's limits on cash
 * on delivery and quantities, take an amount off with a reason and waive the fees, never past stock.
 */

/* ───────────────────────── Finding the customer ───────────────────────── */

export interface FoundCustomer {
  hasAccount: boolean
  orders: number
  name: string
  email: string
  /** The office has stopped cash on delivery for this customer (Customers). */
  noCashOnDelivery: boolean
  address: Pick<AddressSnapshot, 'pin' | 'line1' | 'line2' | 'landmark' | 'city' | 'stateCode'> | null
}

/**
 * The account a customer signs in to with one of these: the mobile number, or the email address once
 * it is confirmed (src/server/auth.ts). An address nobody has confirmed opens no account, so an order
 * is never put in one because of it.
 */
async function accountOf(contact: { mobile: string; email: string }, reader: Tx | typeof db = db) {
  const [byMobile] = await reader.select().from(users).where(eq(users.mobile, contact.mobile)).limit(1)
  if (byMobile || !contact.email) return byMobile ?? null
  const [byEmail] = await reader
    .select()
    .from(users)
    .where(and(eq(users.email, contact.email), isNotNull(users.emailVerifiedAt)))
    .limit(1)
  return byEmail ?? null
}

/**
 * The account with a mobile number and its address, or the details of the last order placed with it; null for a
 * new customer. An account found only by that order's email address may be somebody else's (a relative's): the
 * order goes to it, and the name and address stay those given with the number. An order whose customer had their
 * personal data erased is nobody's.
 */
export async function findCustomer(actor: Actor, raw: unknown): Promise<{ ok: true; customer: FoundCustomer | null } | { ok: false; message: string }> {
  const no = denied(actor, 'orders.edit')
  if (no) return no
  const mobile = typeof raw === 'string' ? normaliseMobile(raw) : null
  if (!mobile) return { ok: false, message: MOBILE_PROBLEM }
  const placed = (
    await db
      .select({ shippingAddress: orders.shippingAddress, billingAddress: orders.billingAddress, gstin: orders.gstin, email: orders.email })
      .from(orders)
      .where(and(eq(orders.mobile, mobile), isNotNull(orders.placedAt), isNull(orders.customerErasedAt)))
      .orderBy(desc(orders.placedAt))
  ).map((order) => ({ email: order.email, address: customersAddress(order) }))
  const email = placed.find((o) => o.email)?.email ?? ''
  const user = await accountOf({ mobile, email })
  const theirs = user?.mobile === mobile ? user : null
  const [saved] = theirs ? await db.select().from(addresses).where(eq(addresses.userId, theirs.id)).orderBy(desc(addresses.isDefault), desc(addresses.id)).limit(1) : []
  const last = placed.find((o) => o.address.line1)
  if (!user && !placed.length) return { ok: true, customer: null }
  const address = saved ?? last?.address ?? null
  return {
    ok: true,
    customer: {
      hasAccount: Boolean(user),
      orders: placed.length,
      name: theirs?.name ?? placed[0]?.address.fullName ?? '',
      email: user?.email ?? email,
      noCashOnDelivery: await codBlocked([mobile, email, user?.mobile, user?.email]),
      address: address && { pin: address.pin, line1: address.line1, line2: address.line2, landmark: address.landmark ?? '', city: address.city, stateCode: address.stateCode },
    },
  }
}

/* ───────────────────────── Taking the order ───────────────────────── */

const paymentValues = ['cod', ...OFFICE_PAYMENTS.map((p) => p.value)] as ['cod', ...OfficePayment[]]

const newOrderSchema = z
  .object({
    /** The form's key: the same order sent twice (a double press, a lost answer) is written once (../once.ts). */
    id: z.uuid('Please reload the page.'),
    source: z.enum(['phone', 'whatsapp', 'stall', 'replacement'], { message: 'Choose how the order was received.' }),
    replaces: orderNumber.nullable().default(null),
    handedOver: z.boolean().default(false),
    lines: z
      .array(z.object({ variantId: z.number().int().positive(), quantity: z.number().int().min(1).max(999) }))
      .min(1, 'Add at least one item.')
      .max(50, 'Add up to 50 different items.'),
    mobile: z.string().refine((m) => !!normaliseMobile(m), MOBILE_PROBLEM),
    email: z.string().trim().toLowerCase().max(254, EMAIL_PROBLEM).email(EMAIL_PROBLEM).or(z.literal('')),
    fullName: typedLine('name', 80, 2, 'Enter the full name.'),
    deliveryMethod: z.enum(['standard', 'express']).default('standard'),
    waiveFees: z.boolean().default(false),
    /** In rupees, as typed; blank for none. */
    amountOff: z.string().trim().default(''),
    discountReason: z.string().trim().max(300, 'Use 300 characters or fewer.').default(''),
    payment: z.enum(paymentValues, { message: 'Choose how the order is paid.' }),
    reference: z
      .string()
      .trim()
      .max(64, 'Enter a reference of up to 64 characters.')
      .regex(/^[\w./-]*$/, 'Enter the reference as issued, using letters, digits, hyphens and slashes.')
      .default(''),
    whatsappUpdates: z.boolean().default(false),
    /** The total the form showed, and the delivery date (blank without one): another total, or a later date, is shown before the order is written. */
    expectedTotal: z.number().int(),
    expectedArrives: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .or(z.literal(''))
      .optional(),
  })
  .superRefine((v, ctx) => {
    if (v.source === 'replacement' && !v.replaces) ctx.addIssue({ code: 'custom', path: ['replaces'], message: `Enter the number of the original order, for example ${EXAMPLE_ORDER_NUMBER}.` })
    if (new Set(v.lines.map((l) => l.variantId)).size !== v.lines.length) ctx.addIssue({ code: 'custom', path: ['lines'], message: 'An item is listed twice. Please change its quantity instead.' })
    if (v.source === 'replacement') return
    if (v.amountOff && (parseRupees(v.amountOff) ?? 0) <= 0) ctx.addIssue({ code: 'custom', path: ['amountOff'], message: 'Enter the discount in rupees, for example 200.' })
    if (v.amountOff && v.discountReason.length < 3) ctx.addIssue({ code: 'custom', path: ['discountReason'], message: 'Enter the reason for the discount.' })
    if (v.payment !== 'cod' && needsReference(v.payment) && !v.reference) ctx.addIssue({ code: 'custom', path: ['reference'], message: 'Enter the payment reference (UTR) from your bank or UPI app.' })
  })

/**
 * What the form is told: the order's number, or the items as they are now when a price or the stock changed. A
 * refusal with a number: the order was placed the first time the form was sent, and the form has changed since.
 */
export type NewOrderResult = AdminResult<{ number?: string }> & { items?: OfficeItem[]; number?: string }

const toLine = (item: OfficeItem, quantity: number): NewOrderLine => ({ variantId: item.variantId, unitPrice: item.price, quantity, gstRule: item.gstRule, productId: item.productId, categoryId: item.categoryId, onSale: item.onSale })

/** Take an order in the office, or send a replacement for one. Needs orders.edit (owners and managers). */
export async function createOrder(actor: Actor, raw: unknown, now = new Date()): Promise<NewOrderResult> {
  const no = denied(actor, 'orders.edit')
  if (no) return no
  const parsed = newOrderSchema.safeParse(raw)
  // What the address lacks is said with the rest, unless the items are handed over at the stall.
  const form = (raw ?? {}) as { source?: unknown; handedOver?: unknown; address?: unknown; fullName?: unknown }
  const handedOver = form.source === 'stall' && form.handedOver === true
  const address = addressSchema.safeParse({ ...(typeof form.address === 'object' ? form.address : null), fullName: form.fullName })
  if (!parsed.success || (!handedOver && !address.success)) {
    const missing = { ...(!parsed.success && invalid(parsed.error).fieldErrors), ...(!handedOver && !address.success && invalid(address.error).fieldErrors) }
    return { ...refused('Please check the details.'), fieldErrors: missing }
  }
  const input = parsed.data
  // What the person entered; the total and the delivery date follow from it, the prices of the day and the time.
  const sent = { [FORM_KEY]: input.id }
  const entered = { ...input, expectedTotal: null, expectedArrives: null, address: handedOver ? null : address.data }
  const before = await firstAnswer<{ number?: string }>(sent, entered)
  if (before?.same) return before.answer
  if (before?.answer.ok) return { ...refused(`Order ${before.answer.number} had already been placed, without the changes made since. Open the order to make them there, or ${input.source === 'replacement' ? 'send' : 'place'} this as another ${input.source === 'replacement' ? 'replacement' : 'order'}.`), number: before.answer.number }
  const free = isReplacement(input)
  const cod = !free && input.payment === 'cod'
  const mobile = normaliseMobile(input.mobile)!
  const settings = await getSettings()
  const rules = shopRules(settings)
  const seller = sellerSnapshot(settings.contact)
  const account = await accountOf({ mobile, email: input.email })
  if (cod && handedOver) return fieldProblem('payment', 'Choose how the customer paid at the stall.')
  if (cod && !rules.payMethods.includes('cod')) return fieldProblem('payment', 'Cash on delivery is not offered (Settings, Policies).')
  if (cod && (await codBlocked([mobile, input.email, account?.mobile, account?.email]))) return fieldProblem('payment', 'Cash on delivery has been stopped for this customer (Customers). Choose another payment method.')

  // Where it goes, by checkout's rules; at a stall it is handed over in the shop's own state.
  let shipping: AddressSnapshot
  let remote = false
  let arrives = istDateValue(now)
  let dispatchBy: string | null = null
  if (handedOver || !address.success) {
    shipping = { fullName: input.fullName, mobile, pin: '', line1: '', line2: '', landmark: null, city: '', stateCode: seller.stateCode, stateName: stateByCode(seller.stateCode)?.name ?? '' }
  } else {
    const checked = await checkDestination({ pin: address.data.pin, stateCode: address.data.stateCode, express: input.deliveryMethod === 'express', cashOnDelivery: cod }, settings)
    if (!checked.ok) return checked
    shipping = snapshot(address.data, mobile)
    remote = isRemote(address.data.pin, rules)
    arrives = istDay(deliveryOptions(address.data.pin, address.data.stateCode, now, rules).find((o) => o.method === input.deliveryMethod)!.arrives)
    dispatchBy = istDay(dispatchDate(now, rules, input.deliveryMethod))
  }
  // A sale set to start or end by now does so before its prices are read.
  await settleSales(now)
  const offers = await getOffers()
  // The GST rates on clothing the day the order is placed, kept with its lines (Settings, Contact and legal).
  const clothing = clothingRatesOn(rules.clothingGst, now)

  return transactOnce(sent, entered, async (tx): Promise<NewOrderResult> => {
    const first = input.replaces && free ? await lockOrder(tx, input.replaces) : null
    if (free) {
      if (!first) return fieldProblem('replaces', 'This order could not be found. Check its number.')
      if (first.status === 'pending_payment' || first.status === 'cancelled') return fieldProblem('replaces', `Order ${first.number} ${orderStands(first.status)}, so a replacement cannot be sent for it.`)
    }
    // A replacement may repeat what was bought, or given in exchange for it, on sale now or not.
    const bought = new Set<number | null>()
    if (first) {
      for (const { id } of await tx.select({ id: orderLines.variantId }).from(orderLines).where(eq(orderLines.orderId, first.id))) bought.add(id)
      for (const { variantId } of await newSizesGiven(first.id, tx)) bought.add(variantId)
    }
    // Of a present, the customer's own name and address stay with what replaces it: they are called by them.
    const own = first ? customersAddress(first) : shipping
    const theirs = customersAddress({ shippingAddress: shipping, billingAddress: own, gstin: null })
    const items = await officeItems(input.lines.map((l) => l.variantId), tx)
    const chosen = input.lines.flatMap((l) => {
      const item = items.get(l.variantId)
      return item && (item.sellable || bought.has(item.variantId)) ? [{ item, quantity: l.quantity }] : []
    })
    if (chosen.length !== input.lines.length) return { ...fieldProblem('lines', 'An item is no longer in the shop. Remove it, then place the order again.'), items: chosen.map((c) => c.item) }

    // An amount off is never more than the goods: the order never comes to less than ₹0.
    const amountOff = input.amountOff && !free ? parseRupees(input.amountOff) : null
    const goods = chosen.reduce((t, c) => t + c.item.price * c.quantity, 0)
    if (amountOff !== null && amountOff > goods) return fieldProblem('amountOff', `The items come to ${formatINR(goods)}. Enter that amount or less.`)

    const figures = newOrderFigures(
      chosen.map((c) => toLine(c.item, c.quantity)),
      { source: input.source, delivery: input.deliveryMethod, handedOver, waiveFees: input.waiveFees, payment: input.payment, amountOff },
      { rules, offers, remote, stateCode: shipping.stateCode, now },
    )
    const t = figures.totals
    // The date was read out to the customer: the cut-off or midnight may have passed since, or the calendar been changed.
    const moved = [
      ...(t.total !== input.expectedTotal ? [`A price or offer has changed. The total is now ${formatINR(t.total)}.`] : []),
      ...(!handedOver && input.expectedArrives && arrives > input.expectedArrives ? [`The order will now arrive on ${arrivalLabel(arrives)}.`] : []),
    ]
    if (moved.length) return { ...refused(`${moved.join(' ')} Check the order, then place it again.`), items: chosen.map((c) => c.item) }

    const number = await nextOrderNumber(tx)
    const [order] = await tx
      .insert(orders)
      .values({
        id: input.id,
        number,
        // The account they sign in to, so the customer finds the order there.
        userId: account?.id ?? null,
        email: input.email,
        mobile,
        status: handedOver ? 'delivered' : 'confirmed',
        // Nothing is paid for a replacement, nor for an order the discount covers in full: at the door, or before.
        paymentStatus: cod && t.total ? 'cash_on_delivery' : 'paid',
        paymentMethod: free || !t.total ? null : input.payment,
        deliveryMethod: t.delivery,
        deliveryFee: t.deliveryFee,
        codFee: t.codFee,
        feeGstRate: t.feeGstRate,
        deliveryFeeTax: t.deliveryFeeTax,
        codFeeTax: t.codFeeTax,
        subtotal: t.subtotal,
        discount: t.discount,
        discountId: figures.discount?.id ?? null,
        discountLabel: figures.discount?.label ?? null,
        deliveryDiscount: t.deliveryDiscount,
        discountOnlineOnly: figures.discount?.onlineOnly ?? false,
        discountReason: amountOff === null ? null : input.discountReason,
        taxTotal: t.tax,
        cgst: t.split!.cgst,
        sgst: t.split!.sgst,
        igst: t.split!.igst,
        total: t.total,
        placeOfSupply: shipping.stateCode,
        seller,
        ...promisedReturns(settings.policies),
        shippingAddress: shipping,
        billingAddress: theirs === shipping ? null : theirs,
        whatsappUpdates: input.whatsappUpdates && sendsOnWhatsapp(settings),
        estimatedDelivery: arrives,
        dispatchBy,
        source: input.source,
        replacesOrderId: first?.id ?? null,
        placedAt: now,
      })
      .returning()
    if (!order) throw new Error('Order insert failed')
    const lines = await tx
      .insert(orderLines)
      .values(
        chosen.map(({ item, quantity }, index) => {
          const priced = priceLine(figures.lines[index]!, clothing)
          return {
            orderId: order.id,
            variantId: item.variantId,
            productId: item.productId,
            productSlug: item.productSlug,
            name: item.name,
            fabricLine: item.fabricLine,
            colourName: item.colourName,
            size: item.size,
            sizeLabel: item.sizeLabel,
            imageSrc: item.image.src,
            imageAlt: item.image.alt,
            unitPrice: priced.unitPrice,
            quantity,
            discount: priced.discount,
            gstRate: priced.gstRate,
            taxable: priced.taxable,
            tax: priced.tax,
            hsn: item.hsn,
            noReturns: item.noReturns,
            exchangeOnly: item.exchangeOnly,
          }
        }),
      )
      .returning()

    // Sizes are taken in variant order, as checkout takes them.
    for (const { item, quantity } of [...chosen].sort((a, b) => a.item.variantId - b.item.variantId)) {
      const moved = await moveStock(tx, { variantId: item.variantId, delta: -quantity, reason: 'order', orderId: order.id, staffId: actor.id })
      if (!moved.ok) {
        const left = moved.stock ? `Only ${moved.stock} left of ${lineTitle(item).replace(/^The /, 'the ')}.` : `${lineTitle(item)} is out of stock.`
        throw new Refusal({ ...fieldProblem('lines', left), items: chosen.map((c) => (c.item.variantId === item.variantId ? { ...c.item, stock: moved.stock } : c.item)) } as AdminFailure)
      }
    }

    if (cod && t.total) {
      await tx.insert(payments).values({ orderId: order.id, provider: paymentProvider().id, method: 'cod', amount: t.total, status: 'created', events: [{ at: now.toISOString(), type: 'created' }] })
    } else if (!free && t.total && input.payment !== 'cod') {
      await recordOfficePayment(tx, order.id, { paidBy: input.payment, reference: needsReference(input.payment) ? input.reference : input.reference || null, amount: t.total }, now)
    }

    // Sold and handed over at once: its GST invoice is issued now. Any other is issued when it is packed.
    const invoice = handedOver ? await issueInvoice(tx, order.id, now) : null

    await recordAction(tx, actor, 'order.created', 'order', number, {
      source: input.source,
      ...(first ? { replaces: first.number } : {}),
      total: t.total,
      ...(amountOff !== null ? { discount: t.discount, discountReason: input.discountReason } : {}),
      ...(input.waiveFees && !handedOver && !free ? { feesWaived: true } : {}),
      ...(invoice ? { invoice } : {}),
    })
    if (first) await recordAction(tx, actor, 'order.replacement_sent', 'order', first.number, { number })

    const returns = returnsOf(order, lines)
    const to = await recipientOf(order, tx)
    const name = await calledIn(order, tx)
    if (handedOver && input.payment !== 'cod') {
      const [invoiced] = await tx.select().from(orders).where(eq(orders.id, order.id))
      await sendStallReceipt(
        {
          ...to,
          name,
          total: t.total,
          // A discount that covers everything leaves nothing to pay, whatever way staff had chosen.
          paid: t.total ? paidBy(input.payment) : '',
          returnUntil: formatWeekdayDate(addDays(now, orderReturnDays(order))),
          returns,
          invoice: invoiceFor(invoiced!, lines),
        },
        tx,
      )
    } else {
      await sendOrderConfirmation(
        {
          ...to,
          name,
          items: lines,
          address: shipping,
          express: input.deliveryMethod === 'express',
          total: t.total,
          discount: figures.discount?.amount ? figures.discount : null,
          deliveryFee: t.deliveryFee,
          codFee: t.codFee,
          arrives: arrivalLabel(arrives),
          replaces: first?.number ?? null,
          cashOnDelivery: cod && t.total > 0,
          returns,
        },
        tx,
      )
    }
    // A customer at the stall has the items already: what a message would bring them is their invoice.
    const told = handedOver && !isReached(customerReach(to, settings)) ? 'This order has no email address. Please print the GST invoice for the customer.' : await toldAfter(to)
    return { ok: true, number, message: `Order ${number} placed. ${told}` }
  })
}

/** What New order starts with for a replacement: the first order's customer and address, and the items they have of it now; null when it cannot be replaced. */
export async function replacementStart(number: string): Promise<{
  number: string
  customer: { mobile: string; email: string; fullName: string; address: AddressSnapshot }
  lines: { item: OfficeItem; quantity: number }[]
  /** Items of the order are in a return: those are not among `lines`. */
  inReturn: boolean
} | null> {
  const [order] = await db.select().from(orders).where(eq(orders.number, number)).limit(1)
  if (!order || order.status === 'pending_payment' || order.status === 'cancelled') return null
  const sold = await db.select({ id: orderLines.id, variantId: orderLines.variantId, quantity: orderLines.quantity }).from(orderLines).where(eq(orderLines.orderId, order.id)).orderBy(orderLines.id)
  const [kept, given] = await Promise.all([piecesKept(order.id, sold), newSizesGiven(order.id)])
  const rows = [...sold.map(({ id, variantId }) => ({ variantId, quantity: kept.get(id)! })), ...given].filter((row) => row.quantity > 0)
  const items = await officeItems(rows.flatMap((r) => (r.variantId ? [r.variantId] : [])))
  const lines = new Map<number, { item: OfficeItem; quantity: number }>()
  for (const row of rows) {
    const item = row.variantId ? items.get(row.variantId) : undefined
    if (item) lines.set(item.variantId, { item, quantity: (lines.get(item.variantId)?.quantity ?? 0) + row.quantity })
  }
  return {
    number: order.number,
    customer: { mobile: formatMobile(order.mobile), email: order.email, fullName: order.shippingAddress.fullName, address: order.shippingAddress },
    lines: [...lines.values()],
    inReturn: sold.some(({ id, quantity }) => kept.get(id)! < quantity),
  }
}

