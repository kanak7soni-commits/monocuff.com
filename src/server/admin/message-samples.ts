import 'server-only'

import { courierTrackingUrl, couriersOn } from '@/lib/courier'
import { orderNumberFor, returnNumberFor } from '@/lib/ids'
import { sellerSnapshot } from '@/lib/invoice'
import { promisedReturns } from '@/lib/return-terms'
import type { MessageDetails, MessageKindKey } from '@/lib/site/messages'
import type { SiteSettings } from '@/lib/site/settings'
import { invoiceRows } from '@/lib/tax-invoice'
import * as say from '../message-details'

/*
 * A sample of every message for the office's preview (Messages, Wording): the details of one order of a
 * shirt and what may happen to it, worked out by the functions the shop's own messages are written with
 * (../message-details.ts) from the store's settings now.
 */

/** Every kind with everything that can apply to one message, the store's own details included. */
export function sampleDetails(s: SiteSettings): Record<MessageKindKey, MessageDetails> {
  const orderNumber = orderNumberFor(419)
  const customer = { email: 'ananya@example.com', mobile: '+919820041873', whatsapp: false, orderNumber }
  const total = 1_598_00
  const refund = { amount: total, destination: 'your card ending 4417', timing: 'slow' as const }
  const terms = promisedReturns(s.policies)
  const { returnFee } = terms
  const returns = { days: terms.returnDays, fee: returnFee, courierCap: terms.returnCourierCap }
  const courierCharge = { cap: s.policies.promises.selfShipCap, fault: false }
  const item: say.ReturnedItem = { name: 'The Oxford Shirt', colourName: 'Sky', size: 'M' }
  const carrier = couriersOn(s.delivery)[0]!
  const awb = '77312045881'
  const parcel = { carrier, awb, trackingUrl: courierTrackingUrl(s.delivery.couriers, carrier, awb) }
  const deliveryCode = s.delivery.deliveryCode === 'none' ? null : '4821'
  const seller = sellerSnapshot(s.contact)
  const invoice: say.InvoiceForMessage = {
    number: `${s.contact.invoice.prefix}/2026-27/0421`,
    date: '29 October 2026',
    billedTo: 'Ananya Rao, Mumbai, Maharashtra',
    gstin: null,
    placeOfSupply: 'Maharashtra, code 27',
    interState: false,
    ...invoiceRows({ lines: [{ description: 'The Oxford Shirt', detail: 'Sky, size M', hsn: '6205', quantity: 2, unitPrice: 799_00, taxable: 1_521_90, tax: 76_10, gstRate: 5 }], fees: [], interState: false }),
    total,
    seller,
  }
  const refundOfReturn = { ...refund, amount: total - returnFee, returnFee }
  const booked = { returnNumber: returnNumberFor(120), items: [item], newSizes: [], sizesFollow: false, exchangeOnly: false, refund: refundOfReturn, missing: [], refused: [] }
  const exchange = { ...booked, newSizes: [{ name: item.name, size: 'L' }], exchangeOnly: true, refund: null }
  const aReturn: say.AboutReturn = { returnNumber: booked.returnNumber, kind: 'return' }
  const anExchange: say.AboutReturn = { ...aReturn, kind: 'exchange' }
  const pickup = 'Friday 30 October'
  const confirmed: say.Confirmed = {
    name: 'Ananya Rao',
    orderNumber,
    items: [{ name: 'The Oxford Shirt', colourName: 'Sky', sizeLabel: 'Size M', quantity: 2, unitPrice: 899_00 }],
    address: { fullName: 'Ananya Rao', line1: '12 Hill Road', line2: 'Bandra West', city: 'Mumbai', stateName: 'Maharashtra', pin: '400050' },
    total,
    deliveryFee: 0,
    codFee: 0,
    arrives: 'Thursday 29 October',
    returns,
  }
  const refunded: say.Refunded = { orderNumber, amount: total - 100_00, destination: refund.destination, expectedBy: 'Monday 2 November', dependsOnBank: true, lowerBecause: 'a button is missing', courierPaid: 85_00 }
  const ofReturn: say.Refunded = { ...refunded, amount: refunded.amount - returnFee, returnFee, returnNumber: booked.returnNumber }
  const notified = { productName: 'The Oxford Shirt', size: 'M', colourName: 'Sky' }

  const written = [
    say.signInCode('418207'),
    say.orderConfirmed(s, { ...confirmed, discount: { label: 'Any 2 shirts for ₹1,598', amount: 200_00 } }),
    say.orderConfirmed(s, { ...confirmed, orderNumber: orderNumberFor(420), replaces: orderNumber }),
    say.stallReceipt(s, { ...confirmed, paid: 'by UPI', returnUntil: 'Friday 13 November', invoice }),
    say.orderUpdated(s, { orderNumber, changes: ['It will be delivered to 12 Hill Road, Bandra West, Mumbai 400050.'] }),
    say.orderItemsChanged(s, { orderNumber, change: 'The Oxford Shirt in Navy, size M has been cancelled.', total: 799_00, refund: { ...refund, amount: 799_00 }, cashOnDelivery: false }),
    say.orderCancelled(s, { orderNumber, reason: 'customer', refund, refunded: 0 }),
    say.orderCancelled(s, { orderNumber, reason: 'unavailable', refund, refunded: 0 }),
    say.orderDispatched(s, { ...customer, ...parcel, deliveryCode, arrives: confirmed.arrives, invoice, hasAccount: true }),
    say.deliveryDateChanged(s, { orderNumber, arrives: 'Saturday 31 October', was: confirmed.arrives, later: true }),
    say.deliveryDateChanged(s, { orderNumber, arrives: 'Wednesday 28 October', was: confirmed.arrives, later: false }),
    say.outForDelivery(s, { ...customer, ...parcel, deliveryCode, cash: total }),
    say.parcelChanged(s, { orderNumber, ...parcel }),
    say.deliveryAttempted(s, { orderNumber, because: 'no one was available to receive the parcel', comingBack: false, arrives: 'Saturday 31 October' }),
    say.orderSentAgain(s, { orderNumber, arrives: 'Saturday 31 October' }),
    say.orderDelivered(s, { orderNumber, deliveredOn: confirmed.arrives, returnUntil: 'Friday 13 November', returns, hasAccount: true }),
    say.deliveryCorrected(s, { orderNumber, comingBack: false }),
    say.refundIssued(s, refunded),
    say.refundIssued(s, { ...refunded, destination: null }),
    say.refundIssued(s, ofReturn),
    say.refundIssued(s, { ...ofReturn, destination: null }),
    say.returnBooked(s, { ...booked, pickup: s.policies.returnsBy === 'pickup' ? pickup : null, courierCharge, refundAmount: refundOfReturn.amount, returnFee }),
    say.returnChanged(s, aReturn, { item, exchangeSize: null, received: false, refund: refundOfReturn }),
    say.pickupChanged(s, aReturn, { pickup, address: '12 Hill Road, Bandra West, Mumbai 400050', booked: false }),
    say.pickupChanged(s, aReturn, { pickup, address: '12 Hill Road, Bandra West, Mumbai 400050', booked: true }),
    say.customerSends(s, aReturn, { parcel: null, courierCharge }),
    say.customerSends(s, aReturn, { parcel, courierCharge }),
    say.returnPickedUp(s, booked),
    say.returnPickedUp(s, exchange),
    say.returnReceived(s, booked),
    say.returnReceived(s, { ...exchange, sizesFollow: true }),
    say.returnReceived(s, { ...booked, refused: [{ ...item, reason: 'the shirt has been worn' }] }),
    say.receiptWithdrawn(s, aReturn),
    say.returnParcel(s, anExchange, { what: 'new-size', sizes: exchange.newSizes, parcel }),
    say.returnParcel(s, aReturn, { what: 'sent-back', items: [item], parcel }),
    say.returnCancelled(s, { ...booked, askedByCustomer: true, pickup: true, returnUntil: 'Friday 13 November' }),
    say.returnCancelled(s, { ...booked, askedByCustomer: false, pickup: true, returnUntil: 'Friday 13 November' }),
    say.notifyRequest(notified),
    say.backInStock({ ...notified, slug: 'the-oxford-shirt' }),
    say.mobileNumberChanged({ now: customer.mobile, added: false }),
    say.mobileNumberChanged({ now: customer.mobile, added: true }),
    say.emailAddressChanged(),
    say.emailAddressAdded({ signsIn: true }),
    say.accountClosing({ years: s.policies.promises.inactiveAccountYears, hours: say.CLOSING_NOTICE_HOURS }),
    say.accountClosed({ hadAccount: true }),
    say.accountClosed({ hadAccount: false }),
    say.complaintAcknowledged({ number: 'CN-0007', answerBy: '29 November 2026', words: 'The parcel arrived open.' }),
    say.complaintAnswered({ number: 'CN-0007', answer: 'We have checked the parcel with the courier and have sent you a replacement.' }),
  ]
  const shop = say.shopDetails(s)
  return Object.fromEntries(written.map(({ kind, details, mobile }) => [kind, { email: { ...shop, ...details }, mobile: { ...shop, ...details, ...mobile } }])) as Record<MessageKindKey, MessageDetails>
}
