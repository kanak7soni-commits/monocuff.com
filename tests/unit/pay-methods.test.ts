import { describe, expect, it } from 'vitest'
import { effectiveMethod, usableMethods } from '@/app/(checkout)/checkout/PaymentOptions'
import { blocksOnShop, type OffShop } from '@/content/text'
import type { Block } from '@/content/types'
import { orderTotals, paidInCash } from '@/lib/order-summary'
import { ALL_PAY_METHODS, cardNames, cardsListed, codAtPin, marksOffered, offeredMethods, payByPhrase, payOnlineInstead, type PayMethod } from '@/lib/pay-methods'
import { totals } from '@/lib/pricing'
import { cashOnDeliveryListed, cashOnDeliveryPhrase } from '@/lib/product-display'
import { asListItem, asTableRow, blockWhenLine, storedListItem, storedTableRow } from '@/lib/site/block-editing'
import { pageDocumentSchema } from '@/lib/site/content'
import { payMethodsFrom, payMethodsText, policiesFromForm, policiesToForm } from '@/lib/site/settings-forms'
import { policiesSettingsSchema } from '@/lib/site/settings'
import { startingSettings } from '@/lib/site/starting-settings'
import { STARTING_RULES } from '@/lib/shop-rules'

const policies = startingSettings.policies
/** The policies with only these ways on, in this order. */
const only = (...on: PayMethod[]) => ({ ...policies, payMethods: [...on.map((method) => ({ method, on: true })), ...ALL_PAY_METHODS.filter((w) => !on.includes(w.method)).map((w) => ({ ...w, on: false }))] })

describe('the ways to pay', () => {
  it('start all on, in the order checkout has always shown them', () => {
    expect(offeredMethods(policies)).toEqual(['upi', 'card', 'netbanking', 'cod'])
    expect(payByPhrase(policies)).toBe('UPI, credit or debit card, net banking or cash on delivery')
  })

  it('follow the owner’s order, without those off or limited to ₹0', () => {
    expect(offeredMethods(only('cod', 'card'))).toEqual(['cod', 'card'])
    expect(offeredMethods({ ...policies, codMaxOrder: 0 })).toEqual(['upi', 'card', 'netbanking'])
    expect(payByPhrase(only('cod', 'upi'))).toBe('cash on delivery or UPI')
    expect(payByPhrase(only('card'))).toBe('credit or debit card')
    expect(payOnlineInstead(['upi', 'card', 'netbanking'])).toBe('Please pay by card or net banking.')
    expect(payOnlineInstead(['upi', 'cod'])).toBeNull()
  })

  it('need one that can take an order, each named once', () => {
    const problem = (change: Record<string, unknown>) => policiesSettingsSchema.safeParse({ ...policies, ...change }).error?.issues.map((i) => [i.path.join('.'), i.message])
    expect(problem({ payMethods: ALL_PAY_METHODS.map((w) => ({ ...w, on: false })) })).toEqual([['payMethods', 'Turn on at least one payment method.']])
    expect(problem({ ...only('cod'), codMaxOrder: 0 })?.[0]?.[0]).toBe('payMethods')
    expect(problem({ payMethods: ALL_PAY_METHODS.slice(1) })).toEqual([['payMethods', 'Choose whether each payment method is offered.']])
    expect(problem({ codMinOrder: 4_000_00 })).toEqual([['codMinOrder', 'Enter an amount no higher than the maximum cash on delivery order.']])
    expect(problem({ codExcludedPins: ['79', '0'] })?.[0]?.[0]).toBe('codExcludedPins.1')
    expect(problem({ holdMinutes: 9 })).toEqual([['holdMinutes', 'Enter at least 10 for the time to reserve items.']])
  })

  it('are one field of the office’s form, and an older document takes them all on', () => {
    const chosen = only('card', 'upi').payMethods
    expect(payMethodsText(chosen)).toBe('card:on, upi:on, netbanking:off, cod:off')
    expect(payMethodsFrom(payMethodsText(chosen))).toEqual(chosen)
    const changed = { ...policies, payMethods: chosen, codMinOrder: 500_00, codExcludedPins: ['79', '560001'], holdMinutes: 30 }
    expect(policiesSettingsSchema.parse(policiesFromForm(policiesToForm(changed)))).toEqual(changed)
    const { payMethods, codMinOrder, codExcludedPins, holdMinutes, ...before } = policies
    void [payMethods, codMinOrder, codExcludedPins, holdMinutes]
    expect(policiesSettingsSchema.parse(before)).toEqual(policies)
  })
})

