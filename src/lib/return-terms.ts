/**
 * What the shop promises about sending items back, in words: how many days, what a return costs,
 * whether exchanges are offered, and the items that cannot be returned or can only be exchanged.
 * Settings, Policies holds the choices; every place that states the promise takes its words from
 * here, so a change is made once. Pure: no request, no database, safe anywhere. Money in paise.
 */

import { addDays, formatDate } from './dates'
import { formatINR, rupees, sum, type Paise } from './money'
import { textWithoutPickup } from './site/pickup'
import type { PoliciesSettings, ReturnWay } from './site/settings'

/** The shop's return promise: for a page of the shop, or kept with an order (all but `exchanges` from when it was placed: `orderReturnTerms`, ./invoice.ts). */
export interface ReturnTerms {
  /** Days from delivery. */
  days: number
  /** Taken from the refund of a return; 0 for free returns. Never charged when the fault is ours (`returnRefund`). */
  fee: Paise
  /** An item can be exchanged for another size. */
  exchanges: boolean
  /** How the items come back: the courier collects them at the door, or the customer sends the parcel. */
  by: ReturnWay
  /** The most repaid of the courier's charge for a parcel the customer sends (0: none of it). All of it when the fault is ours. */
  courierCap: Paise
  /** The order was handed over at a stall, so there is no door to collect from: no doorstep pickup is promised. */
  noAddress?: boolean
}

type TermPolicies = Pick<PoliciesSettings, 'returnDays' | 'returnFee' | 'exchangesOn' | 'returnsBy' | 'promises'>

export function returnTerms(policies: TermPolicies): ReturnTerms {
  return { days: policies.returnDays, fee: policies.returnFee, exchanges: policies.exchangesOn, by: policies.returnsBy, courierCap: policies.promises.selfShipCap }
}

/** What an order keeps of the promise when it is placed, as its columns: no amount for the courier's charge while the shop collects returns at the door. */
export function promisedReturns(policies: TermPolicies): { returnDays: number; returnFee: Paise; returnCourierCap: Paise | null } {
  const { days, fee, by, courierCap } = returnTerms(policies)
  return { returnDays: days, returnFee: fee, returnCourierCap: by === 'customer' ? courierCap : null }
}

/** How an order's items come back, from what it keeps. Without an amount: doorstep pickup, which every order placed before this was kept was promised. */
export function promisedWay(courierCap: Paise | null | undefined, policies: Pick<PoliciesSettings, 'promises'>): Pick<ReturnTerms, 'by' | 'courierCap'> {
  return courierCap === null || courierCap === undefined ? { by: 'pickup', courierCap: policies.promises.selfShipCap } : { by: 'customer', courierCap }
}

/* ───────────────────────── The promise ───────────────────────── */

/*
 * A customer who sends the parcel pays the courier first, so nothing is then called free: "returns
 * within 15 days", with what they pay and are repaid wherever there is room to say it.
 */

/** For the middle of a sentence: "free returns within 15 days", "returns within 15 days for a fee of ₹99", or "returns within 15 days" when the customer sends the parcel. */
export function returnsPhrase(terms: Pick<ReturnTerms, 'days' | 'fee' | 'by'>, when = `within ${terms.days} days`): string {
  const returns = `returns ${when}`
  if (terms.fee > 0) return `${returns} for a fee of ${formatINR(terms.fee)}`
  return terms.by === 'pickup' ? `free ${returns}` : returns
}

/** The same with exchanges while they are offered: "free returns and exchanges within 15 days". `exchanges` is what the place calls them. */
export function returnsAndExchangesPhrase(terms: ReturnTerms, when = `within ${terms.days} days`, exchanges = 'exchanges'): string {
  if (!terms.exchanges) return returnsPhrase(terms, when)
  const free = terms.by === 'pickup' ? 'free ' : ''
  return terms.fee > 0 ? `${returnsPhrase(terms, when)}, and ${free}${exchanges}` : `${free}returns and ${exchanges} ${when}`
}

/** After either phrase, while the courier collects returns: ", with doorstep pickup". Nothing when the customer sends the parcel, or for an order without an address. */
export function pickupClause(terms: Pick<ReturnTerms, 'by' | 'noAddress'>): string {
  return terms.by === 'pickup' && !terms.noAddress ? ', with doorstep pickup' : ''
}

