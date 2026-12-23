/**
 * The ways to pay: UPI, card, net banking and cash on delivery, each on or off and in the owner's
 * order (Settings, Policies). A way that is off is nowhere on the shop, and the server refuses it.
 * Pure: the shop, the server, the office and the tests share it.
 */

import type { Paise } from './money'

export const PAY_METHODS = ['upi', 'card', 'netbanking', 'cod'] as const
export type PayMethod = (typeof PAY_METHODS)[number]

export function isPayMethod(method: string): method is PayMethod {
  return (PAY_METHODS as readonly string[]).includes(method)
}

/** One way to pay as the settings hold it, in the order customers see. */
export interface PayMethodSetting {
  method: PayMethod
  on: boolean
}

/** Every way on, in the order checkout has always shown them: what a shop starts with. */
export const ALL_PAY_METHODS: readonly PayMethodSetting[] = PAY_METHODS.map((method) => ({ method, on: true }))

export const PAY_METHOD_LABELS: Readonly<Record<PayMethod, string>> = {
  upi: 'UPI',
  card: 'Credit or debit card',
  netbanking: 'Net banking',
  cod: 'Cash on delivery',
}

/** The policies that say how orders may be paid for. */
export interface PayPolicies {
  payMethods: readonly PayMethodSetting[]
  upiMaxPerTransaction: Paise
  codMaxOrder: Paise
}

/** The most an order paid each way can come to, for the ways that have a maximum. */
export function methodLimits(policies: PayPolicies): Partial<Record<PayMethod, Paise>> {
  return { upi: policies.upiMaxPerTransaction, cod: policies.codMaxOrder }
}

/** The ways offered, in order: those that are on. A limit of ₹0 is off too, as no order is within it. */
export function offeredMethods(policies: PayPolicies): PayMethod[] {
  const limits = methodLimits(policies)
  return policies.payMethods.filter((m) => m.on && limits[m.method] !== 0).map((m) => m.method)
}

/** Whether cash on delivery is the only way to pay. */
export function onlyCash(offered: readonly PayMethod[]): boolean {
  return offered.every((m) => m === 'cod')
}

/**
 * The ways offered to a customer who is not given cash on delivery (the customer's page in the office):
 * every other one. While cash on delivery is the only way to pay, it stays, or nothing could be ordered.
 */
export function withoutCash(offered: readonly PayMethod[]): PayMethod[] {
  const others = offered.filter((m) => m !== 'cod')
  return others.length ? others : [...offered]
}

/** What the customer reads of a cash on delivery order that is confirmed with them before packing (Settings, Policies). */
export const COD_CHECK_NOTE = 'We may call you to confirm the order before it is dispatched.'

/** "a", "a or b", "a, b or c". */
export function listed(words: readonly string[], last: 'and' | 'or'): string {
  return words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} ${last} ${words.at(-1)}`
}

/** Each way inside a sentence, after "pay by". */
export const PAY_BY_WORDS: Readonly<Record<PayMethod, string>> = { upi: 'UPI', card: 'credit or debit card', netbanking: 'net banking', cod: 'cash on delivery' }

/** To complete "You can pay by …": "UPI, credit or debit card, net banking or cash on delivery". */
export function payByPhrase(policies: PayPolicies): string {
  return listed(offeredMethods(policies).map((m) => PAY_BY_WORDS[m]), 'or')
}

/** "Please pay by card or net banking.", for an order one way cannot pay; null when nothing online is left to suggest. */
export function payOnlineInstead(offered: readonly PayMethod[]): string | null {
  const words = offered.flatMap((m) => (m === 'card' ? ['card'] : m === 'netbanking' ? ['net banking'] : []))
  return words.length ? `Please pay by ${listed(words, 'or')}.` : null
}

/* ───────────────────────── Cash on delivery by PIN code ───────────────────────── */

/** Whether cash on delivery is offered at a PIN code: not when the PIN code, or its first digits, are listed without it. */
export function codAtPin(pin: string, excluded: readonly string[]): boolean {
  return !excluded.some((prefix) => pin.startsWith(prefix))
}

/* ───────────────────────── The footer's marks ───────────────────────── */

/** The words that name each way in a footer mark or sentence, the card schemes among them. */
const NAMES: Readonly<Record<PayMethod, RegExp>> = {
  upi: /\bupi\b/i,
  card: /\b(rupay|visa|master ?card|maestro|amex|american express|diners|discover|jcb|(credit|debit)( and debit| or debit)? cards?|cards?)\b/i,
  netbanking: /\bnet ?banking\b/i,
  cod: /\b(cash on delivery|cod)\b/i,
}

export interface PaymentMarks {
  acceptedPayments: string[]
  acceptedPaymentsSentence: string
}

/** A mark as a sentence says it: "Amex" and "Net banking" read differently inside one. */
const spoken = (mark: string) => (/^amex$/i.test(mark) ? 'American Express' : /^net ?banking$/i.test(mark) ? 'net banking' : /^cash on delivery$/i.test(mark) ? 'cash on delivery' : mark)

/**
 * The footer's payment marks and their sentence without the ways that are off: a mark that names one
 * (UPI; the card schemes for cards) is left out, and the owner's others stay. The sentence is the
 * owner's own while it is true, and is worked out from the marks left when it names a way that is off.
 */
export function marksOffered(footer: PaymentMarks, offered: readonly PayMethod[]): PaymentMarks {
  const off = PAY_METHODS.filter((m) => !offered.includes(m))
  const namesOff = (words: string) => off.some((m) => NAMES[m].test(words))
  const marks = footer.acceptedPayments.filter((mark) => !namesOff(mark))
  if (!namesOff(footer.acceptedPaymentsSentence)) return { acceptedPayments: marks, acceptedPaymentsSentence: footer.acceptedPaymentsSentence }
  const words = marks.length ? marks.map(spoken) : offered.map((m) => PAY_BY_WORDS[m])
  return { acceptedPayments: marks, acceptedPaymentsSentence: `We accept ${listed(words, 'and')}.` }
}

/* ───────────────────────── The cards accepted ───────────────────────── */

/** Every card scheme a footer mark can name, and each as checkout and the terms write it. */
const SCHEMES = /\b(?:rupay|visa|master ?card|maestro|amex|american express|diners(?: club)?|discover|jcb)\b/gi
const SCHEME_NAMES: Readonly<Record<string, string>> = {
  rupay: 'RuPay',
  visa: 'Visa',
  mastercard: 'Mastercard',
  maestro: 'Maestro',
  amex: 'American Express',
  americanexpress: 'American Express',
  diners: 'Diners Club',
  dinersclub: 'Diners Club',
  discover: 'Discover',
  jcb: 'JCB',
}

/**
 * The cards named in the footer's payment marks, in the owner's order ("RuPay, Visa, Mastercard and
 * American Express"): the one list that checkout and the terms follow too. Null when the marks name
 * none ("Credit cards"). Only the names of schemes are read, so nothing else in a mark is said twice.
 */
export function cardNames(marks: readonly string[]): string | null {
  const names = marks.flatMap((mark) => [...mark.matchAll(SCHEMES)].map((m) => SCHEME_NAMES[m[0].toLowerCase().replace(' ', '')]!))
  return names.length ? listed([...new Set(names)], 'and') : null
}

/** Cards in a list of the ways to pay: "Credit and debit cards: RuPay, Visa, Mastercard and American Express". */
export function cardsListed(marks: readonly string[]): string {
  const names = cardNames(marks)
  return names ? `Credit and debit cards: ${names}` : 'Credit and debit cards'
}