describe('the way an order can be paid for', () => {
  const online = totals([{ unitPrice: 699_00, quantity: 1, gstRule: { kind: 'apparel' } }], STARTING_RULES, { placeOfSupplyStateCode: '29' })

  it('is one offered, within its limits, and cash on delivery only at the PIN codes that have it', () => {
    expect(usableMethods(STARTING_RULES, online, true)).toEqual(['upi', 'card', 'netbanking', 'cod'])
    expect(usableMethods(STARTING_RULES, online, codAtPin('791001', ['560001', '79']))).toEqual(['upi', 'card', 'netbanking'])
    const strict = { ...STARTING_RULES, payMethods: ['cod', 'upi'] as const, codMinOrder: 1_000_00 }
    // ₹699 and ₹79 for delivery.
    expect(usableMethods(strict, totals([{ unitPrice: 699_00, quantity: 1, gstRule: { kind: 'apparel' } }], strict), true)).toEqual(['upi'])
    expect(totals([{ unitPrice: 699_00, quantity: 1, gstRule: { kind: 'apparel' } }], { ...strict, codMinOrder: 778_00 }).codAvailable).toBe(true)
  })

  it('is the chosen one, else the first it can use, else none', () => {
    expect(effectiveMethod({ method: 'card' }, ['upi', 'card'])).toBe('card')
    expect(effectiveMethod({ method: 'cod' }, ['netbanking', 'upi'])).toBe('netbanking')
    expect(effectiveMethod({ method: 'upi' }, [])).toBeNull()
  })

  it('adds the cash on delivery fee to an unpaid order exactly as checkout would', () => {
    const cash = totals([{ unitPrice: 699_00, quantity: 1, gstRule: { kind: 'apparel' } }], STARTING_RULES, { payment: 'cod', placeOfSupplyStateCode: '29' })
    const order = { ...online, deliveryMethod: 'standard' as const, taxTotal: online.tax, lines: [{ quantity: 1 }] }
    const { freeDeliveryShortfall, ...expected } = cash
    void freeDeliveryShortfall
    expect(paidInCash(orderTotals(order, STARTING_RULES), STARTING_RULES, '29')).toMatchObject(expected)
  })
})