export const sentenceCase = (phrase: string) => phrase.charAt(0).toUpperCase() + phrase.slice(1)

/** The promise as a sentence: "Free returns within 15 days, with doorstep pickup." */
export function returnsSentence(terms: ReturnTerms): string {
  return `${sentenceCase(returnsPhrase(terms))}${pickupClause(terms)}.`
}

/** To complete "Delivery is free across India, and …": "returns are free within 15 days, with doorstep pickup". */
export function returnsClause(terms: ReturnTerms): string {
  const within = `within ${terms.days} days`
  if (terms.by === 'customer') return `items can be returned ${within}${terms.fee > 0 ? ` for a fee of ${formatINR(terms.fee)}` : ''}`
  return `${terms.fee > 0 ? `a return ${within} costs ${formatINR(terms.fee)}` : `returns are free ${within}`}${pickupClause(terms)}`
}

const OUR_FAULT = 'If the item is faulty, delivered late or not what you ordered,'

/**
 * What a customer who sends the parcel does and pays, after the promise: "You will need to send
 * the parcel to us by tracked courier, and we will reimburse the courier charge, up to ₹500. …". Empty while the courier
 * collects returns, as the promise then says so itself.
 */
export function sendingSentences(terms: ReturnTerms, fee = ''): string {
  if (terms.by === 'pickup') return ''
  const cost = terms.courierCap > 0 ? `, and we will reimburse the courier charge, up to ${formatINR(terms.courierCap)}` : ', at your own cost'
  return [`You will need to send the parcel to us by tracked courier${cost}.`, ...(fee ? [fee] : []), `${OUR_FAULT} ${terms.fee > 0 ? 'there is no fee, and ' : ''}we will reimburse the courier charge in full.`].join(' ')
}

/** What a return and an exchange cost, after a sentence that offers them: "Both are free, with doorstep pickup." */
export function returnCostSentence(terms: ReturnTerms): string {
  const fee = terms.fee > 0 ? `a fee of ${formatINR(terms.fee)} is deducted from the refund for a return` : ''
  if (terms.by === 'customer') return sendingSentences(terms, fee && `${sentenceCase(fee)}.`)
  if (!fee) return `${terms.exchanges ? 'Both' : 'Returns'} are free${pickupClause(terms)}.`
  const pickup = pickupClause(terms) && (terms.exchanges ? ' Both include doorstep pickup.' : ' Doorstep pickup is included.')
  return `${terms.exchanges ? `Exchanges are free, and ${fee}` : sentenceCase(fee)}.${pickup}`
}

/** What to do about an item that does not fit, on the order's confirmation: from the account, or with customer care for a guest. */
export function doesNotFitSentence(terms: ReturnTerms, signedIn: boolean): string {
  const outcome = terms.exchanges ? 'an exchange or a refund' : 'a return'
  const ask = `If an item does not fit, ${signedIn ? `request ${outcome} from your account` : `contact customer care to arrange ${outcome}`}`
  if (terms.by === 'customer') return `${ask}. ${sendingSentences(terms)}`
  return `${ask}${signedIn ? ' and choose a date for doorstep pickup' : pickupClause(terms)}.`
}

/* ───────────────────────── Once no more can come back ───────────────────────── */

/** What an order's returns leave its customer with. */
export interface ReturnsMade {
  /** An item was not accepted and goes back to them, so it has not been returned. */
  refused: boolean
  /** The day they have every new size by (`newSizesBy`); null when there is none, or one is still to be sent. */
  newSizeBy: Date | null
}

/** At most so many days until a new size sent on its own has arrived. */
const NEW_SIZE_DAYS = 7

/** The day by which the customer has the new sizes of these returns: handed over at the pickup, or sent on their own once an item has come back. */
export function newSizesBy(returns: readonly { exchangeAt: 'pickup' | 'after'; pickupDate: string | null; sentOn: string | null }[]): Date | null {
  const days = returns.map(({ exchangeAt, pickupDate, sentOn }) => {
    const day = exchangeAt === 'pickup' ? pickupDate : sentOn
    // Exchanged at once, without a pickup.
    if (!day) return exchangeAt === 'pickup' ? 0 : null
    const left = new Date(`${day}T12:00:00+05:30`)
    return (exchangeAt === 'pickup' ? left : addDays(left, NEW_SIZE_DAYS)).getTime()
  })
  return !days.length || days.includes(null) ? null : new Date(Math.max(...days.map(Number)))
}

