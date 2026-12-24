import 'server-only'

import { and, desc, eq, inArray, notInArray } from 'drizzle-orm'
import { nameAndCity, townAndState } from '@/lib/address'
import { customerDataPage, signInWays, type DataSection } from '@/lib/admin-customers'
import { SECRET_TEMPLATES } from '@/lib/admin-format'
import { CHANNEL_LABELS, templateLabel } from '@/lib/admin-messages'
import { variantTitle } from '@/lib/admin-products'
import { formatFullDate, formatTime } from '@/lib/dates'
import { listed } from '@/lib/pay-methods'
import { formatINR } from '@/lib/money'
import { isReplacement } from '@/lib/office-orders'
import { paymentChoice } from '@/lib/order-summary'
import { maskedAccount } from '@/lib/refunds'
import { formatMobile } from '../auth'
import { complaintsOf, customerPerson, joinedWithOrders, messagesOf } from '../customer-data'
import { db } from '../db/client'
import { cartLines, carts, complaints, newsletterSubscribers, orderLines, orders, outbox, productColours, products, refunds, returnLines, returns, reviews, variants, wishlistItems, type AddressSnapshot } from '../db/schema'
import { getSettings } from '../site'
import { getCustomer, notifyRequestsOf } from './customers'
import { statusChip } from '@/ui/admin/StatusChip'

const day = (at: Date) => formatFullDate(at)
const yes = (since: Date | null | undefined) => (since ? `Yes, since ${day(since)}` : 'No')
const addressText = (a: Omit<AddressSnapshot, 'stateCode'>) =>
  [a.fullName, a.line1, a.line2, a.landmark ? `Landmark: ${a.landmark}` : null, `${townAndState(a)} ${a.pin}`.trim(), `Mobile ${formatMobile(a.mobile)}`].filter(Boolean).join('\n')

/**
 * Everything the shop holds about one customer, as one page to give them (the privacy policy's "Your
 * rights"): their details, orders, returns, reviews, saved items, requests and messages. An account
 * given for a refund is shown in part, as the file goes by email. Internal notes and one-time codes are
 * not in it. Null for an unknown customer.
 *
 * An address they only typed may be somebody else's: what is held for it apart from their account and their
 * orders is left out, and the file says so, unless staff know that it is theirs (`confirmed`).
 */