describe('what the shop says about paying', () => {
  it('words cash on delivery with its smallest order and the PIN codes without it', () => {
    expect(cashOnDeliveryPhrase({ ...policies, codMinOrder: 500_00 })).toBe('Cash on delivery is available on orders from ₹500 to ₹3,000, for a fee of ₹49')
    expect(cashOnDeliveryPhrase({ ...policies, codExcludedPins: ['79'], codFee: 0 })).toBe('Cash on delivery is available in most PIN codes on orders up to ₹3,000, free of charge')
    expect(cashOnDeliveryListed(policies)).toBe('Cash on delivery, on orders up to ₹3,000, for a fee of ₹49')
    expect(cashOnDeliveryListed({ ...policies, codMinOrder: 500_00, codExcludedPins: ['79'], codFee: 0 })).toBe('Cash on delivery, in most PIN codes, on orders from ₹500 to ₹3,000, free of charge')
    expect(cashOnDeliveryPhrase(only('upi'))).toBe('Cash on delivery is currently unavailable')
  })

  it('leaves the footer’s marks and sentence alone while every way is on', () => {
    const { acceptedPayments, acceptedPaymentsSentence } = startingSettings.menus.footer
    expect(marksOffered({ acceptedPayments, acceptedPaymentsSentence }, offeredMethods(policies))).toEqual({ acceptedPayments, acceptedPaymentsSentence })
  })

  it('takes the marks of a way that is off out of the footer, and keeps the owner’s others', () => {
    const footer = { acceptedPayments: ['UPI', 'RuPay', 'Visa', 'Amex', 'Net banking', 'BNPL'], acceptedPaymentsSentence: 'We accept UPI and cards.' }
    expect(marksOffered(footer, ['card', 'netbanking'])).toEqual({
      acceptedPayments: ['RuPay', 'Visa', 'Amex', 'Net banking', 'BNPL'],
      acceptedPaymentsSentence: 'We accept RuPay, Visa, American Express, net banking and BNPL.',
    })
    expect(marksOffered(footer, ['upi']).acceptedPayments).toEqual(['UPI', 'BNPL'])
    expect(marksOffered({ acceptedPayments: ['Visa'], acceptedPaymentsSentence: 'We accept Visa.' }, ['cod'])).toEqual({ acceptedPayments: [], acceptedPaymentsSentence: 'We accept cash on delivery.' })
  })

  it('names the cards from the footer’s marks, in the owner’s order and each once', () => {
    const { acceptedPayments } = startingSettings.menus.footer
    expect(cardNames(acceptedPayments)).toBe('RuPay, Visa, Mastercard and American Express')
    expect(cardsListed(acceptedPayments)).toBe('Credit and debit cards: RuPay, Visa, Mastercard and American Express')
    expect(cardNames(['UPI', 'Visa, Master Card', 'RuPay', 'VISA', 'Amex', 'American Express', 'Diners'])).toBe('Visa, Mastercard, RuPay, American Express and Diners Club')
    expect(cardsListed(['RuPay'])).toBe('Credit and debit cards: RuPay')
    // Marks that name none, words of the owner's own among them: the cards are not listed.
    expect(cardNames(['UPI', 'Credit cards', '{{paymentMethods}}', 'Net banking'])).toBeNull()
    expect(cardsListed(['UPI', 'Credit cards'])).toBe('Credit and debit cards')
    expect(cardsListed([])).toBe('Credit and debit cards')
  })

  const blocks: Block[] = [
    { type: 'p', text: 'Cash is taken at the door.', offered: 'cod' },
    { type: 'list', items: ['Cards', { text: 'UPI', offered: 'upi' }] },
    { type: 'table', caption: 'Methods', head: ['Method', 'Refund'], rows: [{ cells: ['Cash', 'UPI'], offered: 'cod' }, ['Card', 'Card']] },
    { type: 'faq', items: [{ question: 'Is there cash on delivery?', answer: 'Yes.', offered: 'cod' }] },
  ]
  const shop = (...offered: PayMethod[]): OffShop => ({ categoryShown: () => true, isOffered: (key) => (offered as readonly string[]).includes(key), products: new Set(), photographs: new Set(), linkIsOpen: () => true })

  it('shows the parts of a page about a way to pay only while it is offered', () => {
    expect(blocksOnShop(blocks, shop('upi', 'cod'))).toHaveLength(4)
    expect(blocksOnShop(blocks, shop('card'))).toMatchObject([{ type: 'list', items: ['Cards'] }, { type: 'table', rows: [['Card', 'Card']] }])
  })

  it('keeps the condition when the page is stored and edited in the office', () => {
    const page = { href: '/help/pay', title: 'Paying', description: 'How to pay for an order at checkout, and what each payment method needs.', section: 'help', eyebrow: 'Help', blocks }
    expect(pageDocumentSchema.parse(page).blocks).toEqual(blocks)
    const point = { text: 'UPI', offered: 'upi' as const }
    expect(storedListItem(asListItem(point))).toEqual(point)
    expect(storedListItem(asListItem({ text: 'Tees', category: 't-shirts' }))).toEqual({ text: 'Tees', category: 't-shirts' })
    const row = { cells: ['Cash'], offered: 'cod' as const }
    expect(storedTableRow(asTableRow(row))).toEqual(row)
    expect(blockWhenLine(blocks[0]!)).toBe('Shown only while customers can pay by cash on delivery')
  })
})