/**
 * What the pages of a delivered order say in place of the promise once no other return can be asked for: every
 * item is back or in a return, or the window has closed. Null while one can. The last day for a new size is that
 * of the order, and is named only when the customer has the new size by then.
 */
export function noMoreReturns({ left, refused, newSizeBy, closesOn }: ReturnsMade & { left: boolean; closesOn: Date }, now: Date): string | null {
  if (!left) {
    const all = refused ? 'A return has already been requested for every item in this order.' : 'All items in this order have been returned or have a return in progress.'
    return newSizeBy && newSizeBy <= closesOn && closesOn > now ? `${all} If the new size does not fit, please contact customer care by ${formatDate(closesOn, now)}, and we will arrange its return.` : all
  }
  if (closesOn > now) return null
  return `The return window closed on ${formatDate(closesOn, now)}. If an item has a manufacturing defect, please contact customer care.`
}

/* ───────────────────────── How to pack ───────────────────────── */

/** The packing instructions the shop starts with. */
export const STARTING_PACKING = 'Please pack each item in its original bag, with all tags attached. The courier will bring the return label.'

/** The shop's packing instructions (Settings, Policies) for one way back: what they say of a pickup is left out when the customer sends the parcel. Empty when there are none. */
export function packingFor(policies: Pick<PoliciesSettings, 'packing'>, by: ReturnWay): string {
  return by === 'pickup' ? policies.packing : textWithoutPickup(policies.packing)
}

/* ───────────────────────── The courier's charge ───────────────────────── */

/** What the shop repays of the courier's charge for one parcel the customer sends. */
export interface CourierCharge {
  /** The most of it, as promised with the order; 0 for none. */
  cap: Paise
  /** An item in it comes back through our fault: all of it is then repaid. */
  fault: boolean
}

/** For a return, from what its order keeps (`orders.return_courier_cap`). An item found not to be as the customer said, or not in the parcel, is no fault of ours. */
export function courierChargeOf(
  courierCap: Paise | null | undefined,
  lines: readonly { ourFault?: boolean | null; reason: string; accepted?: boolean | null; receivedQuantity?: number | null }[],
  policies: Pick<PoliciesSettings, 'promises'>,
): CourierCharge {
  return { cap: promisedWay(courierCap, policies).courierCap, fault: lines.some((l) => l.accepted !== false && l.receivedQuantity !== 0 && isOurFault(l)) }
}

/** The same in words, for one return: all of it repaid, up to the most the shop repays, or the customer's own. `email` is customer care's, for the receipt. */
export function courierChargeSentence({ cap, fault }: CourierCharge, email: string): string {
  if (!fault && cap === 0) return 'The courier charge is payable by you.'
  return `Please email a photograph of the courier receipt to ${email}, and we will reimburse the courier charge${fault ? ' in full' : `, up to ${formatINR(cap)}`}.`
}

/** And in a few words, beside "Courier charge": "reimbursed up to ₹500", "payable by you". */
export function courierChargePhrase({ cap, fault }: CourierCharge, payer: 'you' | 'the customer'): string {
  if (fault) return 'reimbursed in full'
  return cap > 0 ? `reimbursed up to ${formatINR(cap)}` : `payable by ${payer}`
}

/** The same for every return, on the help and legal pages, with where it is paid. */
export function courierChargePolicy(courierCap: Paise): string {
  const receipt = 'email us a photograph of the courier receipt, and we will reimburse the courier charge'
  const paidTo = 'separately from your refund, to a UPI ID or bank account in your name'
  return courierCap > 0
    ? `${sentenceCase(receipt)}, up to ${formatINR(courierCap)}, ${paidTo}. ${OUR_FAULT} we will reimburse the courier charge in full.`
    : `The courier charge is payable by you. ${OUR_FAULT} ${receipt} in full, ${paidTo}.`
}

/* ───────────────────────── Items sold on other terms ───────────────────────── */

