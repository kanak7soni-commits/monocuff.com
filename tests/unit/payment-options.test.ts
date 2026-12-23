/**
 * The checkout's payment choices rendered to HTML (Checkout and PaymentStates boards): every payment
 * method keeps its plain accessible name, and EMI is not one of them (STITCHFORD.md §5).
 */
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PaymentOptions, paymentInput, usableMethods, type PaymentState } from '@/app/(checkout)/checkout/PaymentOptions'
import { totals } from '@/lib/pricing'
import { STARTING_RULES } from '@/lib/shop-rules'

const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

const state = (patch: Partial<PaymentState> = {}): PaymentState => ({
  method: 'card',
  upiFlow: 'collect',
  upiId: '',
  bank: 'HDFC Bank',
  ...patch,
})

/** One shirt at this price, priced paid online and in cash on delivery. */
const priced = (price: number, rules = STARTING_RULES) => {
  const lines = [{ unitPrice: price, quantity: 1, gstRule: { kind: 'apparel' } as const }]
  return { online: totals(lines, rules), cod: totals(lines, rules, { payment: 'cod' }) }
}

const render = (value: PaymentState, total = 88_300_00, { rules = STARTING_RULES, codAtPin = true, codTotal = total, codLeavesOut = null as string | null, cardNames = 'RuPay and Visa' as string | null } = {}) =>
  renderToStaticMarkup(
    h(PaymentOptions, {
      value,
      onChange: () => {},
      totals: priced(total, rules).online,
      codTotals: priced(codTotal, rules).cod,
      codLeavesOut,
      codAtPin,
      cardNames,
      netbankingBanks: ['HDFC Bank', 'ICICI Bank'],
      idPrefix: 'co',
      legend: 'Payment method',
      rules,
    }),
  )

describe('PaymentOptions', () => {
  it('offers UPI, card, net banking and cash on delivery, and never EMI', () => {
    for (const total of [699_00, 1_848_00, 88_300_00]) {
      const markup = render(state(), total)
      expect(markup).not.toContain('co-pm-emi')
      expect(text(markup)).not.toMatch(/\bEMI\b|instalment|a month on select credit cards/i)
    }
    expect(usableMethods(STARTING_RULES, priced(1_848_00).online, true)).toEqual(['upi', 'card', 'netbanking', 'cod'])
    expect(paymentInput(state({ method: 'netbanking' }), 'netbanking')).toEqual({ method: 'netbanking', bank: 'HDFC Bank' })
  })

  it('keeps each payment method named by its title alone', () => {
    const markup = render(state({ method: 'upi' }))
    for (const [key, name] of [
      ['upi', 'UPI'],
      ['card', 'Credit or debit card'],
      ['netbanking', 'Net banking'],
      ['cod', 'Cash on delivery'],
    ]) {
      expect(markup).toContain(`aria-labelledby="co-pm-${key}-title"`)
      expect(markup).toMatch(new RegExp(`id="co-pm-${key}-title"[^>]*><span[^>]*>${name}</span></span>`))
    }
  })

  it('names the cards the shop lists, and leaves the line out when the list names none', () => {
    expect(render(state())).toMatch(/id="co-pm-card-note"[^>]*>RuPay and Visa</)
    const none = render(state(), 699_00, { cardNames: null })
    expect(none).toContain('id="co-pm-card-title"')
    expect(none).not.toContain('co-pm-card-note')
  })
})

describe('cash on delivery', () => {
  it('states its fee, and the amount to keep ready with the fee in it', () => {
    const markup = text(render(state({ method: 'cod' }), 699_00))
    expect(markup).toContain('Pay in cash when your order arrives. A fee of ₹49 applies.')
    // ₹699, ₹79 for delivery and the ₹49 fee.
    expect(markup).toContain('Please keep ₹827 ready for the courier.')
  })

  it('states its limit where it is not available', () => {
    const markup = render(state({ method: 'card' }), 3_049_00)
    expect(markup).toMatch(/id="co-pm-cod"[^>]*disabled/)
    expect(text(markup)).toContain('Not available on orders above ₹3,000')
    expect(usableMethods(STARTING_RULES, priced(3_049_00).online, true)).toEqual(['upi', 'card', 'netbanking'])
    expect(usableMethods(STARTING_RULES, priced(3_000_00).online, true)).toContain('cod')
    expect(text(render(state(), 699_00, { rules: { ...STARTING_RULES, codMinOrder: 1_000_00 } }))).toContain('Available on orders of ₹1,000 or more')
    expect(text(render(state(), 699_00, { codAtPin: false }))).toContain('Not available for this PIN code')
  })

  it('says, once it is chosen, that a discount for paying online is not included, and asks for the total without it', () => {
    const codLeavesOut = '5% off your order applies only when you pay online, so it is not included with cash on delivery.'
    // ₹1,000 of goods: ₹950 paid online, and in cash the whole price with the fee.
    const given = { codTotal: 1_000_00, codLeavesOut }
    const chosen = text(render(state({ method: 'cod' }), 950_00, given))
    expect(chosen).toContain('Please keep ₹1,049 ready for the courier.')
    expect(chosen).toMatch(new RegExp(`${codLeavesOut}$`))
    // Not while another way to pay is chosen, though the place it is read out from is there.
    const online = render(state({ method: 'card' }), 950_00, given)
    expect(text(online)).not.toContain('applies only when you pay online')
    expect(online).toMatch(/<p [^>]*aria-live="polite"><\/p>$/)
  })

  it('judges its smallest and largest order by what it would come to, not by the total paid online', () => {
    const limits = { rules: { ...STARTING_RULES, codMinOrder: 980_00, codMaxOrder: 1_000_00 } }
    expect(render(state({ method: 'cod' }), 950_00, { ...limits, codTotal: 1_000_00 })).toMatch(/id="co-pm-cod"[^>]*checked/)
    expect(text(render(state(), 990_00, { ...limits, codTotal: 1_042_00 }))).toContain('Not available on orders above ₹1,000')
  })

  it('and every other method are shown only while offered, in the owner’s order', () => {
    const markup = render(state({ method: 'upi' }), 699_00, { rules: { ...STARTING_RULES, payMethods: ['netbanking', 'card'] } })
    expect([...markup.matchAll(/id="co-pm-([a-z]+)"/g)].map((m) => m[1])).toEqual(['netbanking', 'card'])
    // The first is chosen when the one asked for is off.
    expect(markup).toMatch(/id="co-pm-netbanking"[^>]*checked/)
    expect(text(markup)).not.toMatch(/UPI|Cash on delivery/)
  })
})