export async function customerFile(id: string, { confirmed = false, now = new Date() }: { confirmed?: boolean; now?: Date } = {}): Promise<string | null> {
  const customer = await getCustomer(id)
  const person = customer ? await customerPerson(db, customer.userId ? { userId: customer.userId } : { mobile: customer.mobile! }, { confirmed }) : null
  if (!customer || !person) return null
  const { orderIds, contacts, typed, userId } = person
  // An account's newsletter is as its own page says. A guest's address receives what may not be theirs: the file speaks for it only when they joined with an order.
  const theirNewsletter = Boolean(userId) || !customer.email || contacts.includes(customer.email) || (await db.$count(newsletterSubscribers, joinedWithOrders([customer.email], orderIds))) > 0
  const unconfirmed = typed.filter((contact) => contact.includes('@'))
  const [settings, placed, lines, sentBack, sentBackItems, paidBack, written, sent, saved, bag, notify, raised] = await Promise.all([
    getSettings(),
    orderIds.length ? db.select().from(orders).where(inArray(orders.id, orderIds)).orderBy(desc(orders.createdAt)) : [],
    orderIds.length ? db.select().from(orderLines).where(inArray(orderLines.orderId, orderIds)).orderBy(orderLines.id) : [],
    orderIds.length ? db.select().from(returns).where(inArray(returns.orderId, orderIds)).orderBy(desc(returns.createdAt)) : [],
    orderIds.length
      ? db
          .select({ returnId: returnLines.returnId, quantity: returnLines.quantity, reason: returnLines.reason, comment: returnLines.comment, name: orderLines.name, size: orderLines.size, colourName: orderLines.colourName })
          .from(returnLines)
          .innerJoin(orderLines, eq(orderLines.id, returnLines.orderLineId))
          .where(inArray(orderLines.orderId, orderIds))
          .orderBy(returnLines.id)
      : [],
    orderIds.length ? db.select().from(refunds).where(inArray(refunds.orderId, orderIds)).orderBy(desc(refunds.createdAt)) : [],
    userId ? db.select({ review: reviews, product: products.name }).from(reviews).innerJoin(products, eq(products.id, reviews.productId)).where(eq(reviews.userId, userId)) : [],
    db.select().from(outbox).where(and(messagesOf(person), notInArray(outbox.template, [...SECRET_TEMPLATES]))).orderBy(desc(outbox.createdAt)),
    userId
      ? db
          .select({ name: products.name, colour: productColours.name, size: wishlistItems.size, at: wishlistItems.createdAt })
          .from(wishlistItems)
          .innerJoin(products, eq(products.id, wishlistItems.productId))
          .leftJoin(productColours, eq(productColours.id, wishlistItems.colourId))
          .where(eq(wishlistItems.userId, userId))
      : [],
    userId
      ? db
          .select({ name: products.name, colour: productColours.name, size: variants.size, quantity: cartLines.quantity, at: cartLines.addedAt })
          .from(cartLines)
          .innerJoin(carts, eq(carts.id, cartLines.cartId))
          .innerJoin(variants, eq(variants.id, cartLines.variantId))
          .innerJoin(products, eq(products.id, variants.productId))
          .innerJoin(productColours, eq(productColours.id, variants.colourId))
          .where(eq(carts.userId, userId))
      : [],
    // Those left with a number or address they had before too, as they are erased with the account.
    notifyRequestsOf(contacts),
    db.select().from(complaints).where(complaintsOf(person)).orderBy(desc(complaints.receivedAt)),
  ])
  const numberOf = new Map(placed.map((o) => [o.id, o.number]))
  const { newsletter, whatsappUpdates } = customer.consents
  const sections: DataSection[] = [
    {
      title: 'Details',
      facts: [
        ['Name', customer.name ?? 'Not given'],
        ['Mobile', customer.mobile ? formatMobile(customer.mobile) : 'Not given'],
        ['Email address', customer.email ?? 'Not given'],
        ...(customer.formerContacts.length ? ([['Previous contact details', customer.formerContacts.join('\n')]] as const) : []),
        ['Account', customer.kind === 'account' ? `Created ${day(customer.joinedAt)}` : 'None. Orders were placed as a guest.'],
        ...(customer.kind === 'account' ? ([['Signs in with', signInWays(customer)], ['Last signed in', customer.lastSignedInAt ? day(customer.lastSignedInAt) : 'Not recorded']] as const) : []),
        ...(theirNewsletter ? ([['Newsletter', newsletter.subscribed ? yes(newsletter.since) : newsletter.unsubscribedAt ? `Unsubscribed ${day(newsletter.unsubscribedAt)}` : 'No']] as const) : []),
        ['Order updates on WhatsApp', yes(whatsappUpdates?.since)],
        ...(unconfirmed.length
          ? ([['Not included', `Anything else held for ${listed(unconfirmed, 'and')}, as ${unconfirmed.length > 1 ? 'these addresses have' : 'this address has'} not been confirmed as yours. To receive it, please write to us from ${unconfirmed.length > 1 ? 'each of them' : 'it'}.`]] as const)
          : []),
      ],
    },
    { title: 'Saved addresses', head: ['Address'], rows: customer.addresses.map((a) => [addressText(a)]), empty: 'None.' },
    {
      title: 'Orders',
      head: ['Order', 'Placed', 'Items', 'Delivery address', 'Billing address and GSTIN', 'Payment', 'Status'],
      rows: placed.map((o) => [
        `${o.number}${o.invoiceNumber ? `\nInvoice ${o.invoiceNumber}` : ''}`,
        day(o.placedAt ?? o.createdAt),
        lines
          .filter((l) => l.orderId === o.id)
          .map((l) => `${l.quantity} x ${variantTitle(l.name, l.size, l.colourName)}`)
          .join('\n'),
        `${addressText(o.shippingAddress)}\n${o.email}${o.deliveryInstructions ? `\nInstructions: ${o.deliveryInstructions}` : ''}`,
        [o.billingAddress ? addressText(o.billingAddress) : 'Same as delivery', o.gstin].filter(Boolean).join('\n'),
        isReplacement(o) ? 'Free of charge' : `${formatINR(o.total)}${o.paymentMethod ? `, ${paymentChoice(o.paymentMethod)}` : ''}`,
        statusChip('order', o.status).label,
      ]),
      empty: 'None.',
    },
    {
      title: 'Returns',
      head: ['Return', 'Order', 'Requested', 'Items', 'Pickup address', 'Refund account', 'Status'],
      rows: sentBack.map((r) => [
        r.number,
        numberOf.get(r.orderId) ?? '',
        day(r.createdAt),
        sentBackItems
          .filter((l) => l.returnId === r.id)
          .map((l) => `${l.quantity} x ${variantTitle(l.name, l.size, l.colourName)}\n${[l.reason, l.comment].filter(Boolean).join(': ')}`)
          .join('\n'),
        r.sentBy === 'customer' ? 'Sent by you' : r.pickupAddress.fullName ? addressText(r.pickupAddress) : 'No longer kept',
        r.refundAccount ? maskedAccount(r.refundAccount) : 'None',
        statusChip('return', r.status).label,
      ]),
      empty: 'None.',
    },
    {
      title: 'Refunds',
      head: ['Order', 'Amount', 'Paid to', 'Recorded', 'Status'],
      rows: paidBack.map((r) => [numberOf.get(r.orderId) ?? '', formatINR(r.amount), r.payee ? maskedAccount(r.payee) : 'Original payment method', day(r.createdAt), statusChip('refund', r.status).label]),
      empty: 'None.',
    },
    { title: 'Reviews', head: ['Product', 'Rating', 'Review', 'Signed'], rows: written.map(({ review: r, product }) => [product, `${r.rating} of 5`, [r.title, r.body].filter(Boolean).join('\n'), nameAndCity(r.name, r.city)]), empty: 'None.' },
    { title: 'Wishlist', head: ['Product', 'Added'], rows: saved.map((w) => [w.size ? variantTitle(w.name, w.size, w.colour) : [w.name, w.colour].filter(Boolean).join(' in '), day(w.at)]), empty: 'Empty.' },
    { title: 'Bag', head: ['Product', 'Quantity', 'Added'], rows: bag.map((b) => [variantTitle(b.name, b.size, b.colour), String(b.quantity), day(b.at)]), empty: 'Empty.' },
    { title: 'Notify me requests', head: ['Product', 'Requested'], rows: notify.map((n) => [n.item, day(n.createdAt)]), empty: 'None.' },
    { title: 'Complaints', head: ['Reference', 'Received', 'Complaint', 'Answer'], rows: raised.map((c) => [c.number, day(c.receivedAt), c.words, c.answer ?? 'Not yet answered']), empty: 'None.' },
    {
      title: 'Messages',
      head: ['Date', 'Message', 'To', 'Text'],
      rows: sent.map((m) => [`${day(m.createdAt)}, ${formatTime(m.createdAt)}`, `${templateLabel(m.template)}, ${CHANNEL_LABELS[m.channel]}`, m.recipient, [m.subject, m.body].filter(Boolean).join('\n')]),
      empty: 'None.',
    },
  ]
  return customerDataPage({ shop: settings.store.name, name: customer.name ?? customer.email ?? formatMobile(customer.mobile!), prepared: formatFullDate(now), contact: settings.contact.clientServices.email, sections })
}