/** An item sold as not returnable, or for exchange only (Catalogue, Products, Edit details; or all Sale items, Settings, Policies). Neither: the shop's policy. */
export interface ItemReturns {
  noReturns?: boolean
  exchangeOnly?: boolean
}

/**
 * How an item is sold now: the stricter of its own choice and the one for Sale items. While the shop
 * offers no exchanges, an item for exchange only cannot be sent back at all, unless the fault is ours.
 * An order keeps the answer on its lines when it is placed.
 */
export function itemReturns(
  product: { details: ItemReturns; onSale: boolean },
  policies: Pick<PoliciesSettings, 'saleReturns' | 'exchangesOn'>,
): ItemReturns {
  const sale = product.onSale ? policies.saleReturns : 'policy'
  if (product.details.noReturns || sale === 'none') return { noReturns: true }
  if (!product.details.exchangeOnly && sale !== 'exchange') return {}
  return policies.exchangesOn ? { exchangeOnly: true } : { noReturns: true }
}

/** On the product page, and the refusal of any other reason on the return page. */
export const NO_RETURNS_SENTENCE = 'This item cannot be returned or exchanged, unless it is faulty, delivered late or not what you ordered.'
export const EXCHANGE_ONLY_SENTENCE = 'This item can be exchanged for another size, but not returned for a refund, unless it is faulty, delivered late or not what you ordered.'

export function itemReturnsSentence(item: ItemReturns): string | null {
  return item.noReturns ? NO_RETURNS_SENTENCE : item.exchangeOnly ? EXCHANGE_ONLY_SENTENCE : null
}

/** Under the item in the bag, at checkout and on the order. */
export const NO_RETURNS_NOTE = 'Not returnable unless faulty, delivered late or not what you ordered.'
export const EXCHANGE_ONLY_NOTE = 'Exchange only, unless faulty, delivered late or not what you ordered.'

export function itemReturnsNote(item: ItemReturns): string | null {
  return item.noReturns ? NO_RETURNS_NOTE : item.exchangeOnly ? EXCHANGE_ONLY_NOTE : null
}

/** What limits the returns of a bag's or an order's items: which kinds there are, and whether they are all it holds. */
export interface LimitedReturns {
  all: boolean
  none: boolean
  exchange: boolean
}

export function limitedReturnsIn(lines: readonly ItemReturns[]): LimitedReturns | undefined {
  const none = lines.filter((l) => l.noReturns).length
  const exchange = lines.filter((l) => !l.noReturns && l.exchangeOnly).length
  return none + exchange ? { all: none + exchange === lines.length, none: none > 0, exchange: exchange > 0 } : undefined
}

/** For an order of nothing but such items, on its pages and in its messages. */
export function limitedOrderSentence(limited: LimitedReturns): string {
  if (limited.none && limited.exchange) return 'The items in this order can be returned or exchanged only as stated with each item in your order details.'
  return limited.none
    ? 'The items in this order can be returned only if they are faulty, delivered late or not what you ordered.'
    : 'The items in this order can be exchanged for another size, but not returned for a refund, unless they are faulty, delivered late or not what you ordered.'
}

/** After the promise, for an order that also holds other items: ", except on items marked as not returnable". */
export function exceptClause(limited: LimitedReturns | undefined): string {
  if (!limited) return ''
  return limited.none && limited.exchange ? ', except where stated with an item' : `, except on items marked as ${limited.none ? 'not returnable' : 'exchange only'}`
}

/** The same as sentences, for the messages and the order confirmation. */
export function limitedItemsSentence(limited: LimitedReturns): string {
  return [
    ...(limited.none ? ['Items marked as not returnable in your order details are accepted for return only if they are faulty, delivered late or not what you ordered.'] : []),
    ...(limited.exchange ? ['Items marked as exchange only in your order details can be refunded only if they are faulty, delivered late or not what you ordered.'] : []),
  ].join(' ')
}

/** The bag's and checkout's line on returns, for the items in it: "Free returns within 15 days, with doorstep pickup". */
export function returnsLine(terms: ReturnTerms, lines: readonly ItemReturns[]): string {
  const limited = limitedReturnsIn(lines)
  if (limited?.all) {
    if (limited.none && limited.exchange) return 'Returns and exchanges as stated with each item'
    if (limited.none) return 'Returns are accepted if an item is faulty, delivered late or not what you ordered'
    return `${terms.by === 'pickup' ? 'Free exchanges' : 'Exchanges'} within ${terms.days} days${pickupClause(terms)}`
  }
  return `${sentenceCase(returnsPhrase(terms))}${pickupClause(terms)}${limited ? ', except where stated' : ''}`
}

/* ───────────────────────── Why an item is sent back ───────────────────────── */

/** One reason customers choose from (Settings, Policies). `fault`: ours, so the return is free and the order's fees are refunded too. */
export interface ReturnReason {
  words: string
  on: boolean
  fault: boolean
}

/** The reasons the shop starts with. */
export const STARTING_RETURN_REASONS: ReturnReason[] = [
  { words: 'Too big', on: true, fault: false },
  { words: 'Too small', on: true, fault: false },
  { words: 'Not as described', on: true, fault: true },
  { words: 'Changed my mind', on: true, fault: false },
  { words: 'Arrived damaged', on: true, fault: true },
  { words: 'Wrong item sent', on: true, fault: true },
  { words: 'Delivery arrived late', on: true, fault: true },
]

/** What may be chosen for one item, by its reason: an item sold on other terms comes back freely only when the fault is ours. */
export function itemChoices(item: ItemReturns, fault: boolean, exchanges: boolean): { refund: boolean; exchange: boolean } {
  if (fault) return { refund: true, exchange: exchanges }
  if (item.noReturns) return { refund: false, exchange: false }
  // Exchanges were switched off after the order was placed: the item may then be returned instead.
  if (item.exchangeOnly) return { refund: !exchanges, exchange: exchanges }
  return { refund: true, exchange: exchanges }
}

/** Whether a stored item's reason put the fault with us: as decided when it was booked, or by the words, for a return booked before that was kept. */
export function isOurFault(line: { ourFault?: boolean | null; reason: string }): boolean {
  return line.ourFault ?? STARTING_RETURN_REASONS.some((r) => r.fault && r.words === line.reason)
}

/** An item that may not be fit to sell again, by the reason given: staff are asked about its stock without a starting answer of "all". */
export function mayBeDamaged(reason: string): boolean {
  return /damag|fault|defect|torn|broken|stain/i.test(reason)
}

/** An item of a return, for working out its refund: what was paid for it, whether it is refunded or exchanged, and whether the fault is ours. */
export interface ItemBack {
  paid: Paise
  refund: boolean
  fault: boolean
}

/**
 * What a return refunds: what was paid for its items, less the return fee (none when any item came back through our
 * fault), and never more than `left`, what can still be refunded of the money received for its order. Where that is the
 * limit, the fee is not what makes the refund less, so none is taken.
 */
export function returnRefund(items: readonly ItemBack[], fee: Paise, left: Paise): { amount: Paise; fee: Paise; limited: boolean } {
  const paid = sum(items.filter((i) => i.refund).map((i) => i.paid))
  const charged = paid === 0 || items.some((i) => i.fault) ? 0 : fee
  const due = Math.max(0, paid - charged)
  return due > left ? { amount: left, fee: 0, limited: true } : { amount: due, fee: charged, limited: false }
}

/** What each of those items comes to out of what is left, the first coming first. An item exchanged leaves the rest to the others. */
export function refundsInTurn(items: readonly Omit<ItemBack, 'fault'>[], left: Paise): Paise[] {
  let rest = left
  return items.map(({ paid, refund }) => {
    const amount = Math.min(paid, rest)
    if (refund) rest -= amount
    return amount
  })
}

/** Said to the customer beside a refund limited so. */
export const REFUND_LIMIT = 'Your refund is limited to the amount you paid for this order, less any refund already issued or due.'

/**
 * What a refund was less by for the return's fee: all of it, or less when staff left some out as a gesture. `paid` is
 * the price of its items, `refunded` what was given back of it. Less than a rupee is staff rounding the amount: the fee
 * was then left out, or taken whole.
 */
export function feeDeducted(fee: Paise, paid: Paise, refunded: Paise): Paise {
  const less = paid - refunded
  if (less < rupees(1)) return 0
  return fee - less < rupees(1) ? fee : less
}
